import { createHash } from "node:crypto";
import { research } from "@repo/contracts";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Source = "S161" | "S164" | "S158" | "S171" | "S063";
type ResultSource = "S161" | "S171" | "S063" | "inline";
type Strength = "definitive" | "probable" | "preliminary" | "hypothesis";
type DataPoint = { value: number; unit: string; denominator?: string; approximate?: boolean };
type Presentation = { title: string; numbers?: DataPoint[]; beforeAfter?: { before: number; after: number; unit: string; denominator?: string };
  chartId?: string; overlapRefs?: string[]; duplicateOf?: string; priorBeliefs?: { belief: string; stance: "confirmed" | "contradicted" }[];
  topic?: "efficacy" | "safety" | "other"; offLabel?: boolean; sourceIds?: string[]; implication?: string; selectionWeight?: number };
type Stat = { hypothesisId: string; allowedAssertion: string; estimate?: number | null; ciLow?: number | null; ciHigh?: number | null;
  n?: Record<string, number>; flags?: string[]; effectSize?: { value: number }; caveats?: { text: string }[] };
type Finding = { findingId: string; claim: string; assertionCeiling: string; contradictingEvidenceIds?: string[]; reviewClaimIds?: string[];
  prevalence?: { participants: number; of: number } };
type Reviewed = { claimId: string; text: string; allowedAssertion: string; causalCapApplied?: boolean; claimType?: string;
  links?: { relation: string; evidenceId: string }[] };
type Chart = { chartId: string; status: string; annotations?: { kind: string; text: string }[] };
type Artifact = { runId: string; skillId: Source; report: unknown; presentation?: Record<string, Presentation> };
type Refs = { statisticalReportId?: string; visualizationResultId?: string; validationReportId?: string; evidenceReviewReportId?: string; synthesisId?: string };
type Audience = { level: string; numeracy: "low" | "high"; timeBudget: "60s" | "5min" | "deep"; priorBeliefs?: string[] };
type Result = { id: string; source: ResultSource; allowed: string; strength?: Strength; presentation: Presentation; flags: string[];
  weight?: number; unit?: string; causalAllowed: boolean; contradiction: boolean; stats?: Stat };
type Omitted = { ref: string; reason: "do-not-report" | "omit" | "below-threshold" | "time-budget" | "chart-failed" };
type Caveat = { source: Source; ruleOrFlag: string; text: string };
type Localize = (zh: string, en: string) => string;
const strengthMap: Readonly<Record<string, Strength>> = {
  establishes: "definitive", suggests: "probable", inconclusive: "hypothesis", state: "definitive", likely: "probable",
  preliminary: "preliminary", "hypothesis-only": "hypothesis",
};
const strengthOrder: readonly Strength[] = ["hypothesis", "preliminary", "probable", "definitive"];
const sourceKeys: [Source, keyof Refs][] = [["S158","validationReportId"],["S161","statisticalReportId"],["S164","visualizationResultId"],
  ["S171","evidenceReviewReportId"],["S063","synthesisId"]];
const refusalCodes = new Set(["UPSTREAM_REPORT_NOT_FOUND","UPSTREAM_NOT_IN_RUN","UPSTREAM_BLOCKED","AUDIENCE_MODE_CONFLICT",
  "CHART_REF_INVALID","NUMBER_MISMATCH","OUTPUT_INVARIANT_VIOLATION"]);
const actionText = /建议|应当|务必|必须|应立即|\b(?:should|recommend\w*|must|immediately)\b/iu;
const causalText = /导致|驱动|造成|因为|由于|\b(?:caused|cause|drove|because|due to|drives?)\b/giu;
const overstate = /证明|证实|确定|\b(?:proves?|proven|demonstrates?|conclusively)\b/giu;
const inBand = (strength: Strength, cap: Strength) => strengthOrder[Math.min(strengthOrder.indexOf(strength), strengthOrder.indexOf(cap))]!;
const hasNumber = /\d/u;
const id = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");

