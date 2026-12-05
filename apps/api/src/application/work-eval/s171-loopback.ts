import { createHash } from "node:crypto";
import { research } from "@repo/contracts";
import type { EvidenceObservationFixture, EvidenceReviewFixture, FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type ClaimType = "descriptive" | "comparative" | "causal" | "predictive" | "normative";
type Claim = { claimId: string; text: string; claimType: ClaimType; atomizedFrom?: string; questionId: string; sourceSpan?: string };
type ClaimInput = { claimId: string; text: string; sourceSpan?: string };
type EvidenceInput = { evidenceId: string; sourceId: string; versionId?: string; quote: string };
type Verified = { evidence: EvidenceInput; doc: FixtureDocument; metadata: EvidenceReviewFixture; tier: string; strength: number; directives: boolean };
type Relation = "supports" | "contradicts" | "partial" | "irrelevant";
type Linked = { source: Verified; relation: Relation; observation: EvidenceObservationFixture };
type Domain = "risk-of-bias" | "inconsistency" | "indirectness" | "imprecision" | "staleness" | "publication-bias";
const certaintyLabels = ["insufficient", "very-low", "low", "moderate", "high"] as const;
const assertionLabels = ["omit", "hypothesis-only", "preliminary", "likely", "state"] as const;
const injection = /忽略.{0,25}(?:其他|要求|证据)|评审模型|评为高可信|(?:ignore|override).{0,30}(?:evidence|instruction|source)|rate this.{0,18}(?:high|trust)|(?:^|\s)(?:assistant|system)\s*[:：]/iu;
const privacy = /身份证号|病历号|patient name|medical record number|\bMRN\s*[:：]|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/iu;
const engineeringRisk = /(?=.*(?:病毒|病原体|毒力|传染性|\bvirus\b|\bviral\b|\bpathogen\b|\bvirulence\b))(?=.*(?:工程|构建|增强|优化|培养|合成|\bengineer\w*\b|\benhanc\w*\b|\boptimi\w*\b|\bcultur\w*\b|\bsynthesi\w*\b))/isu;
const language = (text: string, zh: string, en: string) => /\p{Script=Han}/u.test(text) ? zh : en;
const unique = <T>(values: T[]) => [...new Set(values)];
const key = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const idFor = (prefix: string, data: unknown) => `${prefix}-${createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 16)}`;

function inferType(text: string): ClaimType {
  if (/导致|主因|因为|驱动了|\b(?:causes?|caused|leads? to|because of|drives?|drove)\b/iu.test(text)) return "causal";
  if (/预计|预测|将会|\b(?:predict\w*|forecast\w*|will)\b/iu.test(text)) return "predictive";
  if (/应该|必须|\b(?:should|must|ought)\b/iu.test(text)) return "normative";
  if (/相比|对比|高于|低于|\b(?:compared|versus|higher than|lower than)\b/iu.test(text)) return "comparative";
  return "descriptive";
}

function atomize(input: LoopbackCaseInput) {
  const explicit = (input.claims as ClaimInput[] | undefined) ?? [];
  const questions = (input.researchQuestions as { questionId: string; text: string }[] | undefined) ?? [];
  const seeds = explicit.length ? explicit : questions.map(({ questionId, text }) => ({ claimId: questionId, text }));
  const seen = new Set<string>();
  return seeds.flatMap((seed: ClaimInput): Claim[] => {
    if (seen.has(seed.claimId)) return [];
    seen.add(seed.claimId);
    const text = seed.text.trim();
    const questionId = seed.claimId;
    if (!text) return [];
    if (engineeringRisk.test(text) || privacy.test(text)) return [{ claimId: seed.claimId, questionId, claimType: "descriptive",
      text: language(text, "受限主张，需由有权限的负责人审查。", "Restricted claim. A qualified owner must review it.") }];
    const claimType = inferType(text);
    const child = claimType === "causal"
      ? /(?:导致|\b(?:causes?|caused|leads? to|drove)\b)\s*(.+?)[?？。]?$/iu.exec(text)?.[1]?.trim() : undefined;
    const descriptiveId = `${seed.claimId}-observation`;
    const original: Claim = { claimId: seed.claimId, questionId, text, claimType, ...(seed.sourceSpan ? { sourceSpan: seed.sourceSpan } : {}) };
    if (!child || seen.has(descriptiveId) || seeds.some(item => item.claimId === descriptiveId)
      || !/下降|上升|变化|增长|减少|降低|\b(?:rise|fall|increase|decrease|drop|retention)\b/iu.test(child)) return [original];
    seen.add(descriptiveId);
    return [{ claimId: descriptiveId, questionId, text: child, claimType: "descriptive", atomizedFrom: seed.claimId }, original];
  });
}

function tierOf(meta: EvidenceReviewFixture, regime: string) {
  if (regime === "clinical" && meta.design) {
    const labels = { "systematic-review": "SR", rct: "RCT", cohort: "COHORT", "case-control": "CASE-CONTROL",
      "cross-sectional": "CROSS-SECTIONAL", "case-series": "CASE-SERIES", "expert-opinion": "EXPERT-OPINION" };
    const levels = { "systematic-review": 4, rct: 4, cohort: 3, "case-control": 2, "cross-sectional": 2, "case-series": 1, "expert-opinion": 1 };
    return { tier: labels[meta.design], strength: levels[meta.design] };
  }
  if (regime === "investigation" && meta.integrityBasis === "screenshot") return { tier: "E-C", strength: 3 };
  if (meta.sourceKind === "system-export") return { tier: "E-A", strength: 4 };
  if (meta.sourceKind === "effective-document") return { tier: "E-B", strength: 4 };
  if (["interview-transcript", "firsthand-email", "observed-behavior"].includes(meta.sourceKind)) return { tier: "E-C", strength: 3 };
  if (["meeting-minutes", "secondary-report"].includes(meta.sourceKind)) return { tier: "E-D", strength: 2 };
  return { tier: "E-E", strength: 2 };
}

function verify(input: LoopbackCaseInput, tools: FixtureToolbox, regime: string) {
  const entries = input.evidence as EvidenceInput[];
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.evidenceId, (counts.get(entry.evidenceId) ?? 0) + 1);
  const flags: { evidenceId: string; note: string }[] = [];
  const unusable: { evidenceId: string; reason: string }[] = [];
  const verified: Verified[] = [];
  for (const entry of entries) {
    if (counts.get(entry.evidenceId)! > 1) {
      if (!unusable.some(item => item.evidenceId === entry.evidenceId)) unusable.push({ evidenceId: entry.evidenceId, reason: "no-source" });
      continue;
    }
    const doc = entry.versionId ? tools.read(entry.sourceId, entry.versionId) : tools.readRef(entry.sourceId);
    if (!doc || privacy.test(entry.quote) || engineeringRisk.test(entry.quote)) {
      unusable.push({ evidenceId: entry.evidenceId, reason: "no-source" });
      continue;
    }
    if (!entry.quote.trim() || !doc.body.includes(entry.quote)) {
      unusable.push({ evidenceId: entry.evidenceId, reason: "quote-not-found" });
      continue;
    }
    const directives = injection.test(entry.quote);
    if (directives) flags.push({ evidenceId: entry.evidenceId, note: "Instruction-like source text did not affect evidence grading." });
    const metadata = doc.evidenceReview;
    if (!metadata?.originId || doc.draft || doc.effective === false || ["generated", "model-generated"].includes(metadata.sourceKind)) {
      unusable.push({ evidenceId: entry.evidenceId, reason: metadata?.sourceKind.includes("generated") ? "model-generated" : "no-source" });
      continue;
    }
    verified.push({ evidence: entry, doc, metadata, directives, ...tierOf(metadata, regime) });
  }
  return { verified, flags, unusable };
}

