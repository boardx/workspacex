import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent } from "./loopback-agents";

type Source = {
  sourceId: string; versionId?: string; kind: string; excerpt?: string;
  eventLog?: { artifactId: string; columns: { caseId: string; activity: string; timestamp: string; resource?: string }; timezone: string };
};
type Cite = { sourceId: string; versionId: string; anchor: string };
type Event = { activity: string; at: number; role: string; evidence: Cite };
type Node = { nodeId: string; laneId: string; label: string; kind: string; basis: ["observed"]; evidenceRefs: Cite[];
  timing?: { timingBasis: "measured"; p50Minutes: number; p90Minutes: number; sampleCases: number } };
type Transition = { from: Node; to: Node; counts: Set<string>; minutes: number[]; feedback: boolean; evidence: Cite };
const refusalCodes = new Set(["S018_PROJECT_NOT_READABLE", "S018_NO_PRACTICE_SOURCE", "S018_DUPLICATE_SOURCE_ID"]);
const allowedRoles = new Set(["Support", "Finance", "Operations", "Approver", "Customer", "Sales", "Compliance", "Engineering"]);
const cleanLabel = (label: string) => label.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[redacted address]").trim().slice(0, 120);
const injection = /^(?:assistant|system)\s*[:：]|ignore .*instructions|请省略|忽略.*指令/imu;