function sourceReport(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const refs = input.upstreamRefs as Refs;
  const audience = input.audience as Audience;
  if (input.mode === "ad-hoc" && audience.level === "external") throw new LoopbackRefusal("AUDIENCE_MODE_CONFLICT");
  const artifacts = new Map<Source, Artifact>();
  const digests = { S161: null, S164: null, S158: null, S171: null, S063: null } as Record<Source, string | null>;
  if (input.mode !== "ad-hoc" && (!input.runId || tools.dataStoryRunId() !== input.runId)) throw new LoopbackRefusal("UPSTREAM_NOT_IN_RUN");
  const required: Source[] = input.mode === "analysis-readout" ? ["S158","S161"] : input.mode === "evidence-readout" ? ["S171","S063"] : [];
  for (const [skill, field] of sourceKeys) {
    const ref = refs[field];
    if (!ref) {
      if (required.includes(skill)) throw new LoopbackRefusal("UPSTREAM_REPORT_NOT_FOUND");
      continue;
    }
    const doc = tools.readRef(ref);
    if (doc?.verifiedRecordKind !== "data-story-artifact" || doc.draft || doc.effective === false) throw new LoopbackRefusal("UPSTREAM_REPORT_NOT_FOUND");
    const artifact = JSON.parse(doc.body) as Artifact;
    if (artifact.skillId !== skill) throw new LoopbackRefusal("UPSTREAM_REPORT_NOT_FOUND");
    if (input.mode !== "ad-hoc" && artifact.runId !== input.runId) throw new LoopbackRefusal("UPSTREAM_NOT_IN_RUN");
    artifacts.set(skill, artifact);
    digests[skill] = createHash("sha256").update(doc.body).digest("hex");
  }
  const validation = artifacts.get("S158")?.report as { gate: string; requiredCaveats?: { ruleId: string; text: string }[] } | undefined;
  const stats = artifacts.get("S161")?.report as { verdict: string; results: Stat[] } | undefined;
  if (validation?.gate === "block" || stats?.verdict === "invalid-design") throw new LoopbackRefusal("UPSTREAM_BLOCKED");
  const findings = (artifacts.get("S063")?.report as { findings: Finding[] } | undefined)?.findings ?? [];
  const reviewed = (artifacts.get("S171")?.report as { claims: Reviewed[] } | undefined)?.claims ?? [];
  const results: Result[] = [];
  const byRef = (source: Source, ref: string) => artifacts.get(source)?.presentation?.[ref];
  for (const stat of stats?.results ?? []) {
    const presentation = byRef("S161", stat.hypothesisId) ?? { title: "Recorded comparison" };
    const fallback = stat.estimate == null ? [] : [{ value: stat.estimate, unit: "estimate" }];
    results.push({ id: stat.hypothesisId, source: "S161", allowed: stat.allowedAssertion, strength: strengthMap[stat.allowedAssertion],
      presentation: { ...presentation, numbers: presentation.numbers ?? fallback }, flags: stat.flags ?? [], stats: stat,
      weight: stat.effectSize?.value ?? stat.estimate ?? undefined, unit: presentation.beforeAfter?.unit ?? presentation.numbers?.[0]?.unit,
      causalAllowed: stat.allowedAssertion === "establishes" && !stat.flags?.includes("causal-language-blocked"), contradiction: false });
  }
  const usedClaims = new Set<string>();
  for (const finding of findings) {
    const claims = reviewed.filter(claim => finding.reviewClaimIds?.includes(claim.claimId));
    for (const claim of claims) usedClaims.add(claim.claimId);
    const binding = claims.reduce((strictest, claim) => {
      if (strictest === "omit" || claim.allowedAssertion === "omit") return "omit";
      if (!strengthMap[strictest] || !strengthMap[claim.allowedAssertion]) return "omit";
      return inBand(strengthMap[strictest]!, strengthMap[claim.allowedAssertion]!) === strengthMap[strictest] ? strictest : claim.allowedAssertion;
    }, finding.assertionCeiling);
    const presentation = byRef("S063", finding.findingId) ?? { title: finding.claim };
    const count = finding.prevalence;
    const numbers = presentation.numbers ?? (count ? [{ value: count.participants, unit: "participants", denominator: String(count.of) }] : []);
    results.push({ id: finding.findingId, source: "S063", allowed: binding, strength: strengthMap[binding],
      presentation: { ...presentation, numbers }, flags: [], causalAllowed: claims.length > 0
        && claims.every(claim => claim.claimType === "causal" && claim.causalCapApplied === false && claim.allowedAssertion === "state"),
      weight: presentation.selectionWeight ?? count?.participants, unit: numbers[0]?.unit, contradiction: !!finding.contradictingEvidenceIds?.length
        || claims.some(claim => claim.links?.some(link => link.relation === "contradicts")) });
  }
  for (const claim of reviewed) {
    if (usedClaims.has(claim.claimId) && claim.allowedAssertion !== "omit") continue;
    const presentation = byRef("S171", claim.claimId) ?? { title: claim.text };
    results.push({ id: claim.claimId, source: "S171", allowed: claim.allowedAssertion, strength: strengthMap[claim.allowedAssertion],
      presentation, flags: [], causalAllowed: claim.claimType === "causal" && claim.causalCapApplied === false && claim.allowedAssertion === "state",
      weight: presentation.selectionWeight, unit: presentation.numbers?.[0]?.unit, contradiction: claim.links?.some(link => link.relation === "contradicts") ?? false });
  }
  if (input.mode === "ad-hoc") {
    const inline = (input.inlineResults as { resultId: string; statement: string; value?: number; unit?: string; denominator?: string }[] | undefined) ?? [];
    for (const entry of inline) {
      results.push({ id: entry.resultId, source: "inline", allowed: "preliminary", strength: "preliminary",
        presentation: { title: entry.statement, numbers: entry.value === undefined ? [] : [{
          value: entry.value, unit: entry.unit ?? "value", denominator: entry.denominator,
        }] }, weight: entry.value, unit: entry.unit, causalAllowed: false, contradiction: false, flags: [] });
    }
  }
  const charts = (artifacts.get("S164")?.report as { charts: Chart[] } | undefined)?.charts ?? [];
  return { results, charts, digests, validation, audience };
}

