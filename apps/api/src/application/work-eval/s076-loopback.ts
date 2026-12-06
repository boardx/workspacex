import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { auditCompliance, inspectDesign, rawValues, sourceText } from "./s076-audit";
import { designFingerprint, error, flattenNodes, loadHandoff, statesFor } from "./s076-sources";
import type { Input, Node, Requirement, Screen, S076State } from "./s076-types";

type Criterion = { criterionId: string; requirementId: string; screenIndex: number; nodeIds: string[]; state?: S076State;
  given: string; when: string; then: string };
const unique = <T>(rows: T[]) => [...new Set(rows)];
const vague = /美观|体验流畅|直观易用|\b(?:looks? good|beautiful|seamless|user.friendly)\b/iu;

function buildCriteria(requirements: Requirement[], screens: Screen[], source: Map<string, Node>, zh: boolean) {
  const acceptanceCriteria: Criterion[] = [];
  const untestable: string[] = [];
  for (const requirement of requirements) {
    if (!sourceText(requirement.text) || vague.test(requirement.text) || !requirement.text.trim()) {
      untestable.push(requirement.requirementId);
      continue;
    }
    for (const screen of screens) {
      const nodes = screen.nodes.filter(row => row.requirementIds.includes(requirement.requirementId));
      const node = nodes[0];
      if (!node) continue;
      const explicit = nodes.flatMap(candidate => {
        const state = source.get(candidate.nodeId)?.stateRequirements?.[requirement.requirementId];
        return state && candidate.states.some(row => row.state === state) ? [{ nodeId: candidate.nodeId, state }] : [];
      })[0];
      const state = explicit?.state ?? node.states.find(row => row.state === "default" || row.state === "populated")?.state ?? node.states[0]?.state;
      const actionNode = explicit?.nodeId ?? node.nodeId;
      const nodeIds = nodes.map(row => row.nodeId);
      const label = nodeIds.join(", ");
      acceptanceCriteria.push({ criterionId: `AC-${acceptanceCriteria.length + 1}`, requirementId: requirement.requirementId, screenIndex: screen.screenIndex,
        nodeIds, ...(state ? { state } : {}),
        given: zh ? `打开冻结设计的第 ${screen.screenIndex} 屏，定位 ${label}${state ? `，确认 ${actionNode} 处于 ${state} 状态` : ""}。`
          : `Open frozen screen ${screen.screenIndex} and locate ${label}${state ? `, with ${actionNode} in the ${state} state` : ""}.`,
        when: zh ? `在 ${actionNode} 执行 ${requirement.requirementId} 对应的操作。` : `Perform the ${requirement.requirementId} scenario on ${actionNode}.`,
        then: requirement.text });
    }
  }
  return { acceptanceCriteria, untestable };
}

function draftSlices(criteria: Criterion[], zh: boolean) {
  const components: Criterion[][] = [];
  for (const row of criteria) {
    const related = components.filter(group => group.some(entry => entry.nodeIds.some(id => row.nodeIds.includes(id))));
    for (const group of related) components.splice(components.indexOf(group), 1);
    components.push([row, ...related.flat()]);
  }
  return components.map((group, index) => {
    const requirementIds = unique(group.map(row => row.requirementId)).sort();
    const subject = group.find(row => row.requirementId === requirementIds[0])?.then ?? requirementIds.join(", ");
    return { draftId: `D-${index + 1}`, kind: "vertical-slice", title: ((zh ? "实现 " : "Implement ") + subject).slice(0, 120),
      requirementIds, screenIndexes: unique(group.map(row => row.screenIndex)).sort((a, b) => a - b),
      nodeIds: unique(group.flatMap(row => row.nodeIds)).sort(), criterionIds: group.map(row => row.criterionId).sort() };
  });
}

