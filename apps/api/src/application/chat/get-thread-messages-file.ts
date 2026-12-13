/**
 * `getThreadMessagesFile` -- a thread's `messages.jsonl` (F109 · uc-8-1 UC-6 · I-16 / I-12).
 *
 * ## File-first implemented by "not implementing"
 *
 * This module has **no** materialization logic of its own. It calls phase-00 F04's
 * `materializeArtifact` with `source: "conversation"` -- whose materialization plan literally
 * specifies `messages.jsonl` (`domain/artifact/materialization.ts`). Consequently:
 *
 *   · The filename is not chosen here (changing it means editing that table, which triggers F04's assertions);
 *   · The bytes → object storage → read-back verification → `artifact_versions` write sequence is not rewritten here;
 *   · 22-files (F31's `wsx_visible_artifacts`) lists the `artifacts` table, so "visible in the
 *     file browser" holds **automatically** without registering anything a second time.
 *
 * Creating a separate chat-files table would immediately create two evidence planes -- exactly
 * what `coverage.md` gap 10 / `design-signoff.md` X-5 warn against. `chat_thread_files`
 * (migration 0029) **stores only a pointer**: thread → that artifact version.
 *
 * ## "Exactly one" is a primary key, not an `if`
 *
 * I-16 requires exactly one `messages.jsonl` per thread (**conversation-level file granularity**,
 * not one file per message). This is enforced via `chat_thread_files.thread_id` as PK + returning
 * early if already registered. Writing "check if exists, else create" without a PK would allow
 * two concurrent requests to create two versions that each "look valid".
 *
 * ⚠ Therefore this port is **idempotent**: repeated calls return the same `objectKey` / `sha256`.
 *   It does **not** re-materialize when more messages arrive -- versions are immutable
 *   (phase-00 I-2/I-3), and "when to produce a new version" belongs to F04/F05 pin semantics,
 *   not to a read/list port.
 *   ⇒ **Known limitation**: file contents are a snapshot from first access. Reported as-is without inventing a refresh policy.
 *
 * ## Same-source authorization with threads (I-12)
 *
 * Precondition is `resolveVisibility` -- verbatim the same function as `getThread` / `listThreads`.
 * "The file browser is not a permission bypass" is expressed in code by this single import,
 * not by a second ACL in this file.
 */
import type { OrgId } from "../../domain/org-id";
import { observerMayReadMessage } from "../../domain/chat/thread-visibility";
import { messageBadges } from "../../domain/chat/thread-badges";
import { computeContentHash } from "../../domain/artifact/content-hash";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import {
  materializeArtifact,
  MaterializationFailedError,
  type MaterializeDeps,
} from "../artifact/materialize-artifact";
import type { ChatMessageRow, ChatRepository, ThreadFileRecord } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

/** Cannot be materialized -- contract's `FILE_NOT_MATERIALIZED`. */
export class FileNotMaterializedError extends Error {
  constructor() {
    super("file_not_materialized");
  }
}

/**
 * ⚠ `materialize` is a **nested** dependency group, not flattened in.
 *
 * Both `ResolveVisibilityDeps` and `MaterializeDeps` have `repo` and `ids`, referring to
 * **completely different things** (identity repo / artifact repo; decision id / artifact id).
 * Flattening would let identically named fields clobber each other while still compiling and
 * running -- silently turning decisionId in audit logs into an artifact id. Kept separate on purpose.
 */
export interface GetThreadMessagesFileDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly materialize: MaterializeDeps;
}

export interface GetThreadMessagesFileInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly threadId: string;
}

export interface ThreadMessagesFileResult {
  readonly objectKey: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly downloadUrl: string;
}

/**
 * One line in `.jsonl` for a single message.
 *
 * `id` is the **Segment anchor** (latter half of I-16: anchor is `messageId`).
 * Locating a message therefore means finding a line by `id` in this single file, not looking for "that message's file".
 */
interface MessagesJsonlLine {
  readonly id: string;
  readonly authorKind: "human" | "agent";
  readonly agentId: string | null;
  readonly badges: readonly string[];
  readonly body: string;
  readonly createdAt: string;
}

/**
 * Conversation → JSONL bytes. **One line per message, one file per conversation.**
 *
 * Exported `badges` go through `messageBadges()` -- the same function as thread cards and
 * message headers (I-13). Rewriting `m.reviewPending ? [...] : []` here would let downloaded
 * evidence files drift from the UI, and nobody would notice the mismatch in the UI.
 */