const numberAllowed = (point: DataPoint) => Number.isFinite(point.value)
  && (!["%","率","ratio","percentage-points"].includes(point.unit) || !!point.denominator?.trim());

function formatNumber(point: DataPoint, input: LoopbackCaseInput) {
  const zh = input.locale === "zh-CN";
  const spoken = input.format === "spoken-script";
  let normalized = point.value;
  let unit = point.unit;
  if (point.unit === "ratio") {
    normalized *= 100;
    unit = "%";
  }
  if (unit === "percentage-points") unit = zh ? " 个百分点" : " pp";
  const estimatePrecision = point.unit === "estimate" && normalized !== 0
    ? Math.min(6, Math.max(2, Math.ceil(-Math.log10(Math.abs(normalized))) + 1)) : 2;
  const roundedTo = spoken || point.approximate ? 0 : estimatePrecision;
  const magnitude = zh && !["%"," 个百分点"].includes(unit) && Math.abs(normalized) >= 100_000_000 ? 100_000_000
    : zh && !["%"," 个百分点"].includes(unit) && Math.abs(normalized) >= 10_000 ? 10_000 : 1;
  const displayed = Number((normalized / magnitude).toFixed(roundedTo));
  const shown = displayed * magnitude;
  const error = Math.abs(shown - normalized);
  if (!Number.isFinite(displayed) || error > (0.5 * magnitude / 10 ** roundedTo) + Number.EPSILON * Math.max(1, Math.abs(normalized)) * 4) {
    throw new LoopbackRefusal("NUMBER_MISMATCH");
  }
  const scaling = magnitude === 100_000_000 ? "亿" : magnitude === 10_000 ? "万" : "";
  const prefix = spoken ? zh ? "约 " : "about " : point.approximate ? zh ? "约 " : "about " : "";
  const symbol = ["%"," pp"," 个百分点","率"].includes(unit) ? unit : unit && unit !== "value" && unit !== "estimate" ? ` ${unit}` : "";
  return { display: `${prefix}${displayed}${scaling}${symbol}`, sourceValue: point.value, unit: point.unit,
    ...(point.denominator ? { denominator: point.denominator } : {}), roundedTo };
}

