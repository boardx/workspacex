import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { dimensionValues, journeyFor, localized } from "./s065-policy";
import { error, readEvidence, readPrior, readRoot, refreshPriorReferences, retire } from "./s065-sources";
import { attachSolutions, collectCandidates, compareSiblings, limitSiblings, parkExcluded, populateTree } from "./s065-tree";
import type { Comparison, Input, Opportunity, ResearchQuestion, Solution } from "./s065-types";

function select(rows: Opportunity[], comparisons: Comparison[]) {
  const byId = new Map(rows.map(row => [row.oppId, row]));
  const byParent = new Map(comparisons.map(row => [row.parentId, row]));
  const path: string[] = [];
  let parentId = "root";
  for (let depth = 0; depth < 4; depth++) {
    const frontier = byParent.get(parentId)?.frontier ?? [];
    if (!frontier.length) break;
    if (frontier.length > 1) return { status: frontier.length > 3 ? "insufficient-evidence" : "needs-choice", path, frontier };
    const node = byId.get(frontier[0] ?? "");
    if (!node || node.retired || node.grounding.kind !== "evidence") return { status: "insufficient-evidence", path, frontier };
    path.push(node.oppId);
    parentId = node.oppId;
  }
  const target = byId.get(parentId);
  return target && !target.tooAbstract ? { status: "proposed", path, frontier: [target.oppId], target }
    : { status: "insufficient-evidence", path, frontier: path.slice(-1) };
}

function questions(rows: Opportunity[], selection: ReturnType<typeof select>, comparisons: Comparison[], zh: boolean): ResearchQuestion[] {
  const result: ResearchQuestion[] = [];
  if (selection.status !== "proposed") {
    if (selection.frontier.length > 1) {
      for (let i = 0; i < selection.frontier.length - 1; i++) result.push({
        text: zh ? "在独立样本中比较这两个机会的实际出现次数、影响和结果联系。" : "Compare the observed prevalence, impact, and outcome connection for these opportunities in independent samples.",
        discriminates: selection.frontier.slice(i, i + 2), suggestTo: "S062",
      });
    } else result.push({
      text: zh ? "需要可追溯的实际任务经历，才能验证当前机会和预期结果的关系。" : "Collect traceable task experiences linking this need to the desired outcome.",
      discriminates: selection.frontier, suggestTo: "S062",
    });
  }
  for (const row of rows.filter(item => item.assessment?.breadth.concentrated)) {
    const sibling = comparisons.find(comparison => comparison.parentId === row.parentId)?.frontier.find(id => id !== row.oppId);
    if (!sibling) continue;
    result.push({ text: zh ? "这条机会的证据集中在同一参与者或账户；比较其他独立来源是否重复出现。"
      : "Evidence is concentrated in one participant or account. Compare independent sources before generalizing.",
    discriminates: [row.oppId, sibling], suggestTo: "S009" });
  }
  return result;
}

