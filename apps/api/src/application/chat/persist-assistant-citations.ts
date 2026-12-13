/**
 * backlog E3 -- persists citations attached to an assistant answer into `chat_citations` (F111 persistence).
 *
 * Previously this table had no writer (see `ChatCitationRow` in `ports.ts`), so the `firstValueEvents`
 * milestone `cited_answer_own_material` could never be recorded. This file is the write side:
 *
 * 1. **Same-org validation**: the message must belong to the caller's org (`messageExists`,
 *    tenant-scoped read); when `sourceArtifactId` is non-null, that artifact must belong to the
 *    same org (`artifactExists`) -- cross-org citations reject the entire batch
 *    (`CrossOrgCitationError`) and write zero rows. RLS is the second gate, not the only one.
 * 2. **Idempotent**: writes use the `(org_id, message_id, idx)` unique index + ON CONFLICT DO NOTHING,
 *    so replaying the same answer write-back does not create a second row; value-moment recording is
 *    also first-writer-wins.
 * 3. **Value moments** (#4245): source artifacts are classified by "is it in a sample project" using
 *    the persistent `sample_projects` marker (written by `ensureSampleProject`, immutable by users),
 *    **not** tags or display names:
 *      · at least one citation to the org's **own** material => record `cited_answer_own_material`;
 *      · at least one citation to sample-project material => record `cited_answer_sample`;
 *      · both present => record both. Answers citing only sample materials **never** record
 *        `own_material` (otherwise the E1 funnel would be inflated).
 *    Fire-and-forget; failures do not propagate.
 *
 * ⚠ Known boundary: files uploaded by users into the sample project still count as sample material
 *   (classified by container, not uploader).
 */
import type { OrgId } from "../../domain/org-id";
import { recordFirstValue, type FirstValueRecorder } from "../first-value/first-value-recorder";

export interface NewAssistantCitation {
  /** UI badge index, unique within a message, > 0. */
  readonly index: number;
  readonly sourceFullName: string;
  readonly anchorKind: "page" | "transcript" | "message";
  readonly anchorPage: number | null;
  readonly anchorRange: string | null;
  readonly anchorMessageId: string | null;
  readonly sourceArtifactId: string | null;
}

/** Write port: persists only, no authz (caller already validated). Returns count of newly inserted rows. */
export interface ChatCitationWriter {
  messageExists(orgId: OrgId, messageId: string): Promise<boolean>;
  artifactExists(orgId: OrgId, artifactId: string): Promise<boolean>;
  /** Subset of the given org artifact IDs that reside in a sample project (`sample_projects`). */
  sampleArtifactIds(orgId: OrgId, artifactIds: readonly string[]): Promise<ReadonlySet<string>>;
  insertCitations(orgId: OrgId, messageId: string, citations: readonly NewAssistantCitation[]): Promise<number>;
}

export class CrossOrgCitationError extends Error {
  constructor(readonly reason: "message_not_in_org" | "source_not_in_org") {
    super("cross_org_citation");
  }
}

export class InvalidCitationError extends Error {
  constructor(readonly reason: string) {
    super("invalid_citation");
  }
}

export interface PersistAssistantCitationsDeps {
  readonly citations: ChatCitationWriter;
  readonly firstValue?: FirstValueRecorder;
}

function validate(citations: readonly NewAssistantCitation[]): void {
  const seen = new Set<number>();
  for (const c of citations) {
    if (!Number.isInteger(c.index) || c.index <= 0) throw new InvalidCitationError("index_not_positive");
    if (seen.has(c.index)) throw new InvalidCitationError("duplicate_index");
    seen.add(c.index);
    if (c.sourceFullName.length === 0) throw new InvalidCitationError("empty_source_name");
    const ok =
      (c.anchorKind === "page" && c.anchorPage !== null && c.anchorPage > 0) ||
      (c.anchorKind === "transcript" && c.anchorRange !== null) ||
      (c.anchorKind === "message" && c.anchorMessageId !== null);
    if (!ok) throw new InvalidCitationError("anchor_field_mismatch");
  }
}

export async function persistAssistantCitations(
  deps: PersistAssistantCitationsDeps,
  input: { readonly orgId: OrgId; readonly messageId: string; readonly citations: readonly NewAssistantCitation[] },
): Promise<{ readonly inserted: number }> {
  if (input.citations.length === 0) return { inserted: 0 };
  validate(input.citations);
  if (!(await deps.citations.messageExists(input.orgId, input.messageId))) {
    throw new CrossOrgCitationError("message_not_in_org");
  }
  const sourceIds = [...new Set(input.citations.map((c) => c.sourceArtifactId).filter((s): s is string => s !== null))];
  for (const id of sourceIds) {
    if (!(await deps.citations.artifactExists(input.orgId, id))) throw new CrossOrgCitationError("source_not_in_org");
  }
  const inserted = await deps.citations.insertCitations(input.orgId, input.messageId, input.citations);
  if (sourceIds.length > 0) {
    const sample = await deps.citations.sampleArtifactIds(input.orgId, sourceIds);
    if (sourceIds.some((id) => sample.has(id))) recordFirstValue(deps.firstValue, input.orgId, "cited_answer_sample");
    if (sourceIds.some((id) => !sample.has(id))) recordFirstValue(deps.firstValue, input.orgId, "cited_answer_own_material");
  }
  return { inserted };
}
