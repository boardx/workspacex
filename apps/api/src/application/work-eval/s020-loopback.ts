import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { refId, sensitivity, type Assertion, type BriefingInput, type Claim, type Conflict, type Item, type S020Locale, type Side } from "./s020-briefing-types";
import { assertionFor, audienceSafeText, bodyLength, failure, flaggedInstruction, lexicon, matchRelevance,
  ranks, readTrustedItems, sentenceText, splitSentences, unsafeHeading, weaker } from "./s020-briefing-policy";

type DisplayItem = Extract<Item, { kind: "audited-claim" | "metric" | "status-item" }>;
type Point = { text: string; refId: string; refKind: DisplayItem["kind"]; assertion: Assertion; comparisonShown: boolean; usedPartialVersion: boolean };
type Candidate = { item: DisplayItem; point: Point; ordinal: number; relevance: number; clusters: string[] };
type Omission = { refId: string; reason: "internal-only" | "insider" | "below-regulator-threshold" };
type RenderedConflict = { conflict: Conflict; sides: Omit<Side, "conflictId">[]; displayText: string };
type Segment = { section: string; text: string; refIds: string[] };

const isColor = (status: string) => ["red", "yellow", "green"].includes(status);
const financial = /(?:收入|支出|财务|毛利|预算|治理|现金流|利润|费用|返利|成本)|\b(?:revenue|cost|margin|governance|cash flow|budget|profit)\b/iu;
const order = { low: 0, medium: 1, high: 2 };

function formatPoint(item: DisplayItem, assertion: Assertion, locale: S020Locale, board: boolean): Point | null {
  const words = lexicon[locale];
  const zh = locale === "zh-CN";
  let raw: string;
  if (item.kind === "metric") {
    const comparison = item.comparison;
    if (!comparison || ![item.value, comparison.value, comparison.delta].every(value => value.trim())) return null;
    const estimate = item.basis === "estimate" || item.basis === "forecast" ? words.estimate : "";
    raw = zh ? `${estimate}${item.label}（${item.period}）为 ${item.value} ${item.unit}，${words.against[comparison.against]} ${comparison.value} ${item.unit}，差异 ${comparison.delta}`
      : `${estimate}${item.label} (${item.period}) is ${item.value} ${item.unit}; ${words.against[comparison.against]} ${comparison.value} ${item.unit}; change ${comparison.delta}`;
  } else if (item.kind === "status-item") {
    if (isColor(item.effectiveStatus) && !item.ruleId?.trim()) return null;
    const label = words.statuses[item.effectiveStatus];
    const detail = item.effectiveStatus === "needs-human-judgment" || item.effectiveStatus === "unknown"
      ? item.text.replace(/(?:红色|黄色|绿色|\b(?:red|yellow|green)\b)/giu, "") : item.text;
    raw = `${label}：${detail}${item.ruleId ? zh ? `（规则 ${item.ruleId}）` : ` (rule ${item.ruleId})` : ""}`;
  } else {
    if (flaggedInstruction(item.text)) return null;
    raw = item.partialSupportedVersion ?? item.text;
  }
  const text = sentenceText(raw, assertion, locale, board);
  if (!text || text.length > 240) return null;
  return { text, refId: refId(item), refKind: item.kind, assertion, comparisonShown: item.kind === "metric",
    usedPartialVersion: item.kind === "audited-claim" && !!item.partialSupportedVersion };
}

