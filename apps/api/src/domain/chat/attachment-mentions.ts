/**
 * Issue #3727 -- server-side resolution of `@filename` mentions referencing prior attachments
 * (pure functions, directly unit-tested).
 *
 * ## Why resolved server-side instead of passing IDs from the frontend
 *
 * The composer `@` picker inserts `@<filename> ` as plain text without touching `attachmentIds`
 * (`ATTACHMENT_NOT_PENDING` forbids re-attaching an attachment to a second message). The run
 * side previously only checked `message_id = triggerMessageId`, so mentioning an earlier turn's
 * screenshot left `/inputs` and vision inputs empty (`maau-recursive-asset-report` on devapp).
 *
 * ## Rules (shared by `pg-native-run-inputs.ts` and `pg-run-image-input.ts`)
 *
 *   1. All attachments directly on the trigger message are kept as-is.
 *   2. Prior attachments from human messages by the same author in the same thread are included
 *      when `@<filename>` appears in the body followed by whitespace, EOL, punctuation, or CJK.
 *      Because filenames may contain spaces, we search for known filenames in the body rather
 *      than tokenizing the body.
 *   3. Duplicate filenames resolve to the newest (`created_at` desc, tie-break `id` desc); if
 *      the trigger message already has an attachment with that filename, prior copies are skipped.
 *   4. Order: trigger-message attachments first (by `id`), then mentioned attachments (by `created_at`).
 *
 * Authorization is enforced upstream by the SQL query (same thread, same author, human message).
 */

export interface RunAttachmentCandidate {
  readonly id: string;
  readonly filename: string;
  readonly message_id: string | null;
  readonly created_at: string | number | Date;
}

/**
 * Allowed boundary after a mentioned filename: whitespace, EOL, common punctuation, or CJK
 * characters (added 2026-09-18 after devapp testing: users naturally type `@MAAU.png` directly
 * followed by CJK text without a space; CJK chars cannot extend ASCII file extensions, while
 * `@a.png.bak` != `a.png` and `@MAAU.png2` != `MAAU.png` still hold).
 */
const TRAILING = "(?=\\s|$|[,，。；;:：!！?？)）\\]】]|\\p{Script=Han}|\\p{Script=Hiragana}|\\p{Script=Katakana}|\\p{Script=Hangul})";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Returns whether `body` mentions `@<filename>` with a valid trailing boundary. */
export function isAttachmentMentioned(body: string, filename: string): boolean {
  if (!filename) return false;
  return new RegExp(`@${escapeRegExp(filename)}${TRAILING}`, "u").test(body);
}

/** Fast pre-check: if the body has no `@<non-space>`, skip querying historical attachments. */
export function mayMentionAttachments(body: string): boolean {
  return /@\S/u.test(body);
}

function createdAtMs(value: RunAttachmentCandidate["created_at"]): number {
  const n = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Narrows SQL-filtered candidates to the run's effective attachments: trigger-message attachments
 * plus prior attachments mentioned in `body`.
 */
export function selectRunScopedAttachments<T extends RunAttachmentCandidate>(
  rows: readonly T[],
  inputMessageId: string,
  body: string,
): T[] {
  const current = rows.filter((r) => r.message_id === inputMessageId).sort((a, b) => a.id.localeCompare(b.id));
  const taken = new Set(current.map((r) => r.filename));
  const latestByFilename = new Map<string, T>();
  for (const row of rows) {
    if (row.message_id === inputMessageId || taken.has(row.filename)) continue;
    if (!isAttachmentMentioned(body, row.filename)) continue;
    const prev = latestByFilename.get(row.filename);
    if (
      !prev ||
      createdAtMs(row.created_at) > createdAtMs(prev.created_at) ||
      (createdAtMs(row.created_at) === createdAtMs(prev.created_at) && row.id.localeCompare(prev.id) > 0)
    ) latestByFilename.set(row.filename, row);
  }
  const mentioned = [...latestByFilename.values()].sort(
    (a, b) => createdAtMs(a.created_at) - createdAtMs(b.created_at) || a.id.localeCompare(b.id),
  );
  return [...current, ...mentioned];
}