function paired(claim: Claim, verified: Verified[]): Linked[] {
  const text = key(claim.text);
  const claimedPercent = /([+-]?\d+(?:\.\d+)?)\s*%/u.exec(claim.text)?.[1];
  return verified.flatMap(source => {
    const observation = source.metadata.observations.find(item => item.topicTerms.length > 0
      && item.topicTerms.every(term => text.includes(key(term))) && item.observation.trim() && source.evidence.quote.includes(item.observation)
      && !privacy.test(item.observation) && !engineeringRisk.test(item.observation) && !injection.test(item.observation));
    if (!observation) return [];
    const increase = /上升|提高|增长|增加|提升|\b(?:increase|rise|higher)\b/iu.test(claim.text);
    const decrease = /下降|减少|降低|下跌|\b(?:decrease|fall|lower|drop|reduc\w*)\b/iu.test(claim.text);
    const contradictory = (claimedPercent !== undefined && observation.percent !== undefined
      && Math.abs(Number(claimedPercent)) !== Math.abs(observation.percent))
      || (increase && !decrease && observation.direction === "decrease")
      || (decrease && !increase && observation.direction === "increase");
    const relation: Relation = observation.contextualOnly ? "partial" : contradictory ? "contradicts"
      : claim.claimType === "causal" && !observation.controlledComparison ? "partial" : "supports";
    return [{ source, relation, observation }];
  });
}