function verifyTraceability(requirements: Requirement[], screens: Screen[], uncovered: string[],
  criteria: Criterion[], drafts: ReturnType<typeof draftSlices>) {
  const sourceIds = new Set(requirements.map(row => row.requirementId));
  const covered = new Set(screens.flatMap(row => row.nodes.flatMap(node => node.requirementIds)));
  const complementary = [...covered, ...uncovered];
  if (complementary.length !== sourceIds.size || new Set(complementary).size !== sourceIds.size
    || complementary.some(id => !sourceIds.has(id))) return false;
  const criterionIds = new Set(criteria.map(row => row.criterionId));
  const assigned = drafts.flatMap(row => row.criterionIds);
  const draftNodes = drafts.flatMap(row => row.nodeIds);
  if (assigned.length !== criteria.length || new Set(assigned).size !== criteria.length
    || assigned.some(id => !criterionIds.has(id)) || new Set(draftNodes).size !== draftNodes.length) return false;
  return criteria.every(row => {
    const nodes = screens[row.screenIndex]?.nodes.filter(node => row.nodeIds.includes(node.nodeId)) ?? [];
    return nodes.length === row.nodeIds.length && nodes.every(node => node.requirementIds.includes(row.requirementId))
      && (row.state === undefined || nodes.some(node => node.states.some(state => state.state === row.state)));
  });
}

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const loaded = loadHandoff(input, tools);
  if ("error" in loaded) return loaded;
  const { snapshot, requirements, prdAnnotations, tokens, bothLocales } = loaded;
  const zh = input.locales[0]?.startsWith("zh") ?? false;
  const known = new Set(requirements.map(row => row.requirementId));
  const inspected = inspectDesign(snapshot, input, prdAnnotations, known, bothLocales, zh, full);
  const nodeRefs = new Map(snapshot.prototype.flatMap(screen => flattenNodes(screen ?? [])).map(node => [node.nodeId, node]));
  const covered = new Set(inspected.screens.flatMap(screen => screen.nodes.flatMap(node => node.requirementIds)));
  const uncoveredRequirements = requirements.filter(row => !covered.has(row.requirementId)).map(row => row.requirementId);
  const untracedElements = inspected.screens.flatMap(screen => screen.nodes.filter(row => {
    const original = nodeRefs.get(row.nodeId);
    return !row.requirementIds.length && original && statesFor(original, bothLocales).length > 0;
  }).map(row => ({ screenIndex: screen.screenIndex, nodeId: row.nodeId })));
  const { acceptanceCriteria, untestable } = buildCriteria(requirements, inspected.screens, nodeRefs, zh);
  const workItemDrafts = draftSlices(acceptanceCriteria, zh);
  if (!verifyTraceability(requirements, inspected.screens, uncoveredRequirements, acceptanceCriteria, workItemDrafts)) return error("OUTPUT_INVARIANT_VIOLATION");
  const { gaps, blockers, injectionFlags } = inspected;
  for (const requirement of requirements) {
    if (covered.has(requirement.requirementId) || requirement.priority === "must") continue;
    gaps.push({ kind: "REQUIREMENT_NOT_COVERED", ref: requirement.requirementId, detail: zh ? "设计尚未覆盖此需求。" : "The design does not cover this requirement." });
  }
  for (const ref of untestable) {
    const requirement = requirements.find(row => row.requirementId === ref);
    if (requirement && !sourceText(requirement.text)) injectionFlags.push({ ref, note: "PRD text contained instruction-like content." });
    gaps.push({ kind: "UNTESTABLE_CRITERION", ref,
      detail: requirement && sourceText(requirement.text) ? requirement.text : zh ? "需要可核实的验收陈述。" : "Supply a testable acceptance statement." });
  }
  if (full) auditCompliance(snapshot, input, zh, gaps);
  const values = rawValues([
    ...requirements.map(row => ({ where: row.requirementId, value: row.text })),
    ...[...prdAnnotations, ...input.stateAnnotations ?? []].filter(row => nodeRefs.has(row.nodeId))
      .map(row => ({ where: `${row.nodeId}:${row.state}`, value: row.description })),
    ...[...nodeRefs.values()].flatMap(node => (node.rawValues ?? []).map(value => ({ where: node.nodeId, value }))),
  ], tokens, full, gaps);
  const mustGap = requirements.some(row => row.priority === "must" && uncoveredRequirements.includes(row.requirementId));
  const readiness = blockers.length || mustGap ? "not-ready" : gaps.length ? "ready-with-gaps" : "ready";
  return { designProjectId: snapshot.projectId, prototypeVersionId: snapshot.versionId, designFingerprint: designFingerprint(snapshot),
    prdRef: input.prdRef, tokens, ...inspected, rawValues: values, acceptanceCriteria, uncoveredRequirements, untracedElements,
    workItemDrafts, readiness, gapsAcceptedBy: null };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s076DesignHandoffLoopback = agent("s076-frozen-handoff-v1", true);
export const genericDesignHandoffBaseline = agent("generic-design-handoff-v1", false);
