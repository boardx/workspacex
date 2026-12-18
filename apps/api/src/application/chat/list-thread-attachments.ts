import type {Attachment as PublicAttachment} from "@repo/contracts/chat-file-upload";
/**
 * `listThreadAttachments` -- right-rail "Materials" list (#728 D9, human decision 2026-08-21 Option A:
 * build the two tabs backed by real data first -- "Artifacts + Materials"; keep transcription controls
 * above the message panel instead of moving them to the right rail; defer "Execution/Insights" until
 * backend modeling -- see `docs/proposals/CHAT-728-PENDING-DECISIONS.md` section D9).
 *
 * Same authz split as `list-thread-artifacts.ts`: call `resolveVisibility` first, and throw
 * `ThreadNotVisibleError` if invisible/nonexistent (controller maps to bare 404 without reasonCode,
 * I-3). `projectId` supports `null` (personal threads, completed in issue #1824 -- `resolveVisibility`
 * already supported it, but this layer had not wired it up).
 *
 * ⚠ Returns only attachments **already attached to a message** (`message_id IS NOT NULL`) -- pending
 *   attachments still uploading in the composer before sending are not "materials": they are draft
 *   state, not outputs produced by the conversation.
 */
import type { OrgId } from "../../domain/org-id";
import type { AttachmentCommandRepository } from "./upload-attachment";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

export interface ThreadAttachmentItem extends Pick<PublicAttachment,"extractionStatus"|"extractionError"> {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: string;
  readonly messageId: string;
  readonly extractedExcerpt?: string | null;
}

export interface ListThreadAttachmentsDeps extends ResolveVisibilityDeps {
  readonly attachments: AttachmentCommandRepository;
}

export interface ListThreadAttachmentsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /**
   * `null` = personal thread (issue #1824) -- `resolveVisibility` dispatches `projectId === null`
   * to `resolvePersonalVisibility`, using the same existing dispatch rule as `listThreadArtifacts`
   * (2026-08-21 decision). Previously this was mistakenly typed as non-null `string`, breaking the
   * personal-chat materials panel end-to-end -- not by design, just narrower than what
   * `resolveVisibility` already supported.
   */
  readonly projectId: string | null;
  readonly threadId: string;
}

export interface ListThreadAttachmentsResult {
  readonly items: readonly ThreadAttachmentItem[];
}

export async function listThreadAttachments(
  deps: ListThreadAttachmentsDeps,
  input: ListThreadAttachmentsInput,
): Promise<ListThreadAttachmentsResult> {
  const { userId, orgId, projectId, threadId } = input;

  const outcome = await resolveVisibility(deps, { userId, orgId, projectId, threadId });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const rows = await deps.attachments.listSentByThread(orgId, threadId);
  const items = rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    mime: r.mime,
    bytes: r.bytes,
    createdAt: r.createdAt,
    messageId: r.messageId,
    ...(r.extractionStatus!==undefined?{extractionStatus:r.extractionStatus,extractionError:r.extractionError}:{}),
    ...(r.extractedExcerpt ? { extractedExcerpt: r.extractedExcerpt } : {}),
  }));

  return { items };
}