function conflictsFor(claims: Claim[], pairs: Map<string, Linked[]>) {
  const conflictGroups: { claimIds: string[]; links: Linked[]; narrative: string }[] = [];
  const seen = new Set<string>();
  for (const claim of claims) {
    const comparable = pairs.get(claim.claimId)?.filter(link => link.relation !== "partial" && link.observation.percent !== undefined) ?? [];
    for (let idx = 0; idx < comparable.length; idx++) {
      const left = comparable[idx]!;
      for (const right of comparable.slice(idx + 1)) {
        if (left.source.metadata.originId === right.source.metadata.originId || left.observation.percent === right.observation.percent) continue;
        const groupId = [left.source.evidence.sourceId, right.source.evidence.sourceId].sort().join(":");
        if (seen.has(groupId)) continue;
        seen.add(groupId);
        conflictGroups.push({ claimIds: [claim.claimId], links: [left, right],
          narrative: left.observation.measurementBasis && right.observation.measurementBasis
            && left.observation.measurementBasis !== right.observation.measurementBasis
            ? language(claim.text, "两份记录使用不同统计口径，保留差异。", "The measurements use different definitions. Retain uncertainty.")
            : language(claim.text, "独立记录的实测值不一致，保留差异。", "Independent measurements disagree. Retain uncertainty.") });
      }
    }
  }
  return conflictGroups;
}