function mapOpportunities(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const zh = localized(input);
  const history = readPrior(input, tools);
  if ("error" in history) return history;
  const rootResult = readRoot(input, tools);
  if ("error" in rootResult) return rootResult;
  const { prior } = history;
  const { root, frame } = rootResult;
  const evidence = readEvidence(input, tools, prior);
  if ("error" in evidence) return evidence;
  const { rows: findings, readout, evidenceBasis, oldIds } = evidence;
  if (input.mode === "build" && root.status === "anchored" && !findings.length && !(input.seedOpportunities?.length)) return error("EVIDENCE_EMPTY");
  const known = new Map(findings.map(row => [row.ref, row]));
  const prepared = collectCandidates(input, findings, zh);
  const journey = input.journeySteps || !prior ? journeyFor(input, prepared.candidates.map(row => row.text)) : prior.journey;
  if (journey.steps.some(step => !step) || new Set(journey.steps).size !== journey.steps.length) return error("INPUT_INVALID");
  const previous = refreshPriorReferences(prior?.opportunities ?? [], oldIds, known);
  const { rows: populated, next } = populateTree(prepared.candidates, previous, journey.steps, zh, known);
  const unplaced = prepared.unplaced;
  const rows = parkExcluded(populated, input.constraints, unplaced);
  if (root.status === "anchored") limitSiblings(rows, next, known, zh, unplaced);
  const retired = input.mode === "revise" ? retire(rows, findings, known, oldIds, readout) : new Map<string, string[]>();
  const additions = readout?.candidateSolutions?.map(row => ({ text: row.text, origin: "S061-candidate" as const })) ?? [];
  const pending: { text: string; origin: Solution["origin"] }[] = [...prepared.solutions, ...additions];
  attachSolutions(rows, pending, unplaced, zh);
  const version = (prior?.version ?? 0) + 1;
  const mapId = prior?.mapId ?? `opportunity-map-${fingerprint([root.outcome, root.source, input.locale, input.market, evidenceBasis.synthesisIds, input.seedOpportunities]).slice(0, 20)}`;
  const common = { mapId, version, mode: input.mode, locale: input.locale, market: input.market ?? "global",
    root, journey, evidenceBasis, unplaced };
  if (root.status === "unanchored") {
    const candidates = rows.filter(row => row.parentId === "root");
    const included = new Set(candidates.slice(0, 7).map(row => row.oppId));
    unplaced.push(...candidates.slice(7).map(row => ({ text: row.statement, reason: "off-outcome" as const })));
    return {
      ...common, opportunities: candidates.slice(0, 7).map(({ assessment: _assessment, conflictWith, ...row }) =>
        ({ ...row, ...(conflictWith && included.has(conflictWith) ? { conflictWith } : {}) })),
      comparisons: [], decision: { status: "insufficient-evidence", proposedTarget: null, targetPath: [] }, handoff: {},
      researchQuestions: [{ text: zh ? "请明确主体、可观察行为和所需变化方向。" : "Specify the actor, observable behavior, and direction.",
        discriminates: [], suggestTo: "S062" }],
      changeLog: [],
    };
  }

  const knownParent = new Set(rows.filter(row => !row.retired).map(row => row.oppId));
  const compared = new Map<string, Opportunity[]>();
  const newRefs = new Set(findings.filter(row => !oldIds.includes(row.synthesisId)).map(row => row.ref));
  for (const row of rows) {
    if (row.retired || row.parentId !== "root" && !knownParent.has(row.parentId)) continue;
    const refs = row.grounding.kind === "evidence" ? row.grounding.findingIds : [];
    const sources = refs.flatMap(id => known.get(id) ?? []);
    const assessmentChanged = !row.assessment || refs.some(id => newRefs.has(id)) || prior?.root.outcome !== root.outcome
      || prior?.root.frameVersion !== root.frameVersion || prior?.evidenceBasis.anyProvisional !== evidenceBasis.anyProvisional;
    if (assessmentChanged) row.assessment = dimensionValues(sources, root, frame, row.statement, evidenceBasis.anyProvisional, zh, specialized);
    if (readout && sources.some(source => source.synthesisId === readout.synthesisId && readout.verdicts
      .some(verdict => verdict.result === "supported" && verdict.findingIds.includes(source.finding.findingId))) && row.assessment?.outcomeLink === "unproven") {
      row.assessment = { ...row.assessment, outcomeLink: "indirect" };
    }
    const siblings = compared.get(row.parentId) ?? [];
    siblings.push(row);
    compared.set(row.parentId, siblings);
  }
  const comparisons = [...compared].map(([parent, children]) => compareSiblings(parent, children, !specialized))
    .sort((a, b) => a.parentId === "root" ? -1 : b.parentId === "root" ? 1 : 0);
  let selection = select(rows, comparisons);
  const confirmed = prior?.confirmedTargetId;
  const changeLog: { fromVersion: number; change: string; causeFindingIds: string[] }[] = [];
  if (confirmed && (retired.has(confirmed) || !comparisons.some(row => row.frontier.includes(confirmed)))) {
    const opponent = selection.target?.oppId ?? selection.frontier.find(id => id !== confirmed);
    selection = { status: "needs-choice", path: [], frontier: [confirmed, ...(opponent ? [opponent] : [])] };
  }
  const target = selection.target;
  if (prior && (prior.decision.proposedTarget !== (target?.oppId ?? null) || retired.size)) {
    const added = [...newRefs].filter(ref => rows.some(row => row.grounding.kind === "evidence" && row.grounding.findingIds.includes(ref)));
    const causes = [...new Set([...retired.values()].flatMap(ids => ids).concat(added))];
    changeLog.push({ fromVersion: prior.version, change: zh ? "证据或范围变化后重新比较机会；保留已被推翻的节点。"
      : "Recompared opportunities after the evidence or scope changed, preserving refuted nodes.", causeFindingIds: causes });
  }
  const researchQuestions = questions(rows, selection, comparisons, zh);
  const solutionCoverage = target ? target.solutions.length > 1 ? "multiple" : target.solutions.length === 1 ? "single" : "none" : undefined;
  if (target && solutionCoverage !== "multiple") researchQuestions.push({
    text: zh ? "该机会的解法覆盖不足，进入方案比较前需补充候选解法。" : "Expand the solution set before comparing solution options.",
    discriminates: [target.oppId], suggestTo: "S062",
  });
  const alternatives = comparisons.find(row => row.parentId === target?.parentId);
  const otherIds = alternatives ? [...new Set([...alternatives.frontier, ...alternatives.dominance.flatMap(edge => [edge.winner, edge.loser])])]
    .filter(id => id !== target?.oppId) : [];
  const handoff = target && target.grounding.kind === "evidence" ? {
    S067: { targetOpportunity: target.oppId, evidenceFindingIds: target.grounding.findingIds, alternativesConsidered: otherIds },
    ...(target.solutions.length ? { S068: { solutionIds: target.solutions.map(row => row.solutionId) } } : {}),
    S162: { outcome: root.outcome },
    ...(solutionCoverage !== "multiple" ? { solutionExpansionNeeded: true } : {}),
  } : {};
  return { ...common, opportunities: rows, comparisons,
    decision: { status: selection.status, proposedTarget: target?.oppId ?? null, targetPath: selection.path, ...(solutionCoverage ? { solutionCoverage } : {}) },
    researchQuestions, changeLog, handoff };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return mapOpportunities(input as unknown as Input, tools, specialized); } };
}
export const s065OpportunityMappingLoopback = agent("s065-opportunity-map-v1", true);
export const genericOpportunityMappingBaseline = agent("generic-opportunity-map-v1", false);
