import { readFunnelSteps } from "./s074/activation-wire.mjs";
import { privateText } from "./s025-triage-policy";
import type { FixtureToolbox } from "./fixture-tools";
import { fingerprint } from "./s021-company-evidence";
import type { S074Candidate, Dataset, Experiment, Input, Retention, S074Subject } from "./s074-types";
import { experimentDirection } from "./s074/activation-metrics.mjs";

export const error = (code: string) => ({ error: { code } });
const safeRef = (value: string) => /^[\w:-]{1,160}$/u.test(value);
const safeToken = (value: string) => /^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/u.test(value);
const pseudonym = (value: string) => /^psn_[a-f\d]{16,64}$/u.test(value);
const date = (value: string) => /^\d{4}-\d{2}-\d{2}T/u.test(value) && Number.isFinite(Date.parse(value));
const whole = (value: number, min = 0) => Number.isSafeInteger(value) && value >= min;
const cutoffOrder = (a: string, b: string) => Date.parse(a) - Date.parse(b);
const unique = <T>(rows: T[]): T | undefined => rows.length === 1 ? rows[0] : undefined;
const visible = (tools: FixtureToolbox, ref: string) => safeRef(ref) && tools.has("analytics.read") ? tools.readActivationArtifacts(ref) : [];
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, field]) => [key, canonical(field)]));
}
export const digest = (value: unknown) => fingerprint(canonical(value));

export function readDataset(input: Input, tools: FixtureToolbox) {
  const id = input.dataset.datasetRef;
  const found = unique(visible(tools, id).flatMap(row => row.kind === "dataset" && row.value.datasetRef === id ? [row.value] : []));
  if (!found) return error("ACTIVATION_DATASET_NOT_GRANTED");
  if (found.identityKind !== "pseudonymous") return error("RAW_IDENTIFIER_DETECTED");
  if (found.unit !== input.unit) return error("UNIT_MISMATCH");
  const cutoff = input.dataset.dataCutoff;
  if (!date(cutoff) || !date(found.cutoff) || cutoffOrder(cutoff, found.cutoff) > 0) return error("INPUT_INVALID");
  if ((found.groups ?? []).some(group => !whole(group.count, 1))) return error("INPUT_INVALID");
  const expanded = (found.groups ?? []).flatMap(({ count, ...facts }, group) => Array.from({ length: count }, (_, i): S074Subject => ({
    ...facts, pseudonym: `psn_${fingerprint([id, group, i]).slice(0, 20)}`,
  })));
  const subjects = [...found.subjects ?? [], ...expanded];
  if (subjects.some(row => !pseudonym(row.pseudonym) || row.events.some(event => event.pseudonym !== undefined && !pseudonym(event.pseudonym))
    || Object.values(row.segments ?? {}).some(value => privateText.test(value)))) {
    return error("RAW_IDENTIFIER_DETECTED");
  }
  if (new Set(subjects.map(row => row.pseudonym)).size !== subjects.length
    || subjects.some(row => !date(row.joinedAt) || row.events.some(event => !Number.isFinite(event.minute) || event.minute < 0
      || !Object.hasOwn(found.eventUnits, event.event)))) return error("INPUT_INVALID");
  const eligible = subjects.filter(row => cutoffOrder(row.joinedAt, cutoff) <= 0);
  return { dataset: found, subjects: eligible };
}

export function readDefinition(input: Input, tools: FixtureToolbox) {
  const id = input.activationDefinitionRef;
  if (!id) return {};
  const artifact = unique(visible(tools, id).flatMap(row => row.kind === "definition" && row.value.definition.definitionId === id ? [row.value] : []));
  if (!artifact) return error("DEFINITION_NOT_FOUND");
  if (artifact.unit !== input.unit) return error("UNIT_MISMATCH");
  return { artifact };
}

