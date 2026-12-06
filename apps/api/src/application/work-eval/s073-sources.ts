import { createHash } from "node:crypto";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import type { FixtureToolbox } from "./fixture-tools";
import { safeText } from "./s064-context";
import { findCycle } from "./s068-sources";
import { gateIds, type EvidenceFact, type Input, type LaunchArtifact, type Measurement, type ReadChange } from "./s073-types";

export const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
export const error = (code: string, refId?: string) => ({ error: { code, ...(refId ? { refId } : {}) } });
export const refId = (id: string) => /^[A-Za-z0-9_:.@/-]{1,160}$/u.test(id);
export const dayMilliseconds = 86_400_000;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/u;
export function day(value: string) {
  const ms = Date.parse(value);
  return dayPattern.test(value) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : NaN;
}

export function launchFingerprint(input: Input) {
  const refs = input.changeRefs.map(row => [row.refId, row.kind, row.version] as const).sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
  return hash([refs, [...new Set(input.jurisdictions)].sort()]);
}

const billingPath = /^(?:apps\/api\/src\/(?:application|domain|infrastructure|interfaces)\/billing\/|apps\/web\/(?:app|components|features|lib)\/(?:[^/]+\/)*billing\/)/u;

export function validMeasurement(row: Measurement) {
  return refId(row.metric) && refId(row.baselineRef) && safeText(row.definition) && !!row.definition.trim()
    && Number.isFinite(row.threshold) && (row.operator === "at-least" || row.operator === "at-most")
    && !/(?:impression|page.views|media.mention|曝光|浏览量|媒体提及)/iu.test(row.metric);
}

export function resolveLaunch(input: Input, tools: FixtureToolbox) {
  const asOf = Date.parse(tools.now());
  const target = day(input.targetDate);
  if (!Number.isFinite(asOf) || !Number.isFinite(target) || !input.launchName.trim() || !safeText(input.launchName)
    || input.regulatedData.includes("none") && input.regulatedData.length > 1 || input.mode !== "readout" && input.readoutRef
    || !input.changeRefs.length) return error("E_INPUT_INVALID");
  if (!input.jurisdictions.some(value => value === "US" || value === "CN")) return error("E_JURISDICTION_UNSUPPORTED");
  const today = day(new Date(asOf).toISOString().slice(0, 10));
  if (input.mode !== "readout" && target < today) return error("E_TARGET_DATE_PAST");
  const context = tools.launchContext();
  const read = (id: string, version?: string) => context && refId(id) && tools.has("wx_knowledge_read")
    ? tools.readLaunchArtifact(id, context.workspaceRef, version) : undefined;
  const changes: ReadChange[] = [];
  const knownIds = new Set<string>();
  const refs = new Set<string>();
  for (const reference of input.changeRefs) {
    if (!refId(reference.refId) || !refId(reference.version) || refs.has(reference.refId)) return error("E_INPUT_INVALID");
    refs.add(reference.refId);
    const artifact = read(reference.refId, reference.version);
    if (artifact?.kind !== "change" || artifact.sourceKind !== reference.kind) return error("E_CHANGE_REF_UNREADABLE", reference.refId);
    for (const row of artifact.changes) {
      if (!refId(row.changeId) || knownIds.has(row.changeId) || row.gateIds?.some(id => !gateIds.includes(id))) return error("E_INPUT_INVALID");
      knownIds.add(row.changeId);
      const pathChanged = reference.kind === "pr" && (row.changedPaths ?? []).some(path =>
        !path.split("/").includes("..") && billingPath.test(path));
      changes.push({ ...row, refId: reference.refId, inScope: row.userFacing, billingPathChanged: pathChanged });
    }
  }
  if (!changes.some(row => row.userFacing)) return error("E_NO_USER_FACING_CHANGE");
  if (changes.some(row => row.dependsOn?.some(dep => !knownIds.has(dep) || dep === row.changeId))) return error("E_INPUT_INVALID");
  const cycle = findCycle(changes.map(row => ({ candidateId: row.changeId, dependsOn: row.dependsOn })));
  if (cycle) return error("E_INPUT_INVALID");
  const fingerprint = launchFingerprint(input);
  const proofDeadline = input.mode === "readout" ? Math.min(asOf, target + dayMilliseconds - 1) : asOf;
  const facts = new Map<string, EvidenceFact>();
  for (const claim of input.evidence) {
    if (!refId(claim.evidenceId) || !refId(claim.ref) || facts.has(claim.evidenceId)) return error("E_EVIDENCE_GATE_MISMATCH");
    const artifact = read(claim.ref);
    const proof = artifact?.kind === "gate" ? artifact.evidence : undefined;
    const time = Date.parse(claim.capturedAt);
    if (!proof || proof.evidenceId !== claim.evidenceId || proof.gateId !== claim.gateId || proof.launchFingerprint !== fingerprint
      || !Number.isFinite(time) || time > proofDeadline || Date.parse(proof.capturedAt) !== time
      || proof.changeIds?.some(id => !knownIds.has(id))) return error("E_EVIDENCE_GATE_MISMATCH");
    facts.set(proof.evidenceId, proof);
  }
  if (input.positioningRef) {
    const artifact = read(input.positioningRef);
    if (artifact?.kind === "gate" && artifact.evidence.gateId === "G-POSITIONING" && artifact.evidence.launchFingerprint === fingerprint
      && refId(artifact.evidence.evidenceId) && Date.parse(artifact.evidence.capturedAt) <= proofDeadline) {
      facts.set(artifact.evidence.evidenceId, artifact.evidence);
    }
  }
  let readout: Extract<LaunchArtifact, { kind: "readout" }> | undefined;
  if (input.mode === "readout") {
    const artifact = input.readoutRef ? read(input.readoutRef) : undefined;
    if (artifact?.kind !== "readout" || artifact.launchFingerprint !== fingerprint) return error("E_READOUT_UNREADABLE");
    const observed = Date.parse(artifact.observedAt);
    if (!Number.isFinite(observed) || observed < target + artifact.day * dayMilliseconds || observed > asOf) return error("E_READOUT_UNREADABLE");
    readout = artifact;
  }
  const holidays = context?.holidayWindows?.filter(window => input.jurisdictions.includes(window.jurisdiction)
    && Number.isFinite(day(window.start)) && Number.isFinite(day(window.end)) && window.start <= window.end) ?? [];
  return { changes, facts: [...facts.values()], target, today, holidays, fingerprint, readout };
}
