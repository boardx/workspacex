import type { FixtureToolbox } from "./fixture-tools";
import { fingerprint } from "./s021-company-evidence";
import { safeText } from "./s064-context";
import { assertionCeilings } from "./s064-types";
import { canonical } from "./s065-policy";
import type { Direction, DirectionInput, Goal, Input, S067Ref } from "./s067-types";

export const error = (code: string) => ({ error: { code } });
export function readPrd(tools: FixtureToolbox, ref: S067Ref) {
  const versions = tools.has("wx_knowledge_read") ? tools.readPrdArtifacts(ref.documentId)
    .flatMap(row => row.kind === "prd" && row.value.documentId === ref.documentId && row.value.versionId === ref.versionId ? [row.value] : []) : [];
  const [version] = versions;
  return versions.length === 1 && version ? { version } : error("PRD_VERSION_NOT_FOUND");
}

export function readFrame(tools: FixtureToolbox, ref: NonNullable<Input["frameRef"]>) {
  const records = tools.has("wx_knowledge_read") ? tools.readPlanningArtifacts(ref.frameId)
    .flatMap(row => row.kind === "frame" && row.value.frameId === ref.frameId ? [row.value] : [])
    .sort((a, b) => b.version - a.version) : [];
  const chosen = ref.version ?? records[0]?.version;
  const matches = records.filter(row => row.version === chosen);
  const [frame] = matches;
  if (matches.length !== 1 || !frame) return error("FRAME_REF_NOT_FOUND");
  const text = frame.handoff?.S067?.problemSection;
  if (!["draft", "accepted"].includes(frame.status) || !text?.trim() || !safeText(text)) return error("FRAME_NOT_READY");
  return { frame, problem: { frameRef: `${frame.frameId}@${frame.version}`, text } };
}

export function parseFrameRef(value: string): NonNullable<Input["frameRef"]> | undefined {
  const match = /^(.*)@(\d+)$/u.exec(value);
  return match?.[1] && match[2] ? { skill: "S064", frameId: match[1], version: Number(match[2]) } : undefined;
}

export function readDirection(tools: FixtureToolbox, input: DirectionInput) {
  if (input.source === "caller") return input.text.trim() && safeText(input.text) ? { direction: { source: "caller", text: input.text } as Direction } : error("INPUT_INVALID");
  const maps = tools.has("wx_knowledge_read") ? tools.readPlanningArtifacts(input.mapId)
    .flatMap(row => row.kind === "map" && row.value.mapId === input.mapId && row.value.version === input.version ? [row.value] : []) : [];
  const [map] = maps;
  const target = map?.opportunities.find(row => row.oppId === input.oppId && !row.retired && row.grounding.kind === "evidence");
  if (maps.length !== 1 || map?.handoff?.S067?.targetOpportunity !== input.oppId || !target || !safeText(target.statement)) {
    return error("DIRECTION_REF_NOT_FOUND");
  }
  const direction: Direction = { source: "S065", ref: `${input.mapId}@${input.version}#${input.oppId}`, text: target.statement };
  return { direction };
}

export function readEvidence(tools: FixtureToolbox, requested: Input["evidenceRefs"]) {
  const sources = [];
  for (const id of new Set(requested?.map(row => row.synthesisId))) {
    const records = tools.has("wx_knowledge_read") ? tools.readPlanningArtifacts(id)
      .flatMap(row => row.kind === "synthesis" && row.value.synthesisId === id ? [row.value] : []) : [];
    const [source] = records;
    if (records.length !== 1 || !source) return error("EVIDENCE_REF_NOT_FOUND");
    sources.push(...source.findings.filter(row => ["claim", "theme"].includes(row.kind) && safeText(row.claim)
      && assertionCeilings.includes(row.assertionCeiling)
      && source.findings.filter(other => other.findingId === row.findingId).length === 1).map(finding => ({ source: id, finding })));
  }
  const counts = new Map<string, number>();
  for (const { finding } of sources) counts.set(finding.findingId, 1 + (counts.get(finding.findingId) ?? 0));
  return { evidence: sources.map(({ finding, source }) => ({
    id: counts.get(finding.findingId) === 1 ? finding.findingId : `${source}#${finding.findingId}`, finding,
  })) };
}

export function bindGoals(goals: Goal[], refs: Input["kpiRefs"], tools: FixtureToolbox) {
  const bindings = new Map<string, string>();
  for (const { goalId, kpiId } of refs ?? []) {
    const goal = goals.find(row => row.goalId === goalId);
    if (!goal || bindings.has(goalId)) return error("INPUT_INVALID");
    const records = tools.has("wx_knowledge_read") ? tools.readPrdArtifacts(kpiId)
      .flatMap(row => row.kind === "kpi" && row.value.kpiId === kpiId && row.value.goalId === goalId ? [row.value] : []) : [];
    const [record] = records;
    if (records.length !== 1 || !record || canonical(record.outcome) !== canonical(goal.outcome)) return error("KPI_REF_NOT_FOUND");
    bindings.set(goalId, kpiId);
  }
  return { goals: goals.map(row => {
    const kpiRef = bindings.get(row.goalId);
    return kpiRef ? { ...row, kpiRef, metricPending: false } : row;
  }) };
}

export function hasScopeApproval(tools: FixtureToolbox, ref: S067Ref, changeRequest: string) {
  if (!tools.has("wx_knowledge_read")) return false;
  const refId = `scope-approval:${ref.documentId}@${ref.versionId}`;
  const digest = fingerprint(changeRequest.trim());
  const matches = tools.readPrdArtifacts(refId).flatMap(row => row.kind === "scope-approval"
    && row.value.documentId === ref.documentId && row.value.versionId === ref.versionId && row.value.changeDigest === digest ? [row.value] : []);
  return matches.length === 1 && matches[0]?.status === "approved";
}