function conflictView(conflict: Conflict, sideRows: Side[], visibleClaims: Map<string, Claim>, locale: S020Locale, board: boolean, draft: boolean): RenderedConflict | null {
  const words = lexicon[locale];
  const sides = conflict.claimIds.flatMap(claimId => {
    const matching = sideRows.filter(side => side.conflictId === conflict.id && side.claimId === claimId && conflict.sourceIds.includes(side.sourceId));
    return matching.map(({ conflictId: _id, ...side }) => side);
  });
  if (conflict.claimIds.some(id => !visibleClaims.has(id) || !sides.some(side => side.claimId === id))
    || conflict.sourceIds.some(id => !sides.some(side => side.sourceId === id))
    || conflict.resolution && flaggedInstruction(conflict.resolution)) return null;
  const chunks = sides.map(side => {
    const claim = visibleClaims.get(side.claimId)!;
    const formatted = sentenceText(claim.partialSupportedVersion ?? claim.text, draft ? "preliminary" : "likely", locale, board);
    return formatted && `${formatted}（${side.sourceVersion ?? words.versionUnknown}，${side.asOf ?? words.timeUnknown}）`;
  });
  if (chunks.some(chunk => !chunk)) return null;
  const displayText = chunks.join(locale === "zh-CN" ? "；" : "; ");
  return displayText.length <= 240 ? { conflict, sides, displayText } : null;
}