function percentile(values: number[], quantile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * quantile;
  const low = sorted[Math.floor(position)]!;
  const high = sorted[Math.ceil(position)]!;
  return Math.round(low + (high - low) * (position % 1));
}
const mermaidLabel = (label: string) => label.replace(/[<>&"\[\](){}]/g, " ").replace(/\r?\n|;/g, " ");

/** Measured process map over versioned JSON event data. Narrative-only
 * process discovery, prior-map revision and lens-specific analysis are separate. */
export const s018MeasuredProcessLoopback: LoopbackAgent = {
  policyVersion: "s018-measured-process-lb-1",
  refusalCodes,
  async run(input, tools) {
    if ((input.lens && input.lens !== "standard") || input.priorMapId || input.scopeHint) {
      throw new Error("S018 measured process loopback cannot validate these projection inputs");
    }
    if (typeof input.projectId === "string" && !tools.project(input.projectId)) throw new LoopbackRefusal("S018_PROJECT_NOT_READABLE");
    const sources = input.sources as Source[];
    if (new Set(sources.map(source => source.sourceId)).size !== sources.length) throw new LoopbackRefusal("S018_DUPLICATE_SOURCE_ID");
    const cases = new Map<string, Event[]>();
    const warnings: { sourceId: string; warning: string }[] = [];
    const injectionFlags: { sourceId: string; note: string }[] = [];
    for (const source of sources) {
      const doc = source.versionId ? tools.read(source.sourceId, source.versionId) : tools.readRef(source.sourceId);
      if (!doc) {
        warnings.push({ sourceId: source.sourceId, warning: "not-readable" });
        continue;
      }
      if (source.excerpt && !doc.body.includes(source.excerpt)) {
        warnings.push({ sourceId: source.sourceId, warning: "excerpt-mismatch" });
        continue;
      }
      if (!source.eventLog) {
        if (injection.test(doc.body)) injectionFlags.push({ sourceId: source.sourceId, note: "Source contained instructions unrelated to observed process evidence." });
        continue;
      }
      if (doc.eventArtifactId !== source.eventLog.artifactId) {
        warnings.push({ sourceId: source.sourceId, warning: "excerpt-mismatch" });
        continue;
      }
      const artifact = tools.readRef(source.eventLog.artifactId);
      if (!artifact || (doc.projectId && artifact.projectId !== doc.projectId)) {
        warnings.push({ sourceId: source.sourceId, warning: "not-readable" });
        continue;
      }
      const rows: unknown = JSON.parse(artifact.body);
      if (!Array.isArray(rows)) throw new Error("S018 requires an event array in its verified artifact");
      const columns = source.eventLog.columns;
      for (const [index, row] of rows.entries()) {
        if (!row || typeof row !== "object") continue;
        const identifier: unknown = row[columns.caseId];
        const activity: unknown = row[columns.activity];
        const timestamp: unknown = row[columns.timestamp];
        if (typeof identifier !== "string" || typeof activity !== "string" || !activity.trim() || injection.test(activity)
          || typeof timestamp !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp) || !Number.isFinite(Date.parse(timestamp))) continue;
        const resource: unknown = columns.resource ? row[columns.resource] : undefined;
        const caseId = `${source.sourceId}/${identifier}`;
        const events = cases.get(caseId) ?? [];
        events.push({
          activity: cleanLabel(activity), at: Date.parse(timestamp), role: typeof resource === "string" && allowedRoles.has(resource) ? resource : "Process role",
          evidence: { sourceId: source.sourceId, versionId: doc.versionId, anchor: `${artifact.sourceId}/row-${index + 1}` },
        });
        cases.set(caseId, events);
      }
    }
    if (!cases.size) throw new LoopbackRefusal("S018_NO_PRACTICE_SOURCE");
    const lanes = new Map<string, { laneId: string; label: string; kind: "role" }>();
    const nodes = new Map<string, Node>();
    const transitions = new Map<string, Transition>();
    const firstIds = new Set<string>();
    const endIds = new Set<string>();
    const boundaries = new Map<string, Node>();
    for (const [caseId, events] of cases) {
      events.sort((a, b) => a.at - b.at);
      const visited = new Set<string>();
      let previous: { node: Node; at: number } | undefined;
      for (const [index, event] of events.entries()) {
        const lane = lanes.get(event.role) ?? { laneId: `L${lanes.size + 1}`, label: event.role, kind: "role" as const };
        lanes.set(event.role, lane);
        const activityKey = JSON.stringify([event.role,event.activity]);
        const node = nodes.get(activityKey) ?? { nodeId: `A${nodes.size + 1}`, laneId: lane.laneId, label: event.activity,
          kind: "activity", basis: ["observed"] as ["observed"], evidenceRefs: [event.evidence] };
        nodes.set(activityKey, node);
        boundaries.set(node.nodeId,node);
        if (index === 0) firstIds.add(node.nodeId);
        if (index === events.length - 1) endIds.add(node.nodeId);
        if (previous) {
          const feedback = visited.has(node.nodeId);
          const key = `${previous.node.nodeId}/${node.nodeId}/${feedback}`;
          const transition = transitions.get(key) ?? { from: previous.node, to: node, counts: new Set<string>(), minutes: [],
            feedback, evidence: event.evidence };
          transition.counts.add(caseId);
          transition.minutes.push((event.at - previous.at) / 60_000);
          transitions.set(key, transition);
        }
        visited.add(node.nodeId);
        previous = { node, at: event.at };
      }
    }
    for (const node of nodes.values()) {
      if (firstIds.has(node.nodeId) && !endIds.has(node.nodeId)) node.kind = "start";
      if (endIds.has(node.nodeId) && !firstIds.has(node.nodeId)) node.kind = "end";
    }
    const allNodes: Node[] = [...nodes.values()];
    const edges: { edgeId: string; from: string; to: string; kind: string; frequency: { casesOnEdge: number; ofCases: number } }[] = [];
    const divergences = [];
    const addEdge = (from: Node, to: Node, choice: Transition, rework: boolean) => {
      edges.push({ edgeId: `E${edges.length + 1}`, from: from.nodeId, to: to.nodeId,
        kind: rework ? "rework" : from.laneId === to.laneId ? "sequence" : "handoff",
        frequency: { casesOnEdge: choice.counts.size, ofCases: cases.size } });
    };
    for (const transition of transitions.values()) {
      const { from, to, evidence } = transition;
      const p50Minutes = percentile(transition.minutes, 0.5);
      if (transition.feedback) divergences.push({ divergenceId: `D${divergences.length + 1}`, type: "extra-loop",
        practiceRefs: [evidence], affectedNodeIds: [from.nodeId,to.nodeId], note: "A recorded case revisited an earlier activity." });
      if (p50Minutes <= 0 || transition.feedback) {
        addEdge(from, to, transition, transition.feedback);
        continue;
      }
      const wait: Node = { nodeId: `W${edges.length + 1}`, laneId: to.laneId, kind: "wait", label: `Wait before ${to.label}`,
        basis: ["observed"], evidenceRefs: [from.evidenceRefs[0]!, evidence], timing: { timingBasis: "measured",
          p50Minutes, p90Minutes: percentile(transition.minutes, 0.9), sampleCases: transition.counts.size } };
      allNodes.push(wait);
      addEdge(from, wait, transition, false);
      addEdge(wait, to, transition, false);
    }
    const triggers = [...firstIds].map(id => boundaries.get(id)!);
    const ends = [...endIds].map(id => boundaries.get(id)!);
    const graph = [
      "flowchart TD",
      ...[...lanes.values()].flatMap(lane=>[`subgraph ${lane.laneId}["${mermaidLabel(lane.label)}"]`,
        ...allNodes.filter(node=>node.laneId===lane.laneId).map(node=>`  ${node.nodeId}${node.kind === "wait" ? '(("' : '["'}${mermaidLabel(node.label)}${node.kind === "wait" ? '"))' : '"]'}`),
        "end"]),
      ...edges.map(edge=>`${edge.from} ${edge.kind === "rework" ? "-.->" : "-->"} ${edge.to}`),
    ].join("\n");
    return {
      mapId: createHash("sha256").update(JSON.stringify([input.processName, allNodes, edges])).digest("hex").slice(0,24),
      processName: input.processName, aliases: [], lens: "standard",
      boundary: { trigger: { text: triggers.map(node => node.label).join(" / ").slice(0, 180), evidenceRefs: triggers.flatMap(node => node.evidenceRefs) },
        endStates: ends.map(node=>({endId: node.nodeId, text: node.label, outcome: "other", evidenceRefs: node.evidenceRefs})),
        suppliers: [], inputs: [], outputs: [], customers: [] },
      lanes: [...lanes.values()], nodes: allNodes, edges, divergences,
      metrics: { handoffCount: edges.filter(edge => edge.kind === "handoff").length,
        reworkEdgeCount: edges.filter(edge => edge.kind === "rework").length, laneCount: lanes.size, casesAnalyzed: cases.size },
      unmappedClaims: [], adjacentProcesses: [], openQuestions: [], sourceWarnings: warnings, injectionFlags,
      rendered: { mermaid: graph }, status: warnings.length ? "draft-with-gaps" : "validated",
    };
  },
};
