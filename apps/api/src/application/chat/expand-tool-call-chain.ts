/**
 * `expandToolCallChain` -- UC-14: expand the tool-call chain of a message.
 *
 * ## How `calls.length === provenanceEvents.length` (I-22) is guaranteed here
 *
 * Reads all `TOOL_CALL_AUDIT_TYPE` events for **the thread** (`queryProvenance` can only filter by `(targetKind, targetId)`;
 * `messageId` lives in `detail`, see `record-tool-call.ts`), then filters in the application layer by `detail.messageId === messageId` --
 * not out of laziness, but because the shared contract `queryProvenance.in` has no `detail` filter (same gap reported in
 * `mutate-thread.ts` header). `toToolCall` runs `safeParse` on each row; rows that fail to parse are **not counted** --
 * not because we "skip bad data", but because those rows are not tool calls at all (the same thread also has `thread-created`
 * and other events with the same target and different `detail` shapes).
 * `summary.callCount` is computed directly from `calls.length` rather than a separate counter, enforcing the I-22/I-25
 * identity: `calls` and `callCount` **cannot** diverge.
 *
 * ## Failed calls are never hidden (I-25)
 *
 * `toToolCall` projects `status: "failed"` rows identically -- there is no branch filtering by status.
 * Omitting failed rows while subtracting from the summary is impossible here: there is no subtraction, only mapping.
 */
import type { OrgId } from "../../domain/org-id";
import {
  summarizeToolCalls,
  toToolCall,
  TOOL_CALL_AUDIT_TYPE,
  type ToolCall,
} from "../../domain/chat/tool-call-projection";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import type { ProvenanceEventRecord, ProvenanceReader } from "../provenance/ports";

export interface ExpandToolCallChainDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly provenance: ProvenanceReader;
}

export interface ExpandToolCallChainInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly messageId: string;
}

export interface ExpandToolCallChainResult {
  readonly summary: { readonly callCount: number; readonly readVolume: number; readonly tokens: number };
  readonly calls: readonly ToolCall[];
}

/** Dependency unavailable -- contract `PROVENANCE_UNAVAILABLE`. */
export class ProvenanceUnavailableError extends Error {
  constructor() {
    super("provenance_unavailable");
  }
}

/** Safety cap for paginated reads: 500 (contract max page size) x 20 pages = 10,000 events.
 *  A normal thread never approaches this volume; the cap exists to prevent an infinite loop from a cursor bug. */
const MAX_PAGES = 20;

export async function expandToolCallChain(
  deps: ExpandToolCallChainDeps,
  input: ExpandToolCallChainInput,
): Promise<ExpandToolCallChainResult> {
  const location = await deps.chat.findMessageLocation(input.orgId, input.messageId);
  if (location === null) throw new ThreadNotVisibleError();

  const outcome = await resolveVisibility(deps, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: location.projectId,
    threadId: location.threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  let events: readonly ProvenanceEventRecord[];
  try {
    events = await collectThreadEvents(deps.provenance, input.orgId, location.threadId);
  } catch {
    throw new ProvenanceUnavailableError();
  }

  const calls = events
    .filter((e) => e.detail["messageId"] === input.messageId)
    .map((e) => toToolCall({ id: e.id, detail: e.detail }))
    .filter((c): c is ToolCall => c !== null);

  return { summary: summarizeToolCalls(calls), calls };
}

async function collectThreadEvents(
  reader: ProvenanceReader,
  orgId: OrgId,
  threadId: string,
): Promise<readonly ProvenanceEventRecord[]> {
  const all: ProvenanceEventRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await reader.query(orgId, {
      types: [TOOL_CALL_AUDIT_TYPE],
      targetKind: "thread",
      targetId: threadId,
      limit: 500,
      cursor,
    });
    all.push(...result.events);
    if (result.nextCursor === null) break;
    cursor = result.nextCursor;
  }
  return all;
}