export function messagesToJsonl(rows: readonly ChatMessageRow[]): Uint8Array {
  const lines = rows.map((m) => {
    const line: MessagesJsonlLine = {
      id: m.id,
      authorKind: m.authorKind,
      agentId: m.agentId,
      badges: messageBadges(m),
      body: m.body,
      createdAt: m.createdAt,
    };
    return JSON.stringify(line);
  });
  // Trailing newline: JSONL convention, and keeps `wc -l` equal to the message count --
  // without it, the last message disappears in line-count statistics.
  return new TextEncoder().encode(lines.length === 0 ? "" : `${lines.join("\n")}\n`);
}

export async function getThreadMessagesFile(
  deps: GetThreadMessagesFileDeps,
  input: GetThreadMessagesFileInput,
): Promise<ThreadMessagesFileResult> {
  const outcome = await resolveVisibility(deps, input);
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  if (await deps.chat.sourcePrivacyGoverned?.(input.orgId,input.threadId)) throw new FileNotMaterializedError();
  const existing = await deps.chat.findThreadFile(input.orgId, input.threadId);
  if (existing !== null) return toResult(existing);

  const guarded = await deps.chat.findMessages(input.orgId, input.threadId);
  if (guarded === null) throw new ThreadNotVisibleError();
  const disclosed = discloseDecided(guarded, outcome.base);
  if (!isDisclosed(disclosed)) throw new ThreadNotVisibleError();

  // ⭐ Same observer filter as `getThread`: those lines **do not exist** in the file downloaded by observers,
  //   not "download the full file and hide them in the UI". Once a file is written out, it is outside UI control.
  //
  // FF-103: apply observer filtering **for all requesters**, without branching by the current requester's role. Each thread's file is materialized
  //   only once (see file header for primary key), and everyone afterward gets that same copy—deciding content by the "first requester's" role
  //   would leak raw transcript / private chat lines to every subsequent observer if a member fetched first. The shared copy must be the intersection
  //   everyone authorized to fetch it is allowed to read. Trade-off (reported as-is): files downloaded by members also omit raw transcript lines.
  const rows = disclosed.payload.filter((m) => observerMayReadMessage(m, outcome.thread));

  const bytes = messagesToJsonl(rows);
  if (bytes.byteLength === 0) {
    // Empty threads cannot materialize a file (F04's `size_bytes > 0`). This is the contract's `FILE_NOT_MATERIALIZED`,
    // not faking a 0-byte file to make the endpoint "look like it works".
    throw new FileNotMaterializedError();
  }

  let materialized;
  try {
    materialized = await materializeArtifact(deps.materialize, {
      orgId: input.orgId,
      projectId: input.projectId,
      // ⚠ Filename comes from this tier's materialization plan, not from this file. See file header.
      source: "conversation",
      title: `对话 ${input.threadId} · messages.jsonl`,
      actorId: input.userId,
      parts: { "messages.jsonl": bytes },
    });
  } catch (e) {
    if (e instanceof MaterializationFailedError) throw new FileNotMaterializedError();
    throw e;
  }

  const record: ThreadFileRecord = {
    artifactId: materialized.artifactId,
    objectKey: materialized.materializedKeys[0]!,
    // Object's sha256, not the artifact's composite contentHash: the contract's `sha256` refers to
    // **this file**, whereas `contentHash` is a hash of the hashes of all parts in the version.
    // For a single-part session both values happen to match, but their meanings differ—a bug here would go unnoticed.
    sha256: computeContentHash(bytes),
    sizeBytes: bytes.byteLength,
  };
  await deps.chat.recordThreadFile(input.orgId, input.threadId, record);
  return toResult(record);
}

function toResult(r: ThreadFileRecord): ThreadMessagesFileResult {
  return {
    objectKey: r.objectKey,
    sha256: r.sha256,
    sizeBytes: r.sizeBytes,
    // ⚠ Download goes through the API route rather than a direct object-storage URL: a direct URL bypasses `resolveVisibility`,
    //   and the whole point of I-12 is that file downloads and thread reads go through the same gate.
    downloadUrl: `/chat/threads/${encodeURIComponent(r.artifactId)}/messages-file/download`,
  };
}
