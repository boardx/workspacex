import { isDeepStrictEqual } from "node:util";
import { CompetitiveAnalysisCandidateInput, CompetitiveAnalysisCandidateOutput } from "@repo/contracts/competitive-analysis-candidate";
import type { z } from "zod";

const freshnessDays = { pricing: 90, feature: 180, integration: 180, compliance: 365, positioning: 365 };
const evidencePriority = ["hands-on-test", "regulatory-filing", "third-party-review", "customer-reported", "vendor-claim"] as const;

type Input = z.infer<typeof CompetitiveAnalysisCandidateInput>;

/** Check the untrusted executor result against the exact worksheet used for execution. */
export function verifyCompetitiveAnalysisTrial(trustedInput: Input, untrustedResult: unknown) {
  const parsed = CompetitiveAnalysisCandidateOutput.safeParse(untrustedResult);
  if (!parsed.success || !parsed.data.ok) return false;

  const output = parsed.data;
  const { comparisonBasis, source, capabilities, competitors, observations } = trustedInput;
  const competitorIds = new Set(competitors.map(item => item.competitorId));
  const featureIds = new Set(capabilities.map(item => item.featureId));
  if (competitors.filter(item => item.tier === "self").length !== 1 ||
      competitorIds.size !== competitors.length || featureIds.size !== capabilities.length ||
      new Set(observations.map(item => item.evidenceId)).size !== observations.length ||
      observations.some(item => !competitorIds.has(item.competitorId) || !featureIds.has(item.featureId) ||
        item.observedAt > comparisonBasis.asOf || (item.explicitUnsupported === true && item.position !== "no"))) return false;
  if (!isDeepStrictEqual(output.source, source) || !isDeepStrictEqual(output.comparisonBasis, comparisonBasis)) return false;
  const inScope = observations.filter(({ basis }) =>
    basis.geography === comparisonBasis.geography &&
    basis.segment === comparisonBasis.segment &&
    basis.edition === comparisonBasis.edition);
  const scopedIds = new Set(inScope.map(item => item.evidenceId));
  const offScope = observations.filter(item => !scopedIds.has(item.evidenceId)).map(item => item.evidenceId);
  if (!isDeepStrictEqual(output.offScopeEvidenceIds, offScope)) return false;

  const unknowns = [];
  let index = 0;
  for (const { competitorId } of competitors) {
    for (const { featureId, attributeClass } of capabilities) {
      const row = output.matrix[index++];
      const usable = inScope.filter(item => item.competitorId === competitorId && item.featureId === featureId &&
        item.position !== "silent" && (item.position !== "no" || item.sourceClass !== "vendor-claim" || item.explicitUnsupported === true));
      const threshold = Date.parse(comparisonBasis.asOf) - freshnessDays[attributeClass] * 86_400_000;
      const current = usable.filter(item => Date.parse(item.observedAt) >= threshold);
      const selected = current.length ? current : usable;
      const positions = new Set(selected.map(item => item.position));
      const status = positions.size === 1 ? selected[0]?.position ?? "unknown" : "unknown";
      const strongestSourceClass = status === "unknown" ? null :
        evidencePriority.find(kind => selected.some(item => item.sourceClass === kind));

      if (!row || row.competitorId !== competitorId || row.featureId !== featureId || row.status !== status ||
          row.stale !== (selected.length > 0 && current.length === 0) || row.strongestSourceClass !== strongestSourceClass ||
          !isDeepStrictEqual(row.evidenceIds, selected.map(item => item.evidenceId))) return false;

      if (status === "unknown") {
        unknowns.push({
          competitorId, featureId,
          evidenceNeeded: positions.size > 1 ? "resolve-conflicting-observations" : "explicit-in-scope-observation",
        });
      }
    }
  }
  return index === output.matrix.length && isDeepStrictEqual(output.unknowns, unknowns);
}
