import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const period = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
const scope = z.object({ projectId: id, period }).strict();
const locator = z.object({ artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const request = scope.extend({ snapshot: locator });
const snapshot = scope.extend({
  kind: z.literal("monthly-cutoff-observations"),
  syntheticOnly: z.literal(true),
  coverage: z.enum(["complete-synthetic-sample", "partial"]),
  rows: z.array(z.object({
    entryId: id, serviceDate: z.string().date().nullable(), postingPeriod: period.nullable(), anchor: id,
  }).strict()).max(200),
});

/** Tests a declared calendar-month cutoff sample; coverage and judgment remain subject to human review. */
export async function readS084CutoffControl(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  input: unknown,
) {
  const parsed = request.safeParse(input);
  if (!parsed.success) return null;
  const { projectId, period, snapshot: ref } = parsed.data;
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (trusted?.projectId !== projectId) return null;

  try {
    const { metadata, bytes } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, projectId, {
      versionId: ref.versionId, expectedSha256: ref.sha256,
    });
    if (metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId ||
        metadata.contentHash !== ref.sha256 || metadata.sizeBytes !== bytes.length ||
        versionContentHash([computeContentHash(bytes)]) !== ref.sha256) return null;

    const source = snapshot.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (source.projectId !== projectId || source.period !== period ||
        new Set(source.rows.map(row => row.entryId)).size !== source.rows.length) return null;

    const findings = source.rows.map(({ entryId, serviceDate, postingPeriod, anchor }) => {
      const servicePeriod = serviceDate?.slice(0, 7) ?? null;
      const relevant = servicePeriod === period || postingPeriod === period;
      const status = servicePeriod === null || postingPeriod === null ? "unknown"
        : !relevant ? "outside-period" : servicePeriod === postingPeriod ? "aligned" : "cutoff-difference";
      return { entryId, servicePeriod, postingPeriod, anchor, status };
    });
    const exceptionCount = findings.filter(row => row.status === "cutoff-difference").length;
    const relevant = findings.some(row => row.status === "aligned");
    const complete = source.coverage === "complete-synthetic-sample" && relevant && !findings.some(row => row.status === "unknown");
    return {
      check: "cutoff-review" as const, projectId, period, source: ref, findings,
      state: exceptionCount ? "open-exceptions" : complete ? "evidence-ready" : "unknown",
      observedExceptionCount: exceptionCount, requiresHumanDecision: true as const,
    };
  } catch {
    return null;
  }
}