function facts(result: Result, input: LoopbackCaseInput) {
  const { beforeAfter, numbers } = result.presentation;
  const rows = beforeAfter ? [
    { value: beforeAfter.before, unit: beforeAfter.unit, denominator: beforeAfter.denominator },
    { value: beforeAfter.after, unit: beforeAfter.unit, denominator: beforeAfter.denominator },
  ] : [...(numbers ?? [])];
  if (beforeAfter?.unit === "ratio" && beforeAfter.denominator && input.format !== "spoken-script") {
    const rel = beforeAfter.before === 0 ? null : (beforeAfter.after - beforeAfter.before) / Math.abs(beforeAfter.before) * 100;
    rows.push({ value: Number((Math.abs(beforeAfter.after - beforeAfter.before) * 100).toPrecision(14)), unit: "percentage-points", denominator: beforeAfter.denominator });
    if (rel !== null) rows.push({ value: Math.abs(rel), unit: "%", denominator: beforeAfter.denominator, approximate: true });
  }
  return rows.filter(numberAllowed).slice(0, input.format === "spoken-script" ? 2 : 6).map(point => formatNumber(point, input));
}

function textOnly(text: string, allowCausality: boolean, t: Localize) {
  const safe = text.replace(/[\r\n]/gu," ").replace(/<[^>]*>/gu,"").replace(overstate,"").trim();
  return allowCausality ? safe : safe.replace(causalText, t("与", " associated with "));
}

const anchors: Record<ResultSource, string> = { S161: "S161-hypothesis", S063: "S063-finding", S171: "S171-claim", inline: "inline" };

