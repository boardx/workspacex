import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const period = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
const scope = z.object({ projectId: id, period }).strict();
const ref = z.object({ artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const request = scope.extend({ register: ref });
const register = scope.extend({
  syntheticOnly: z.literal(true),
  kind: z.literal("monthly-journal-review-register"),
  coverage: z.enum(["complete-synthetic-sample", "partial"]),
  rows: z.array(z.object({
    entryId: id, preparerRef: id.nullable(), anchor: id,
    review: z.object({ reviewerRef: id.nullable(), result: z.enum(["no-issue-recorded", "issue-open", "pending"]), anchor: id }).strict().nullable(),
  }).strict()).max(200),
});

/** Classifies recorded observations only. A synthetic review marker never grants authority. */
export async function readS084JournalControl(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  input: unknown,
) {
  const parsed = request.safeParse(input);
  if (!parsed.success) return null;
  const { projectId, period, register: locator } = parsed.data;
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (trusted?.projectId !== projectId) return null;

  try {
    const { bytes, metadata } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, projectId, {
      versionId: locator.versionId, expectedSha256: locator.sha256,
    });
    if (metadata.artifactId !== locator.artifactId || metadata.versionId !== locator.versionId ||
        metadata.contentHash !== locator.sha256 || metadata.sizeBytes !== bytes.length ||
        versionContentHash([computeContentHash(bytes)]) !== locator.sha256) return null;
    const source = register.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (source.projectId !== projectId || source.period !== period ||
        new Set(source.rows.map(row => row.entryId)).size !== source.rows.length) return null;

    const findings = source.rows.map(({ entryId, preparerRef, anchor, review }) => {
      let status: "issue-open" | "same-person" | "review-unverified" | "no-issue-recorded";
      if (review?.result === "issue-open") status = "issue-open";
      else if (!review || !preparerRef || !review.reviewerRef) status = "review-unverified";
      else if (preparerRef === review.reviewerRef) status = "same-person";
      else status = review.result === "pending" ? "review-unverified" : "no-issue-recorded";
      return { entryId, status, journalAnchor: anchor, reviewAnchor: review?.anchor ?? null };
    });
    const observedExceptions = findings.filter(row => row.status === "issue-open" || row.status === "same-person").length;
    const complete = source.coverage === "complete-synthetic-sample" && findings.length > 0 &&
      findings.every(row => row.status === "no-issue-recorded");
    return {
      check: "journal-review" as const, projectId, period, source: locator, findings, observedExceptions,
      state: observedExceptions ? "open-exceptions" : complete ? "evidence-ready" : "unknown",
      requiresHumanDecision: true as const,
    };
  } catch {
    return null;
  }
}
