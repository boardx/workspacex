import type { FixtureToolbox } from "./fixture-tools";
import { assertionCeilings } from "./s064-types";
import { clean, localized } from "./s065-policy";
import type { Input, LocatedFinding, MapFrame, Opportunity, OpportunityArtifact, Readout, Root, S065Snapshot, Synthesis } from "./s065-types";

export const error = (code: string) => ({ error: { code } });
type Kind = OpportunityArtifact["kind"];
function visible<K extends Kind>(tools: FixtureToolbox, ref: string, kind: K) {
  if (!tools.has("wx_knowledge_read")) return [];
  return tools.readPlanningArtifacts(ref).filter((row): row is Extract<OpportunityArtifact, { kind: K }> => row.kind === kind);
}

export function readPrior(input: Input, tools: FixtureToolbox) {
  if (input.mode !== "revise") return {};
  if (!input.previousMapId) return error("INPUT_INVALID");
  const candidates = visible(tools, input.previousMapId, "map").filter(row => row.value.mapId === input.previousMapId);
  const [artifact] = candidates;
  if (candidates.length !== 1 || !artifact) return error("PREVIOUS_MAP_NOT_FOUND");
  return artifact.value.version === artifact.value.latestVersion ? { prior: artifact.value } : error("MAP_VERSION_STALE");
}

export function readRoot(input: Input, tools: FixtureToolbox) {
  const zh = localized(input);
  const actor = clean(input.outcome?.actor ?? "");
  const behavior = clean(input.outcome?.behavior ?? "");
  const direction = input.outcome?.direction;
  const vagueBehavior = /^(?:提升留存|提高活跃|优化体验|提升体验|更好使用|increase retention|improve engagement|improve the experience)$/iu.test(behavior);
  const callerOutcome = [actor, behavior, direction ? zh ? direction === "increase" ? "增加" : "减少" : direction : "",
    clean(input.outcome?.window ?? "")].filter(Boolean).join(zh ? " · " : " / ");
  if (!input.frameRef) {
    if (!input.outcome) return error("INPUT_INVALID");
    const root: Root = { outcome: callerOutcome, source: "caller-outcome", status: actor && behavior && direction && !vagueBehavior ? "anchored" : "unanchored" };
    return { root };
  }
  const { frameId, version } = input.frameRef;
  const rows = visible(tools, frameId, "frame").map(row => row.value).filter(row => row.frameId === frameId)
    .sort((a, b) => b.version - a.version);
  const preferred = version ?? rows[0]?.version;
  const matches = rows.filter(row => row.version === preferred);
  const [frame] = matches;
  if (matches.length !== 1 || !frame) return error("FRAME_REF_NOT_FOUND");
  const outcome = clean(frame.handoff?.S065?.rootProblem ?? "");
  if (!["draft", "accepted"].includes(frame.status) || !outcome) return error("FRAME_NOT_READY");
  const root: Root = { outcome, source: "S064-frame", frameId, frameVersion: frame.version, status: "anchored",
    ...(callerOutcome && callerOutcome !== outcome ? { divergenceNote: zh ? `已使用授权框定。调用方另给的结果是：${callerOutcome}`
      : `The authorized frame takes precedence. The caller supplied: ${callerOutcome}` } : {}) };
  return { root, frame };
}