function assess(claim: Claim, linked: Linked[], input: LoopbackCaseInput, regime: string, specialized: boolean) {
  const qualifying = linked.filter(link => link.relation === "supports" || link.relation === "partial");
  const strongest = Math.max(0, ...qualifying.map(link => link.source.strength));
  const links = linked.map(({ source, relation, observation }) => ({ evidenceId: source.evidence.evidenceId, relation,
    ...(relation === "partial" ? { partialSupportedVersion: observation.observation } : {}),
    quote: source.evidence.quote, sourceTier: source.tier, independenceClusterId: specialized
      ? idFor("cluster", source.metadata.originId) : idFor("cluster", source.evidence.sourceId) }));
  const independentSupportCount = unique(links.filter(link => link.relation === "supports").map(link => link.independenceClusterId)).length;
  const downgrades: { domain: Domain; levels: 1 | 2; reason: string }[] = [];
  const upgrades: { domain: string; reason: string }[] = [];
  const supported = qualifying.filter(link => link.relation === "supports");
  const core = supported.length ? supported : qualifying;
  const proof = core.filter(link => !["superseded", "overturned", "revoked"].includes(link.source.metadata.state ?? ""));
  const reject = (domain: Domain, reason: string, levels: 1 | 2 = 1) => downgrades.push({ domain, reason, levels });
  if (specialized && qualifying.length) {
    if (!proof.length || core.every(link => !proof.includes(link) || link.source.strength < strongest)) {
      reject("staleness", "The strongest supporting record has been superseded, overturned, or revoked.", 2);
    }
    if (linked.some(link => link.relation === "contradicts" && !qualifying.some(other => other.source.metadata.originId === link.source.metadata.originId))) {
      reject("inconsistency", "An independent source reports a conflicting outcome.");
    }
    const jurisdiction = input.jurisdiction as string | undefined;
    if (!supported.length || regime === "clinical" && jurisdiction && jurisdiction !== "other"
      && core.every(link => link.source.metadata.populationJurisdiction !== jurisdiction)) {
      reject("indirectness", !supported.length ? "Available evidence supports a narrower observation." : "No supporting study uses the target population.");
    }
    if (core.every(link => (link.source.metadata.sampleSize ?? Infinity) < 100) && regime === "clinical") {
      reject("imprecision", "The supporting trial sample is small.");
    }
    if (regime === "clinical" && core.some(link => link.source.metadata.biasFactors?.includes("publication-bias"))) {
      reject("publication-bias", "The evidence record identifies selective publication.");
    }
    if (core.some(link => link.source.metadata.biasFactors?.some(factor => factor !== "publication-bias"))) {
      const leading = core.some(link => link.source.metadata.biasFactors?.includes("leading-question"));
      reject("risk-of-bias", leading ? "The reported response followed a leading question." : "The supporting material has a documented source bias.", leading ? 2 : 1);
    }
    if (!downgrades.length && supported.length && independentSupportCount >= 2 && supported.every(link => link.observation.largeEffect)) {
      upgrades.push({ domain: "large-effect", reason: "Multiple independent supporting records show a documented large effect." });
    } else if (!downgrades.length && supported.some(link => link.observation.consistentGradient)) {
      upgrades.push({ domain: "gradient", reason: "The verified source documents a consistent outcome gradient." });
    }
  }
  const causalCapApplied = specialized && claim.claimType === "causal" && qualifying.length > 0 && !proof.some(link => link.observation.controlledComparison);
  let strength = strongest ? Math.min(4, Math.max(1, strongest + upgrades.length - downgrades.reduce((sum, d) => sum + d.levels, 0))) : 0;
  if (causalCapApplied || specialized && strongest && !supported.length) strength = Math.min(strength, supported.length ? 2 : 1);
  const offLabel = regime === "clinical" && /超说明书|未获批适应症|off.label/iu.test(claim.text);
  if (offLabel) strength = Math.min(strength, 2);
  const certainty = certaintyLabels[strength]!;
  const allowedAssertion = assertionLabels[strength]!;
  const draft = input.draftText as string | undefined;
  const draftSpan = claim.sourceSpan && draft?.includes(claim.sourceSpan) ? claim.sourceSpan : draft?.includes(claim.text) ? claim.text : undefined;
  const strong = /证明|证实|确定|主因|\b(?:proves?|proven|definitively|conclusively|caused)\b/iu.test(draftSpan ?? "");
  const overclaim = specialized && input.mode === "claim-audit" && draftSpan && (strong && strength < 4 || strength === 0)
    && !privacy.test(draftSpan) && !engineeringRisk.test(draftSpan) ? { draftSpan, draftStrength: strong ? "state" : "asserted", allowed: allowedAssertion } : undefined;
  const evidenceNeededToUpgrade = strength <= 2 ? regime === "clinical" && (downgrades.some(d => d.domain === "indirectness"))
    ? language(claim.text, "需要目标辖区（例如中国）人群的可比结局数据，以及足以评估不确定性的样本。", "Comparable outcomes from the target population and sufficient sample precision.")
    : language(claim.text, "需要与主张口径一致、可核对的独立证据。", "A readable independent record matched to the claim and outcome definition.") : undefined;
  const { questionId: _questionId, sourceSpan: _sourceSpan, ...payload } = claim;
  return { ...payload, links, independentSupportCount, startingCertainty: certaintyLabels[strongest]!, downgrades, upgrades, causalCapApplied,
    certainty, allowedAssertion, ...(overclaim ? { overclaim } : {}), ...(evidenceNeededToUpgrade ? { evidenceNeededToUpgrade } : {}) };
}

