/**
 * #1584 -- Byte read path for chat attachments (click to preview/download).
 *
 * Authorization is **read, not write**: unlike `uploadAttachment`'s `NO_WRITE_ROLE` gate, any role
 * that can see the thread can read attachment bytes, including `observer` -- `resolve-visibility.ts`
 * header explicitly lists "file download" as a read path that must go through `resolveVisibility`,
 * and this use case implements that requirement.
 *
 * Orchestration order:
 *   ① Thread visibility: `findThreadFacts` → `resolveVisibility`; invisible ⇒ `ThreadNotVisibleError`
 *      (controller maps to bare 404, I-3, identical to a missing attachment so "thread exists but
 *      you cannot see it" is not leaked).
 *   ② Attachment row: `attachments.findById` returns `Guarded`, disclosed via ①'s `outcome.base` --
 *      missing row returns the same bare 404 as ①, without distinguishing "thread invisible" from
 *      "thread visible but attachment id not found".
 *   ③ Object storage: `store.get(storageRef)`. Theoretically never null (object storage written
 *      before DB, see `upload-attachment.ts` ④) -- if it ever happens (manual deletion, orphan row
 *      after storage failure), honestly report `ObjectMissingError` (controller maps to 503) rather
 *      than pretending 200 with empty bytes.
 */
import type { OrgId } from "../../domain/org-id";
import type { AttachmentCommandRepository } from "./upload-attachment";
import type { ObjectStore } from "../artifact/ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import { discloseDecided, isDisclosed } from "../security/permission-filter";

export class ObjectMissingError extends Error {
  constructor(readonly storageRef: string) {
    super(`object missing for ${storageRef}`);
  }
}

export interface GetAttachmentContentDeps extends ResolveVisibilityDeps {
  readonly attachments: AttachmentCommandRepository;
  readonly store: ObjectStore;
}

export interface GetAttachmentContentInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly attachmentId: string;
}

export interface AttachmentContent {
  readonly filename: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
  readonly noStore?: boolean;
}

export async function getAttachmentContent(
  deps: GetAttachmentContentDeps,
  input: GetAttachmentContentInput,
): Promise<AttachmentContent> {
  // ① Thread visibility
  const facts = await deps.chat.findThreadFacts(input.orgId, input.threadId);
  if (facts === null) throw new ThreadNotVisibleError();
  const outcome = await resolveVisibility(deps, {
    userId: input.userId, orgId: input.orgId, threadId: input.threadId, projectId: facts.projectId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();
  // Read path has no write-permission gate—observers can read attachments just like other roles (aligned with listMessages).

  // ② Attachment row—unlocked by the same outcome.base; not-found and invisible return the same code.
  const guardedRow = await deps.attachments.findById(input.orgId, input.threadId, input.attachmentId);
  const disclosed = discloseDecided(guardedRow, outcome.base);
  if (!isDisclosed(disclosed) || disclosed.payload === null) throw new ThreadNotVisibleError();
  const row = disclosed.payload;

  // ③ Object storage
  const bytes = await deps.store.get(row.storageRef);
  if (bytes === null) throw new ObjectMissingError(row.storageRef);

  const governed = await deps.chat.sourcePrivacyGoverned?.(input.orgId,input.threadId) ?? false;
  return { filename: row.filename, mime: row.mime, bytes, ...(governed ? { noStore:true } : {}) };
}