export function readEvidence(input: Input, tools: FixtureToolbox, prior: S065Snapshot | undefined) {
  let readout: Readout | undefined;
  if (input.readoutRef) {
    const { planId, planVersion } = input.readoutRef;
    const matches = visible(tools, planId, "readout").filter(row => row.value.planId === planId && row.value.planVersion === planVersion);
    if (matches.length !== 1 || !matches[0]) return error("READOUT_REF_NOT_FOUND");
    readout = matches[0].value;
  }
  const requestedIds = input.synthesisRefs?.map(row => row.synthesisId) ?? [];
  const oldIds = prior?.evidenceBasis.synthesisIds ?? [];
  const ids = [...new Set([...oldIds, ...requestedIds, ...(readout ? [readout.synthesisId] : [])])];
  const syntheses: Synthesis[] = [];
  for (const id of ids) {
    const matches = visible(tools, id, "synthesis").filter(row => row.value.synthesisId === id);
    if (matches.length !== 1 || !matches[0]) return error("SYNTHESIS_REF_NOT_FOUND");
    syntheses.push(matches[0].value);
  }
  const sources = syntheses.flatMap(synthesis => synthesis.findings
    .filter(finding => ["claim", "theme", "conflict"].includes(finding.kind) && !!clean(finding.claim)
      && assertionCeilings.includes(finding.assertionCeiling)
      && synthesis.findings.filter(row => row.findingId === finding.findingId).length === 1)
    .map(finding => ({ synthesisId: synthesis.synthesisId, finding })));
  const counts = new Map<string, number>();
  for (const { finding } of sources) counts.set(finding.findingId, 1 + (counts.get(finding.findingId) ?? 0));
  const rows: LocatedFinding[] = sources.map(row => ({
    ...row, ref: counts.get(row.finding.findingId) === 1 ? row.finding.findingId : `${row.synthesisId}#${row.finding.findingId}`,
  }));
  const evidenceBasis = { synthesisIds: ids, anyProvisional: syntheses.some(row => row.status === "provisional"),
    ...(readout ? { readout: { planId: readout.planId, planVersion: readout.planVersion } } : {}) };
  return { rows, readout, evidenceBasis, oldIds };
}

export function refreshPriorReferences(opportunities: Opportunity[], oldIds: string[], byRef: Map<string, LocatedFinding>) {
  const rows = structuredClone(opportunities);
  for (const node of rows) {
    if (node.grounding.kind !== "evidence") continue;
    const rebound = node.grounding.findingIds.flatMap(id => {
      if (byRef.has(id)) return [id];
      const histories = [...byRef.values()].filter(row => oldIds.includes(row.synthesisId) && row.finding.findingId === id);
      return histories.length === 1 && histories[0] ? [histories[0].ref] : [];
    });
    if (rebound.length === node.grounding.findingIds.length) node.grounding.findingIds = rebound;
    else {
      node.grounding = { kind: "assumption" };
      delete node.assessment;
    }
  }
  return rows;
}

export function retire(rows: Opportunity[], findings: LocatedFinding[], byRef: Map<string, LocatedFinding>,
  oldIds: string[], readout: Readout | undefined) {
  const affected = new Map<string, string[]>();
  const claimedRefutations = new Set(readout?.verdicts.filter(row => row.result === "refuted").flatMap(row => row.findingIds));
  const recent = findings.filter(row => !oldIds.includes(row.synthesisId));
  for (const opportunity of rows) {
    if (opportunity.retired || opportunity.grounding.kind !== "evidence") continue;
    const priorRefs = opportunity.grounding.findingIds.flatMap(id => byRef.get(id) ?? []);
    if (!priorRefs.length) continue;
    const supportedBy = new Set(priorRefs.flatMap(row => row.finding.supportingEvidenceIds));
    const fromResearch = recent.filter(row => row.finding.assertionCeiling !== "hypothesis-only" && supportedBy.size > 0
      && [...supportedBy].every(evidenceId => row.finding.contradictingEvidenceIds.includes(evidenceId)));
    const fromReadout = priorRefs.filter(row => row.synthesisId === readout?.synthesisId && claimedRefutations.has(row.finding.findingId));
    const contradicted = [...new Set([...fromResearch, ...fromReadout].map(row => row.ref))];
    if (!contradicted.length) continue;
    opportunity.retired = { byFindingIds: contradicted };
    delete opportunity.assessment;
    affected.set(opportunity.oppId, contradicted);
  }
  return affected;
}