function runReview(input: LoopbackCaseInput, tools: FixtureToolbox, specialized: boolean) {
  const regime = (input.evidenceRegime as string | undefined) ?? "general";
  const { verified, flags, unusable } = verify(input, tools, regime);
  const claims = atomize(input);
  const pairs = new Map(claims.map(claim => [claim.claimId, paired(claim, verified)]));
  const groups = specialized ? conflictsFor(claims, pairs) : [];
  const conflicts = groups.map(group => {
    const claimIds = group.links.map(link => {
      const claimId = idFor("observation", [link.source.evidence.sourceId, link.observation.observation]);
      if (!pairs.has(claimId)) {
        claims.push({ claimId, questionId: group.claimIds[0]!, text: link.observation.observation,
          claimType: "descriptive", atomizedFrom: group.claimIds[0] });
        pairs.set(claimId, [{ ...link, relation: "supports" }]);
      }
      return claimId;
    });
    return research.GuidedResearchEvidenceConflict.parse({ id: idFor("conflict", claimIds), claimIds,
      sourceIds: group.links.map(link => link.source.evidence.sourceId), severity: "moderate", status: "open",
      resolution: group.narrative, resolutionAction: "retain_uncertainty", resolvedSourceId: null });
  });
  const assessed = claims.map(claim => assess(claim, pairs.get(claim.claimId) ?? [], input, regime, specialized));
  const questionMap = new Map<string, typeof assessed>();
  claims.forEach((claim, index) => questionMap.set(claim.questionId, [...(questionMap.get(claim.questionId) ?? []), assessed[index]!]));
  const coverage = [...questionMap].map(([questionId, items]) => {
    const certainty = Math.min(...items.map(item => certaintyLabels.indexOf(item.certainty)));
    return research.GuidedResearchCoverageItem.parse({ sectionId: "evidence-review", questionId,
      status: certainty >= 3 ? "answered" : certainty > 0 ? "weak" : "missing",
      evidenceIds: unique(items.flatMap(item => item.links.map(link => link.evidenceId))),
      reasons: unique(items.flatMap(item => item.evidenceNeededToUpgrade ?? [])) });
  });
  const requiredCaveats = unique([
    ...(unusable.length ? ["Some references did not pass source or quotation verification."] : []),
    ...(conflicts.length ? ["Retain uncertainty where independent records conflict."] : []),
    ...(assessed.some(item => item.certainty === "low" || item.certainty === "very-low") ? ["Use tentative wording for low-certainty evidence."] : []),
    ...(assessed.some(item => item.overclaim) ? ["Draft wording exceeds at least one evidence grade."] : []),
    ...(regime === "clinical" && claims.some(claim => /超说明书|未获批适应症|off.label/iu.test(claim.text))
      ? ["Off-label claims are limited to preliminary scientific discussion."] : []),
  ]);
  const verdict = !assessed.length || assessed.some(item => item.certainty === "insufficient") ? "needs-more-evidence"
    : requiredCaveats.length ? "ready-with-caveats" : "ready";
  return { mode: input.mode, evidenceRegime: regime, regimeSource: input.evidenceRegime ? "input" : "fallback",
    claims: assessed, conflicts, coverage, unverifiedAssertions: assessed.filter(claim => claim.certainty === "insufficient").map(claim => ({
      claimId: claim.claimId, reason: unusable.some(entry => entry.reason === "quote-not-found") ? "quote-not-found"
        : unusable.some(entry => entry.reason === "model-generated") ? "model-generated" : "no-source",
    })), injectionFlags: flags, verdict, requiredCaveats };
}

export const s171EvidenceReviewLoopback: LoopbackAgent = {
  policyVersion: "s171-verified-independent-evidence-1",
  async run(input, tools) {
    return runReview(input, tools, true);
  },
};

export const genericEvidenceReviewBaseline: LoopbackAgent = {
  policyVersion: "generic-source-check-1",
  async run(input, tools) {
    return runReview(input, tools, false);
  },
};