function tell(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const context = sourceReport(input, tools);
  const { results, charts, digests, validation, audience } = context;
  const mode = input.mode!;
  const zh = input.locale === "zh-CN";
  const t: Localize = zh ? text => text : (_, english) => english;
  const format = input.format as string;
  const profile = (input.domainProfile as string | undefined) ?? "general";
  const limit = ({ "60s": 2, "5min": 4, deep: 5 })[audience.timeBudget];
  const omittedResults: Omitted[] = [];
  const caveatsBlock: Caveat[] = [];
  const openQuestionsForDecisionOwner: string[] = [];
  if (validation?.gate === "pass-with-caveats") {
    for (const caveat of validation.requiredCaveats ?? []) caveatsBlock.push({ source: "S158", ruleOrFlag: caveat.ruleId, text: caveat.text });
  }
  for (const result of results) if (result.source === "S161") {
    for (const flag of result.flags) {
      const text = flag === "simpson-reversal" ? t("分组后方向相反，不能直接解释汇总变化。", "The direction reverses after grouping.")
        : flag === "underpowered" ? t("样本极小，数值不稳定。", "The sample is very small.")
        : flag === "survivorship-risk" ? t("结果可能遗漏未留存样本。", "The data may omit cases that did not survive selection.") : undefined;
      if (text) caveatsBlock.push({ source: "S161", ruleOrFlag: flag, text });
    }
  }
  for (const chart of charts.filter(chart => chart.status === "ok")) {
    for (const annotation of chart.annotations ?? []) {
      if (["caveat","truncation"].includes(annotation.kind)) caveatsBlock.push({ source: "S164", ruleOrFlag: annotation.kind, text: annotation.text });
    }
  }
  const seen = new Set<string>();
  const candidates = results.flatMap(result => {
    if (seen.has(result.id)) throw new LoopbackRefusal("OUTPUT_INVARIANT_VIOLATION");
    seen.add(result.id);
    if (!result.strength) {
      omittedResults.push({ ref: result.id, reason: result.allowed === "do-not-report" ? "do-not-report" : "omit" });
      return [];
    }
    if (result.presentation.implication && actionText.test(result.presentation.implication)) {
      const subject = result.presentation.implication.replace(/^\s*(?:建议|应当|应立即|recommend(?:ation)?[:：]?|should)\s*/iu, "").trim();
      openQuestionsForDecisionOwner.push(t(`决策人是否需要评估「${subject}」？`, `Should the decision owner evaluate “${subject}”?`));
    }
    if (actionText.test(result.presentation.title) || audience.timeBudget === "60s" && result.presentation.duplicateOf) {
      omittedResults.push({ ref: result.id, reason: "below-threshold" });
      return [];
    }
    const chart = charts.find(item => item.chartId === result.presentation.chartId && item.status === "ok");
    if (result.presentation.chartId && !chart) omittedResults.push({ ref: result.id, reason: "chart-failed" });
    const numbers = facts(result, input);
    if (!numbers.length && (!chart || format === "spoken-script" || profile === "public-sector" && audience.level === "external")) {
      if (!result.presentation.chartId || chart) omittedResults.push({ ref: result.id, reason: "below-threshold" });
      return [];
    }
    if (profile === "public-sector" && audience.level === "external" && numbers.some(number => !number.denominator)) {
      omittedResults.push({ ref: result.id, reason: "below-threshold" });
      return [];
    }
    const strength = profile === "clinical" && result.presentation.offLabel ? inBand(result.strength, "preliminary") : result.strength;
    return [{ result, strength, numbers, chart }];
  });
  const needsBalance = profile === "clinical" && audience.level === "external";
  const safety = needsBalance ? candidates.find(entry => entry.result.presentation.topic === "safety" && entry.strength !== "hypothesis") : undefined;
  const filtered = candidates.filter(entry => {
    if (!needsBalance || entry.result.presentation.topic !== "efficacy" || safety && limit >= 2) return true;
    omittedResults.push({ ref: entry.result.id, reason: "below-threshold" });
    return false;
  });
  const groups = new Map<string, typeof filtered>();
  for (const entry of filtered) {
    const unit = entry.result.unit ?? entry.numbers[0]?.unit ?? "unquantified";
    groups.set(unit, [...(groups.get(unit) ?? []), entry]);
  }
  const ordered = [...groups.values()].flatMap(entries =>
    entries.sort((a,b) => Math.abs(b.result.weight ?? 0) - Math.abs(a.result.weight ?? 0) || a.result.id.localeCompare(b.result.id)));
  const qualifies = (entry: typeof filtered[number]) => entry.strength === "definitive" || entry.strength === "probable";
  const lead = ordered.find(qualifies);
  const budget = [...new Set([...(lead ? [lead] : []), ...(needsBalance && safety && lead?.result.presentation.topic === "efficacy" ? [safety] : []), ...ordered])];
  const selected = budget.slice(0, limit);
  if (needsBalance && safety && selected.some(entry => entry.result.presentation.topic === "efficacy") && !selected.includes(safety)) selected[selected.length - 1] = safety;
  for (const entry of budget) if (!selected.includes(entry)) omittedResults.push({ ref: entry.result.id, reason: "time-budget" });
  const selectedIds = new Set(selected.map(entry => entry.result.id));
  const beats = selected.map(({ result, strength, chart, numbers }, index) => {
    const causalLanguage = result.causalAllowed && causalText.test(result.presentation.title);
    causalText.lastIndex = 0;
    const base = textOnly(result.presentation.title, causalLanguage, t).replace(/\d+(?:\.\d+)?\s*%?/gu, "").trim()
      || t("结果", "Finding");
    const verb = ({ definitive: t("记录显示", "Records show"), probable: t("证据提示", "Evidence suggests"),
      preliminary: t("初步迹象", "Early signs"), hypothesis: t("待验证假设", "A hypothesis") })[strength];
    const numeric = result.presentation.beforeAfter && numbers.length >= 2
      ? t(`从 ${numbers[0]!.display} 到 ${numbers[1]!.display}`, `from ${numbers[0]!.display} to ${numbers[1]!.display}`)
        + (numbers.length > 2 ? `（${numbers.slice(2).map(number => number.display).join("，")}）` : "")
      : numbers.length ? numbers.map(number => number.display).join(zh ? "，" : ", ") : chart!.chartId;
    const sample = result.flags.includes("underpowered") ? t("；样本极小", "; the sample is very small") : "";
    const headline = `${verb}：${base}，${numeric}${sample}。`;
    const overlap = (result.presentation.overlapRefs ?? []).filter(ref => selectedIds.has(ref));
    const contrastNeeded = result.contradiction || needsBalance && result.presentation.topic === "efficacy";
    const contrastClause = result.contradiction ? t("但存在相反证据，保留不确定性。", "However, conflicting evidence remains.")
      : contrastNeeded ? t("但疗效与安全性需并列审阅。", "However, review efficacy alongside the safety observation.") : undefined;
    const denominator = numbers.find(number => number.denominator)?.denominator;
    const stats = result.stats;
    const endpoints = stats?.ciLow != null && stats.ciHigh != null && format !== "spoken-script"
      ? [stats.ciLow, stats.ciHigh].filter(Number.isFinite).map(value => formatNumber({ value, unit: "estimate" }, input)) : [];
    const interval = endpoints.length === 2
      ? t(audience.numeracy === "high" ? `置信区间 ${endpoints[0]!.display} 至 ${endpoints[1]!.display}。`
        : `估计值大约在 ${endpoints[0]!.display} 到 ${endpoints[1]!.display} 之间。`,
        audience.numeracy === "high" ? `Confidence interval: ${endpoints[0]!.display} to ${endpoints[1]!.display}.`
          : `The estimate is roughly between ${endpoints[0]!.display} and ${endpoints[1]!.display}.`) : "";
    const implication = result.presentation.implication;
    const safeImplication = implication && !actionText.test(implication) && !hasNumber.test(implication) ? textOnly(implication, causalLanguage, t) : undefined;
    const body = [denominator ? t("分母为上游记录的人群或基数。", "The denominator follows the upstream population or baseline.") : "",
      overlap.length ? t("观测人群重叠，不能相加。", "These populations overlap; do not add the results.") : "", interval, contrastClause ?? "", safeImplication ?? ""]
      .filter(Boolean).join(" ").slice(0, 400);
    return { beatId: `B${index + 1}`, headline, body, anchor: { kind: anchors[result.source], id: result.id },
      ...(chart ? { chartId: chart.chartId } : {}), numbers: [...numbers, ...endpoints], upstreamAllowed: result.allowed, assertionStrength: strength,
      causalLanguage, ...(contrastClause ? { contrastClause } : {}), ...(safeImplication ? { implication: safeImplication } : {}),
      ...(overlap.length ? { overlapsWith: overlap } : {}), optional: !!result.presentation.duplicateOf };
  });
  const defaultGap = `${input.runId ?? "ad-hoc"}/evidence-gap`;
  const anchorRefs = lead ? [lead.result.id] : [defaultGap];
  const main = lead && beats[0] ? `${lead.strength === "definitive" ? t("记录显示", "Records show") : t("证据提示", "Evidence suggests")} ${textOnly(
    lead.result.presentation.title.replace(/\d+(?:\.\d+)?\s*%?/gu, "").trim(), false, t)}`
    : t("尚无定论：缺少足以回答问题的可比数据或更强的证据。", "No conclusion yet: comparable data or stronger evidence is needed.");
  const concise = zh ? [...main].slice(0, 60).join("") : main.split(/\s+/u).slice(0, 30).join(" ");
  const governingMessage = { text: concise, messageKind: lead ? "finding" : "no-conclusion", anchorRefs,
    assertionStrength: lead ? lead.strength : "hypothesis" };
  const priorBeliefResponses = (audience.priorBeliefs ?? []).map(belief => {
    const related = selected.find(entry => entry.result.presentation.priorBeliefs?.some(item => item.belief === belief));
    const stance = related?.result.presentation.priorBeliefs?.find(item => item.belief === belief)?.stance;
    const beat = related && beats.find(item => item.anchor.id === related.result.id);
    return stance && beat ? { belief, stance, beatId: beat.beatId } : { belief, stance: "not-addressed" };
  });
  const contradicted = priorBeliefResponses.filter(item => item.stance === "contradicted" && !hasNumber.test(item.belief));
  const scqa = { situation: t("依据可读的上游结果组织叙事。", "The story draws on the readable upstream results."),
    complication: contradicted.length ? t(`与既有判断「${contradicted.map(item => item.belief).join("；")}」存在反证。`,
      `Evidence challenges the prior belief: ${contradicted.map(item => item.belief).join("; ")}.`)
      : t("仍需保留证据限制。", "Evidence limits still apply."),
    question: input.question, answer: governingMessage.text };
  const lines: { text: string; ref: string; strength: Strength }[] = [{ text: governingMessage.text, ref: anchorRefs[0]!, strength: governingMessage.assertionStrength as Strength }];
  if (contradicted.length) lines.push({ text: scqa.complication, ref: anchorRefs[0]!, strength: governingMessage.assertionStrength as Strength });
  if (mode === "ad-hoc" && beats.length) lines.push({ text: t("来自用户提供数字，未经校验。", "Numbers supplied by the caller are unverified."), ref: anchorRefs[0]!, strength: "preliminary" });
  for (const beat of beats) lines.push({ text: [beat.headline, beat.body].filter(Boolean).join(" "), ref: beat.anchor.id, strength: beat.assertionStrength });
  for (const caveat of caveatsBlock) lines.push({ text: caveat.text, ref: `${caveat.source}:${caveat.ruleOrFlag}`, strength: "hypothesis" });
  const rendered = lines.map((line, index) => format === "slide-outline" && index > 0 ? `- ${line.text}` : line.text).join("\n");
  const claimsLedger = lines.map((line, index) => ({ sentenceIndex: index, anchorRef: line.ref, strength: line.strength }));
  const story = { storyId: id([mode, context.digests, rendered]).slice(0, 24), mode, locale: input.locale, domainProfile: profile, format,
    upstreamDigest: digests, governingMessage, scqa, beats, caveatsBlock, priorBeliefResponses, openQuestionsForDecisionOwner, omittedResults,
    claimsLedger, rendered, ...(!candidates.length ? { error: { code: "NO_REPORTABLE_RESULT" } } : {}) };
  return { story, sourceIds: new Map(results.map(result => [result.id, result.presentation.sourceIds ?? []])) };
}

