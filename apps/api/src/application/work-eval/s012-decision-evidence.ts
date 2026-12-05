import type { FixtureToolbox } from "./fixture-tools";
import type { Assessment, DecisionArtifact, DecisionAssumption, S012Omission } from "./s012-fixture";
import type { Certainty, Floor } from "./s012-decision-policy";

type Claim = Extract<DecisionArtifact, { kind: "claims" }>["claims"][number];
type Finding = Extract<DecisionArtifact, { kind: "findings" }>["findings"][number];
type Allowed = Exclude<Claim["allowedAssertion"], "omit">;
type Basis =
  | { kind: "claim"; claimId: string; certainty: Exclude<Certainty, "insufficient">; allowedAssertion: Allowed }
  | { kind: "finding"; findingId: string; confidence: Finding["confidence"] }
  | { kind: "assumption"; assumptionId: string }
  | { kind: "unknown" }
  | { kind: "withheld"; reason: "unauthorized" };
export type Cell = { criterionId: string; rating: Assessment["rating"] | "unknown"; basis: Basis; note: string };
export type CellAssessment = { cell: Cell; floor: Floor; demandEvidence: boolean; utility?: number; omission?: S012Omission };

type Upstream = { claims: Claim[]; findings: Finding[]; assumptions: DecisionAssumption[] };

export function createEvidenceReader(tools: FixtureToolbox, audience: string[], data: Upstream) {
  const cached = new Map<string, S012Omission | null>();
  const cite = (reference: string | undefined) => {
    if (!reference) return "citation-reverify-failed";
    if (!cached.has(reference)) {
      const source = tools.readDecisionArtifact(reference);
      cached.set(reference, source?.kind !== "citation" ? "citation-reverify-failed"
        : source.deniedAudience?.some(user => audience.includes(user)) ? "unauthorized" : source.state ?? null);
    }
    return cached.get(reference) ?? null;
  };
  return (criterionId: string, assessment: Assessment | undefined): CellAssessment => {
    const demandEvidence = assessment?.loadBearing ?? true;
    const missing = (reason?: S012Omission): CellAssessment => ({
      cell: reason === "unauthorized" && assessment ? {
        criterionId, rating: assessment.rating, basis: { kind: "withheld", reason },
        note: "该依据对当前受众不可见。",
      } : { criterionId, rating: "unknown", basis: { kind: "unknown" }, note: "缺少可复核依据。" },
      floor: "unknown-present", demandEvidence, ...(reason ? { omission: reason } : {}),
    });
    if (!assessment) return missing();
    const { basis: link } = assessment;
    const result = (basis: Basis, note: string, floor: Floor): CellAssessment => ({
      cell: { criterionId, rating: assessment.rating, basis, note }, floor, demandEvidence,
      ...(Number.isFinite(assessment.utility) ? { utility: assessment.utility } : {}),
    });
    if (link.kind === "claim") {
      const claim = data.claims.find(item => item.claimId === link.id);
      if (!claim) return missing("citation-reverify-failed");
      if (claim.unverified || claim.certainty === "insufficient" || claim.allowedAssertion === "omit") return missing("insufficient-certainty");
      const omissions = claim.sourceIds.length ? claim.sourceIds.map(cite) : ["citation-reverify-failed" as const];
      const omission = omissions.includes("unauthorized") ? "unauthorized" : omissions.find(reason => reason !== null);
      if (omission) return missing(omission);
      const wording = { state: "已有可复核依据。", likely: "依据支持可能方向。", preliminary: "目前仅有初步迹象。", "hypothesis-only": "目前只支持待检验假设。" };
      return result({ kind: "claim", claimId: claim.claimId, certainty: claim.certainty, allowedAssertion: claim.allowedAssertion },
        wording[claim.allowedAssertion], claim.certainty);
    }
    if (link.kind === "finding") {
      const finding = data.findings.find(item => item.findingId === link.id);
      if (!finding) return missing("citation-reverify-failed");
      const omission = cite(finding.sourceId);
      if (omission) return missing(omission);
      return result({ kind: "finding", findingId: finding.findingId, confidence: finding.confidence }, "已有可复核的研究发现。", "assumption-only");
    }
    const assumption = data.assumptions.find(item => item.assumptionId === link.id && item.optionId === assessment.optionId);
    if (!assumption) return missing("citation-reverify-failed");
    return result({ kind: "assumption", assumptionId: assumption.assumptionId }, "该判断取决于待验证假设。", "assumption-only");
  };
};