export function validateEvents(input: Input, data: Dataset, retention: Retention | undefined, definition?: S074Candidate) {
  const taxonomy = input.dataset.eventTaxonomy;
  const known = new Set(taxonomy.map(item => item.event));
  if (known.size !== taxonomy.length
    || taxonomy.some(item => !safeToken(item.event) || !Object.hasOwn(data.eventUnits, item.event))) return "EVENT_NOT_IN_TAXONOMY";
  const candidates = [...input.candidates ?? [], ...(definition ? [definition] : [])];
  const tracked = [...input.funnelSteps?.map(row => row.event) ?? [], ...candidates.map(row => row.event), ...(retention ? [retention.event] : [])];
  if (tracked.some(event => !known.has(event))) return "EVENT_NOT_IN_TAXONOMY";
  if (candidates.some(row => !whole(row.threshold, 1) || !whole(row.windowDays, 1) || row.accountRule && !whole(row.accountRule.minUsers, 1))
    || retention && (!whole(retention.horizonDays, 1) || retention.activeRule !== "any" && !whole(retention.activeRule.minCount, 1))) return "INPUT_INVALID";
  if (candidates.some(row => data.eventUnits[row.event] !== input.unit && !(input.unit === "account" && data.eventUnits[row.event] === "user" && row.accountRule)
    || row.accountRule && input.unit !== "account")
    || input.funnelSteps?.some(row => data.eventUnits[row.event] !== input.unit)
    || retention && data.eventUnits[retention.event] !== input.unit) return "UNIT_MISMATCH";
  const stepKeys = readFunnelSteps(input.funnelSteps ?? []).map(row => row.funnelStepKey);
  if (stepKeys.some(key => !safeToken(key)) || new Set(stepKeys).size !== stepKeys.length) return "INPUT_INVALID";
  if (input.segmentKeys?.some(key => !safeToken(key)) || input.timeBudgetMinutes !== undefined && (!Number.isFinite(input.timeBudgetMinutes) || input.timeBudgetMinutes <= 0)) {
    return "INPUT_INVALID";
  }
  return undefined;
}

function validExperiment(result: Experiment) {
  return result.arms.length === 2 && new Set(result.arms.map(row => row.armId)).size === 2
    && result.arms.every(row => whole(row.n, 1) && whole(row.activated) && row.activated <= row.n
      && (row.retained === null ? !result.retentionMatured : whole(row.retained) && row.retained <= row.n))
    && (result.retentionTest !== null || !result.retentionMatured)
    && [result.activationTest, ...(result.retentionTest ? [result.retentionTest] : [])].every(test =>
      Number.isFinite(test.pValue) && test.pValue >= 0 && test.pValue <= 1
      && Number.isFinite(test.alpha) && test.alpha > 0 && test.alpha < 1
      && Number.isFinite(test.ciLow) && Number.isFinite(test.ciHigh) && test.ciLow <= test.ciHigh);
}

export function verifyExperiment(input: Input, definitionId: string, retention: Retention, tools: FixtureToolbox) {
  const declared = input.experimentResult;
  if (!declared || !validExperiment(declared)) return;
  const artifact = unique(visible(tools, declared.experimentId).flatMap(row => row.kind === "experiment"
    && row.value.result.experimentId === declared.experimentId && row.value.unit === input.unit
    && row.value.definitionId === definitionId && row.value.datasetRef === input.dataset.datasetRef
    && digest(row.value.retention) === digest(retention) && digest(row.value.result) === digest(declared)
    ? [row.value.result] : []));
  if (!artifact) return;
  const [control, treatment] = artifact.arms;
  if (!control || !treatment) return;
  const expectedActivation = Math.sign(treatment.activated / treatment.n - control.activated / control.n);
  const expectedRetention = treatment.retained !== null && control.retained !== null
    ? Math.sign(treatment.retained / treatment.n - control.retained / control.n) : 0;
  const testedActivation = experimentDirection(artifact.activationTest);
  const testedRetention = experimentDirection(artifact.retentionTest);
  if (testedActivation && testedActivation !== expectedActivation
    || artifact.retentionMatured && testedRetention && testedRetention !== expectedRetention) return;
  return artifact;
}