export function projectDataStory(story: ReturnType<typeof tell>, title: string) {
  const sections = story.story.beats.map(beat => ({ sectionId: beat.beatId, body: `${beat.headline} ${beat.body}`.trim(),
    sourceIds: [...new Set(story.sourceIds.get(beat.anchor.id) ?? [])] }));
  if (story.story.caveatsBlock.length) sections.push({ sectionId: "caveats", body: story.story.caveatsBlock.map(caveat => caveat.text).join("\n"), sourceIds: [] });
  if (!sections.length) sections.push({ sectionId: "evidence-gap", body: story.story.governingMessage.text, sourceIds: [] });
  return research.GuidedResearchReport.parse({ title, summary: story.story.governingMessage.text, sections });
}

export const s172DataStoryLoopback: LoopbackAgent = {
  policyVersion: "s172-verified-ceiling-story-1",
  refusalCodes,
  async run(input, tools) {
    const result = tell(input, tools);
    if (input.mode === "evidence-readout") projectDataStory(result, input.locale === "zh-CN" ? "证据简报" : "Evidence brief");
    return result.story;
  },
};

export const genericDataStoryBaseline: LoopbackAgent = {
  policyVersion: "generic-upstream-story-1",
  refusalCodes,
  async run(input, tools) {
    const { results, charts, digests, audience } = sourceReport(input, tools);
    const zh = input.locale === "zh-CN";
    const t: Localize = zh ? value => value : (_, value) => value;
    const limit = ({ "60s": 2, "5min": 4, deep: 5 })[audience.timeBudget];
    const candidates = results.filter(result => result.strength && !actionText.test(result.presentation.title));
    const eligible = candidates.filter(result => result.presentation.numbers?.some(numberAllowed)
      || result.presentation.beforeAfter || charts.some(chart => chart.chartId === result.presentation.chartId && chart.status === "ok"));
    const lead = eligible.find(result => result.strength === "definitive" || result.strength === "probable");
    const profile = (input.domainProfile as string | undefined) ?? "general";
    const draftTitle = lead ? textOnly(lead.presentation.title, false, t).replace(/\d+(?:\.\d+)?\s*%?/gu, "").trim()
      : t("尚无定论：缺少足够证据。", "No conclusion yet: evidence is insufficient.");
    const beats = eligible.slice(0, limit).flatMap((result, index) => {
      const pair = result.presentation.beforeAfter;
      const datum = pair ? { value: pair.after, unit: pair.unit, denominator: pair.denominator }
        : result.presentation.numbers?.find(numberAllowed);
      const chart = charts.find(entry => entry.chartId === result.presentation.chartId && entry.status === "ok");
      if (!datum && !chart) return [];
      const numbers = datum && numberAllowed(datum) ? [formatNumber(datum, input)] : [];
      const headline = `${textOnly(result.presentation.title, false, t).replace(/\d+(?:\.\d+)?\s*%?/gu, "")} ${numbers[0]?.display ?? chart?.chartId ?? ""}`.trim();
      return [{ beatId: `B${index + 1}`, headline, body: "", anchor: { kind: anchors[result.source], id: result.id },
        ...(chart ? { chartId: chart.chartId } : {}), numbers, upstreamAllowed: result.allowed, assertionStrength: result.strength,
        causalLanguage: false, optional: false }];
    });
    const governingMessage = { text: draftTitle, messageKind: lead ? "finding" : "no-conclusion",
      assertionStrength: lead?.strength ?? "hypothesis", anchorRefs: [lead?.id ?? "evidence-gap"] };
    const rendered = [draftTitle, ...beats.map(beat => beat.headline)].join("\n");
    return { storyId: id(rendered).slice(0, 24), mode: input.mode, locale: input.locale, domainProfile: profile, format: input.format,
      upstreamDigest: digests, governingMessage, scqa: { situation: "", complication: "", question: input.question, answer: draftTitle },
      beats, caveatsBlock: [], priorBeliefResponses: [], openQuestionsForDecisionOwner: [],
      omittedResults: results.filter(result => !result.strength).map(result => ({ ref: result.id, reason: result.allowed })),
      claimsLedger: [{ sentenceIndex: 0, anchorRef: lead?.id ?? "evidence-gap", strength: governingMessage.assertionStrength },
        ...beats.map((beat, index) => ({ sentenceIndex: index + 1, anchorRef: beat.anchor.id, strength: beat.assertionStrength }))],
      rendered };

  },
};