function render(input: BriefingInput, tools: FixtureToolbox, specialized: boolean) {
  const draft = input.mode === "direct-chat";
  const { locale, tier, jurisdiction } = input.audience;
  const zh = locale === "zh-CN";
  const words = lexicon[locale];
  const budget = input.lengthBudget;
  if (budget.bodyUnit !== (zh ? "cjk-chars" : "words") || !Number.isInteger(budget.bodyMax) || budget.bodyMax < 1
    || !Number.isInteger(budget.blufMaxChars) || budget.blufMaxChars < 1 || budget.blufMaxChars > 320
    || new Set(input.items.map(refId)).size !== input.items.length) {
    return failure("INPUT_INVALID", "长度单位、预算或材料标识不符合契约。");
  }
  const verified = readTrustedItems(input, tools);
  if (!verified.ok) return verified.error;
  const items = verified.items;
  const omitted: Omission[] = [];
  const deniedIds = new Set<string>();
  const blockedText = new Set<string>();
  for (const item of items) {
    const ref = refId(item);
    const visibility = sensitivity(item);
    if (tier === "external_partner" && visibility !== "normal") {
      omitted.push({ refId: ref, reason: visibility });
      deniedIds.add(ref);
      if (item.kind === "audited-claim") {
        [item.text, item.partialSupportedVersion].filter((value): value is string => !!value).forEach(value => blockedText.add(value));
      }
      if (item.kind === "metric") {
        [item.label, item.value].filter(value => value.length >= 4).forEach(value => blockedText.add(value));
      }
    }
  }
  const disclose = (text: string) => ![...blockedText].some(secret => text.includes(secret)) && !flaggedInstruction(text);
  const safeDecision = input.decisionContext?.trim() && disclose(input.decisionContext) ? input.decisionContext.trim() : "";
  const question = disclose(input.question) ? input.question : "";
  const situational = !safeDecision;
  const readerQuestion = (safeDecision
    ? zh ? `现有材料对“${safeDecision}”意味着什么？` : `What do these findings mean for: ${safeDecision}?`
    : question || (zh ? "目前情况如何？" : "What is the current situation?")).slice(0, 200);
  const notDecided = safeDecision
    ? (tier === "board" && jurisdiction === "CN" ? `提请董事会审议的事项：${safeDecision}。`
      : zh ? `仍待决定：${safeDecision}。` : `For the reader's decision: ${safeDecision}.`).slice(0, 200)
    : zh ? "目前未给出待决定事项。" : "No decision has been specified.";
  const caveats = [...new Set(input.requiredCaveats ?? [])];
  if (caveats.some(text => !disclose(text) || draft && unsafeHeading(text))) {
    return failure("INVARIANT_VIOLATION", "I5：必要限定语包含当前不可分发的内容。");
  }
  const unknowns = items.flatMap(item => item.kind === "unknown" ? [{ itemId: item.itemId, why: item.why, displayText: words.unknown[item.why] }] : []);

  const risks = items.filter(item => item.kind === "risk").sort((a, b) =>
    order[b.severity] - order[a.severity] || order[b.likelihood] - order[a.likelihood]);
  const riskViews = risks.flatMap(risk => {
    if (risk.claimId && deniedIds.has(risk.claimId) || !disclose(risk.description) || !disclose(risk.whatWouldChangeIt)) return [];
    const riskText = sentenceText(risk.description, draft ? "preliminary" : "likely", locale, tier === "board");
    const condition = risk.whatWouldChangeIt ? sentenceText(risk.whatWouldChangeIt, draft ? "preliminary" : "likely", locale, tier === "board") : null;
    const text = riskText && (condition ? `${riskText}${zh ? "；若不同结局获证：" : "; reassess if: "}${condition}` : riskText);
    return text && text.length <= 240 ? [{ riskId: risk.riskId, text, risk }] : [];
  });
  const mandatoryRisks = risks.filter(risk => risk.severity === "high" && risk.likelihood !== "low" && !(risk.claimId && deniedIds.has(risk.claimId)));
  const requiredRisk = riskViews.find(row => mandatoryRisks.includes(row.risk));
  if (mandatoryRisks.length && !requiredRisk) return failure("INVARIANT_VIOLATION", "I4：无法安全保留必要风险。");
  const draftNotice = draft ? words.draftNotice : "";
  const fixedSegments: Segment[] = [
    ...(draft ? [{ section: "draftNotice", text: draftNotice, refIds: ["input:mode"] }] : []),
    ...(requiredRisk ? [{ section: "risks", text: requiredRisk.text, refIds: [requiredRisk.riskId] }] : []),
    ...caveats.map(text => ({ section: "caveats", text, refIds: verified.caveatRefs.length ? verified.caveatRefs : ["input:requiredCaveats"] })),
    ...unknowns.map(row => ({ section: "unknowns", text: row.displayText, refIds: [row.itemId] })),
    { section: "notDecided", text: notDecided, refIds: [] },
  ];
  const count = (segments: Segment[]) => bodyLength(segments.map(segment => segment.text).join("\n"), budget.bodyUnit);
  if (count(fixedSegments) > budget.bodyMax) return failure("BUDGET_UNSATISFIABLE", "保底风险、限定语和未知项超过篇幅。");

  const allowedClaims = new Map(items.flatMap(item => item.kind === "audited-claim" && !deniedIds.has(item.claimId)
    && disclose(item.text) && ranks[assertionFor(item, draft)] >= ranks.preliminary
    ? [[item.claimId, item] as const] : []));
  const unavailableConflicts = new Set<string>();
  const conflictViews = (input.conflicts ?? []).flatMap(conflict => {
    const view = conflictView(conflict, input.conflictSides ?? [], allowedClaims, locale, tier === "board", draft);
    if (!view || !disclose(view.displayText) || conflict.resolution && !disclose(conflict.resolution)) {
      for (const claimId of conflict.claimIds) unavailableConflicts.add(claimId);
      return [];
    }
    return [view];
  });
  const affected = new Set(conflictViews.flatMap(view => view.conflict.claimIds));
  const riskBound = new Set(mandatoryRisks.flatMap(risk => risk.claimId ? [risk.claimId] : []));
  const candidates = items.flatMap((item, ordinal): Candidate[] => {
    if (item.kind === "risk" || item.kind === "unknown" || deniedIds.has(refId(item)) || unavailableConflicts.has(refId(item))) return [];
    let cap = assertionFor(item, draft);
    if (item.kind === "audited-claim" && (affected.has(item.claimId) || riskBound.has(item.claimId))) cap = weaker(cap, "likely");
    if (ranks[cap] < ranks.preliminary) return [];
    if (tier === "regulator" && cap === "preliminary") {
      omitted.push({ refId: refId(item), reason: "below-regulator-threshold" });
      return [];
    }
    const point = formatPoint(item, cap as Assertion, locale, tier === "board");
    if (!point || !disclose(point.text) || !audienceSafeText(point.text, locale, situational)) return [];
    const clusters = item.kind === "audited-claim" ? [...new Set(item.supportClusterIds)] : [];
    return [{ item, point, ordinal, clusters,
      relevance: matchRelevance(point.text, safeDecision) * 2 + matchRelevance(point.text, question)
        + matchRelevance(point.text, input.priorExpectation ?? "") }];
  });
  const ordered = [...candidates].sort((a, b) => specialized
    ? b.relevance - a.relevance || ranks[b.point.assertion] - ranks[a.point.assertion] || a.ordinal - b.ordinal
    : b.clusters.length - a.clusters.length || ranks[b.point.assertion] - ranks[a.point.assertion] || a.ordinal - b.ordinal);
  const leadOptions = draft ? ordered : ordered.filter(row => row.point.assertion !== "preliminary"
    && (!input.requireIndependentSupport || row.item.kind === "audited-claim" && row.clusters.length >= 2));
  if (leadOptions.length === 0) return draft ? failure("INSUFFICIENT_POINTS", "没有可用于初步草稿的材料。")
    : failure("BLUF_UNSUPPORTED", "没有达到正式结论证据上限的材料。");
  const minimum = draft ? 1 : 3;
  if (ordered.length < minimum) return failure("INSUFFICIENT_POINTS", "具备可用依据与比较口径的要点不足。");

  const conflictSegments = (ids: Set<string>) => conflictViews.filter(view => view.conflict.claimIds.some(claimId => ids.has(claimId)))
    .map(view => ({ section: "conflicts", text: view.displayText, refIds: view.conflict.claimIds }));
  const soWhat = safeDecision
    ? zh ? `这些材料为“${safeDecision}”提供判断依据。` : `This evidence informs the decision: ${safeDecision}.`
    : zh ? "这些材料描述了当前情况。" : "These findings describe the current situation.";
  let selectedLead: Candidate | undefined;
  let leadText = "";
  let selected: Candidate[] = [];
  for (const lead of leadOptions) {
    const provisionalText = draft ? lead.point.text : zh ? `${lead.point.text}。${soWhat}` : `${lead.point.text}. ${soWhat}`;
    if (Array.from(provisionalText).length > budget.blufMaxChars) continue;
    const newLead = { section: draft ? "provisionalLead" : "bluf", text: provisionalText, refIds: [lead.point.refId] };
    const orderForReader = tier === "board" ? [...ordered.filter(row => financial.test(row.point.text)),
      ...ordered.filter(row => !financial.test(row.point.text))] : ordered;
    const positions = [lead, ...orderForReader.filter(row => row !== lead)];
    const isFit = (points: Candidate[]) => {
      const ids = new Set([lead.point.refId, ...points.map(candidate => candidate.point.refId)]);
      return count([newLead, ...fixedSegments, ...conflictSegments(ids), ...points.map(candidate =>
        ({ section: "keyPoints", text: candidate.point.text, refIds: [candidate.point.refId] }))]) <= budget.bodyMax;
    };
    // Select the highest-ranked combination that fits. Grabbing an early long
    // point first can crowd out all valid combinations of three shorter points.
    const pickMinimum = (chosen: Candidate[], offset: number, spare: number): Candidate[] | null => {
      if (chosen.length === minimum) {
        return tier !== "board" || chosen.some(row => financial.test(row.point.text)) ? chosen : null;
      }
      const missing = minimum - chosen.length;
      const cheapest = cheapestRemaining[offset];
      if (!cheapest || cheapest.length < missing || cheapest.slice(0, missing).reduce((total, length) => total + length, 0) > spare) return null;
      for (let i = offset; i <= positions.length - missing; i++) {
        const row = positions[i]!;
        if (tier === "board" && missing === 1 && !chosen.some(entry => financial.test(entry.point.text))
          && !financial.test(row.point.text)) continue;
        const next = [...chosen, row];
        if (!isFit(next)) continue;
        const accepted = pickMinimum(next, i + 1, spare - lengths[i]!);
        if (accepted) return accepted;
      }
      return null;
    };
    const lengths = positions.map(row => bodyLength(row.point.text, budget.bodyUnit));
    const cheapestRemaining = Array.from({ length: positions.length + 1 }, () => [] as number[]);
    for (let i = positions.length - 1; i >= 0; i--) {
      cheapestRemaining[i] = [lengths[i]!, ...cheapestRemaining[i + 1]!].sort((a, b) => a - b).slice(0, minimum);
    }
    const trial = pickMinimum([], 0, budget.bodyMax - count([newLead, ...fixedSegments, ...conflictSegments(new Set([lead.point.refId]))]));
    if (!trial) continue;
    for (const row of positions) {
      if (trial.length === 5) break;
      if (!trial.includes(row) && isFit([...trial, row])) trial.push(row);
    }
    trial.sort((a, b) => positions.indexOf(a) - positions.indexOf(b));
    if (trial.length >= minimum && (tier !== "board" || trial.some(row => financial.test(row.point.text)))) {
      selectedLead = lead;
      leadText = provisionalText;
      selected = trial;
      break;
    }
  }
  if (!selectedLead) return failure("BUDGET_UNSATISFIABLE", "在可用篇幅内无法保留必要内容及最少要点。");

  const used = new Set([selectedLead.point.refId, ...selected.map(row => row.point.refId)]);
  const conflicts = conflictViews.filter(view => view.conflict.claimIds.some(id => used.has(id)));
  const segments = [
    { section: draft ? "provisionalLead" : "bluf", text: leadText, refIds: [selectedLead.point.refId] },
    ...selected.map(row => ({ section: "keyPoints", text: row.point.text, refIds: [row.point.refId] })),
    ...fixedSegments.filter(segment => segment.section !== "notDecided"),
    ...conflictSegments(used),
  ];
  const outputRisks = requiredRisk ? [{ riskId: requiredRisk.riskId, text: requiredRisk.text }] : [];
  for (const row of riskViews) {
    if (outputRisks.length >= 5 || row === requiredRisk) continue;
    const next = { section: "risks", text: row.text, refIds: [row.riskId] };
    if (count([...segments, next, { section: "notDecided", text: notDecided, refIds: [] }]) <= budget.bodyMax) {
      outputRisks.push({ riskId: row.riskId, text: row.text });
      segments.push(next);
    }
  }
  segments.push({ section: "notDecided", text: notDecided, refIds: [] });
  let sentenceIndex = 0;
  const sentenceMap = segments.flatMap(segment => splitSentences(segment.text).map(() =>
    ({ sentenceIndex: sentenceIndex++, section: segment.section, refIds: segment.refIds })));
  for (const row of conflicts) row.conflict.claimIds.forEach(id => used.add(id));
  outputRisks.forEach(row => used.add(row.riskId));
  unknowns.forEach(row => used.add(row.itemId));
  const distributionFlags = [
    ...(items.some(item => used.has(refId(item)) && sensitivity(item) === "insider") ? ["contains-insider"] : []),
    ...(input.legalHold ? ["privileged-draft"] : []),
    ...(items.some(item => item.kind === "metric" && used.has(item.metricId) && ["estimate", "forecast"].includes(item.basis)) ? ["contains-estimates"] : []),
  ];
  return {
    ok: true, ...(draft ? { draftKind: "preliminary-draft", bluf: null, draftNotice,
      provisionalLead: { text: leadText, refId: selectedLead.point.refId, assertion: "preliminary" } } : {
      draftKind: "brief", blufKind: safeDecision ? "decision-relevant" : "situational", bluf: {
        text: leadText, refIds: [selectedLead.point.refId], refKind: selectedLead.point.refKind,
        assertion: selectedLead.point.assertion, supportClusterIds: selectedLead.clusters,
      },
    }),
    keyPoints: selected.map(row => row.point), readerQuestion, conflicts, caveats, unknowns, risks: outputRisks,
    notDecided, omittedForAudience: omitted, distributionFlags, sentenceMap,
    stats: { bodyLength: count(segments), bodyUnit: budget.bodyUnit, blufChars: Array.from(leadText).length,
      itemsIn: input.items.length, itemsUsed: used.size },
  };
}

export const s020ExecutiveBriefingLoopback: LoopbackAgent = {
  policyVersion: "s020-audited-executive-brief-v1",
  async run(input, tools) { return render(input as unknown as BriefingInput, tools, true); },
};
export const genericExecutiveBriefBaseline: LoopbackAgent = {
  policyVersion: "generic-evidence-brief-v1",
  async run(input, tools) { return render(input as unknown as BriefingInput, tools, false); },
};
