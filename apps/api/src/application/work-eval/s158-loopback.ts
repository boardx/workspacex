import { createHash } from "node:crypto";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent } from "./loopback-agents";
import { z } from "zod";
import { validateFigures, validateReconciliations, type DerivedFigure, type MetricReference, type ReconciliationPair } from "./s158-calculations";

type Row = Record<string, unknown>;
type Severity = "blocker" | "major" | "minor";
type Column = { name: string; type: string; required?: boolean; enum?: string[]; min?: number; max?: number; pattern?: string };
type DatasetInput = { datasetId: string; inlineRows?: Row[]; fileRef?: { fileId: string; versionId?: string; sheet?: string; jsonPath?: string };
  primaryKey?: string[]; columns?: Column[]; grain?: string; timeColumn?: string; timezone?: string };
type Dataset = DatasetInput & { rows: Row[] };
type Rule = { ruleId: string; layer: "schema" | "relational" | "profile" | "derivation" | "reconciliation"; severity: Severity; severitySource: "default" | "override";
  status: "pass" | "fail" | "unverifiable"; unverifiableReason?: "missing-primary-key" | "missing-contract" | "capability-denied";
  family?: "join-explosion" | "denominator-shift" | "average-of-averages" | "partial-period" | "timezone"; failureCount: number; failures: { datasetId: string; rowKey: string; column?: string; observed: string; expected: string }[];
  suggestedRemediation?: { action: "ask-owner" | "dedupe-by-key" | "re-query-at-grain" | "remap-account"; target: string; rationale: string } };
type Join = { left: string; right: string; on: string[]; declaredCardinality: "1:1" | "N:1" };
type ForeignKey = { from: { datasetId: string; columns: string[] }; to: { datasetId: string; columns: string[] }; minHitRate?: number };

const refusalCodes = new Set(["AccessDenied", "InvalidInput", "OutputInvariantViolation"]);
const policyVersion = "s158-validated-calculations-lb-2";
const sha = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const nullish = (value: unknown) => value === undefined || value === null || value === "";
const key = (row: Row, columns: string[]) => JSON.stringify(columns.map(column => row[column]));
const dateValue = z.string().date();
const datetimeValue = z.string().datetime({ offset: true });

function validates(value: unknown, column: Column): boolean {
  if (nullish(value)) return !column.required;
  switch (column.type) {
    case "integer": if (typeof value !== "number" || !Number.isInteger(value)) return false; break;
    case "decimal": if (!(typeof value === "number" && Number.isFinite(value)) && !(typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value))) return false; break;
    case "string": if (typeof value !== "string") return false; break;
    case "boolean": if (typeof value !== "boolean") return false; break;
    case "date": if (!dateValue.safeParse(value).success) return false; break;
    case "datetime": if (!datetimeValue.safeParse(value).success) return false; break;
    default: return false;
  }
  if (column.enum && (typeof value !== "string" || !column.enum.includes(value))) return false;
  if ((column.min !== undefined && !(Number(value) >= column.min)) || (column.max !== undefined && !(Number(value) <= column.max))) return false;
  return true;
}

function snapshot(dataset: Dataset) {
  const names = [...new Set(dataset.rows.flatMap(row => Object.keys(row)))].sort();
  return {
    datasetId: dataset.datasetId, sha256: sha(dataset.rows), rowCount: dataset.rows.length,
    columns: names.map(name => {
      const values = dataset.rows.map(row => row[name]).filter(value => !nullish(value));
      const types = new Set(values.map(value => typeof value));
      return { name, inferredType: types.size === 1 ? [...types][0] : types.size ? "mixed" : "unknown",
        nullRate: dataset.rows.length ? (dataset.rows.length - values.length) / dataset.rows.length : 0 };
    }),
  };
}

export function assertS158Gate(report:{gate:string;blockingRuleIds:string[]}, rules:Pick<Rule,"ruleId"|"severity"|"status">[]) {
  const blockingIds = rules.filter(rule => rule.severity === "blocker" && rule.status !== "pass").map(rule => rule.ruleId);
  if ((report.gate === "block") !== (blockingIds.length > 0) ||
    new Set(blockingIds).size !== blockingIds.length ||
    JSON.stringify([...report.blockingRuleIds].sort()) !== JSON.stringify(blockingIds.sort())) {
    throw new LoopbackRefusal("OutputInvariantViolation");
  }
}

export const s158DataValidationLoopback: LoopbackAgent = {
  policyVersion,
  refusalCodes,
  async run(input, tools) {
    const profile = (input.profile as string | undefined) ?? "analytical";
    if (!["analytical", "web-analytics", "metric-monitoring", "finance-ledger"].includes(profile)) {
      throw new Error("S158 loopback has no adapter for this validation profile");
    }
    const figures = (input.derivedFigures as DerivedFigure[] | undefined) ?? [];
    const metricRefs = (input.metricContracts as MetricReference[] | undefined) ?? [];
    const pairs = (input.reconciliationPairs as ReconciliationPair[] | undefined) ?? [];
    const tolerance = (input.tolerance as {absolute?:number;relative?:number} | undefined) ?? {};
    if (Object.values(tolerance).some(value => !Number.isFinite(value) || value < 0)) {
      throw new LoopbackRefusal("InvalidInput");
    }
    const recomputeTolerance = profile === "finance-ledger"
      ? {absolute:tolerance.absolute ?? .005,relative:0} : tolerance;
    const overrides = (input.severityOverrides as Record<string, Severity> | undefined) ?? {};
    const maxSamples = (input.maxFailureSamples as number | undefined) ?? 50;
    const datasets = new Map<string, Dataset>();
    for (const dataset of input.datasets as DatasetInput[]) {
      if (datasets.has(dataset.datasetId) || !!dataset.fileRef === Array.isArray(dataset.inlineRows)) {
        throw new LoopbackRefusal("InvalidInput");
      }
      let rows: unknown = dataset.inlineRows;
      if (dataset.fileRef) {
        const file = dataset.fileRef;
        const doc = file.versionId ? tools.read(file.fileId, file.versionId) : tools.readRef(file.fileId);
        if (!doc) throw new LoopbackRefusal("AccessDenied");
        if (file.sheet || file.jsonPath) throw new Error("S158 fixture adapter expects a pinned JSON array");
        try { rows = JSON.parse(doc.body); } catch { throw new LoopbackRefusal("InvalidInput"); }
      }
      if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
        throw new LoopbackRefusal("InvalidInput");
      }
      datasets.set(dataset.datasetId, { ...dataset, rows: rows as Row[] });
    }
    const rules: Rule[] = [];
    function recordRule(id: string, layer: Rule["layer"], severity: Severity, dataset: Dataset | undefined, failures: number[],
      detail: { column?: string; expected: string; action: NonNullable<Rule["suggestedRemediation"]>["action"] },
      unverifiableReason?: Rule["unverifiableReason"], family?: Rule["family"]) {
      const hardBlocker = id.startsWith("bridge-unbalanced:");
      const override = hardBlocker ? undefined : overrides[id];
      const resolvedSeverity = override ?? severity;
      if (failures.length && !dataset) throw new LoopbackRefusal("OutputInvariantViolation");
      rules.push({
        ruleId: id, layer, severity: resolvedSeverity, severitySource: override ? "override" : "default",
        status: unverifiableReason ? "unverifiable" : failures.length ? "fail" : "pass", failureCount: failures.length,
        failures: failures.slice(0, maxSamples).map(index => ({
          datasetId: dataset!.datasetId, rowKey: String(index + 1), ...(detail.column ? { column: detail.column } : {}),
          observed: "value outside the declared contract", expected: detail.expected,
        })),
        ...(unverifiableReason ? { unverifiableReason } : {}), ...(family ? { family } : {}),
        ...(failures.length || unverifiableReason ? { suggestedRemediation: { action: detail.action, target: dataset?.datasetId ?? id, rationale: detail.expected } } : {}),
      });
    }
    for (const dataset of datasets.values()) {
      const pk = dataset.primaryKey;
      const seen = new Set<string>();
      const invalid = pk?.length ? dataset.rows.flatMap((row, index) => {
        const joinKey = key(row, pk);
        const repeated = seen.has(joinKey);
        seen.add(joinKey);
        return repeated || pk.some(column => nullish(row[column])) ? [index] : [];
      }) : [];
      recordRule(`pk.unique:${dataset.datasetId}`, "relational", "major", dataset, invalid,
        { expected: "Declared non-null unique key.", action: pk?.length ? "dedupe-by-key" : "ask-owner" }, pk?.length ? undefined : "missing-primary-key");
      for (const column of dataset.columns ?? []) {
        const failures = dataset.rows.flatMap((row, index) => validates(row[column.name], column) ? [] : [index]);
        recordRule(`schema.column:${dataset.datasetId}.${column.name}`, "schema", "major", dataset, failures,
          { column: column.name, expected: "Value matches declared type and constraints.", action: "ask-owner" });
        if (column.pattern) recordRule(`schema.pattern:${dataset.datasetId}.${column.name}`, "schema", "blocker", dataset, [],
          { column: column.name, expected: "Pattern evaluation requires the validation sandbox.", action: "ask-owner" }, "missing-contract");
      }
      if (profile === "web-analytics") {
        const failures = dataset.rows.flatMap((row, index) => typeof row.clicks === "number" && typeof row.impressions === "number" && row.clicks > row.impressions ? [index] : []);
        recordRule(`web.clicks-impressions:${dataset.datasetId}`, "profile", "major", dataset, failures,
          { expected: "Clicks do not exceed impressions.", action: "ask-owner" });
      }
    }
    for (const join of (input.joins as Join[] | undefined) ?? []) {
      const left = datasets.get(join.left);
      const right = datasets.get(join.right);
      if (!left || !right || !join.on.length) throw new LoopbackRefusal("InvalidInput");
      const rightCounts = new Map<string, number>();
      for (const row of right.rows) {
        if (join.on.some(column => nullish(row[column]))) continue;
        const k = key(row, join.on);
        rightCounts.set(k, (rightCounts.get(k) ?? 0) + 1);
      }
      const seen = new Set<string>();
      const failures = left.rows.flatMap((row, index) => {
        if (join.on.some(column => nullish(row[column]))) return [];
        const k = key(row, join.on);
        const repeated = seen.has(k);
        seen.add(k);
        return (rightCounts.get(k) ?? 0) > 1 || (join.declaredCardinality === "1:1" && repeated) ? [index] : [];
      });
      recordRule(`join.cardinality:${join.left}*${join.right}`, "relational", "blocker", left, failures,
        { expected: "Join preserves the declared cardinality.", action: "re-query-at-grain" }, undefined, "join-explosion");
    }
    for (const fk of (input.foreignKeys as ForeignKey[] | undefined) ?? []) {
      const from = datasets.get(fk.from.datasetId);
      const to = datasets.get(fk.to.datasetId);
      if (!from || !to || !fk.from.columns.length || fk.from.columns.length !== fk.to.columns.length) throw new LoopbackRefusal("InvalidInput");
      const targets = new Set(to.rows.filter(row => fk.to.columns.every(col => !nullish(row[col]))).map(row => key(row, fk.to.columns)));
      const eligible = from.rows.flatMap((row, index) => fk.from.columns.every(col => !nullish(row[col])) ? [index] : []);
      const orphanIndexes = eligible.filter(index => !targets.has(key(from.rows[index]!, fk.from.columns)));
      const rate = eligible.length ? 1 - orphanIndexes.length / eligible.length : 1;
      recordRule(`fk.hit-rate:${from.datasetId}*${to.datasetId}`, "relational", "major", from,
        rate < (fk.minHitRate ?? 1) ? orphanIndexes : [], { expected: "Foreign key hit rate meets the minimum.", action: "ask-owner" });
    }
    const calculated = validateFigures(figures, metricRefs, datasets, tools, recomputeTolerance);
    for (const {rule} of calculated.results) {
      recordRule(rule.ruleId, "derivation", rule.unverifiableReason || rule.family === "average-of-averages" ? "blocker" : "major",
        rule.datasetId ? datasets.get(rule.datasetId) : undefined, rule.indexes ?? [],
        {expected:rule.expected,action:"re-query-at-grain"}, rule.unverifiableReason, rule.family);
    }
    const bridges = validateReconciliations(pairs, datasets);
    for (const {checks} of bridges) for (const rule of checks) {
      recordRule(rule.ruleId, "reconciliation", rule.ruleId.startsWith("bridge-unbalanced:") ? "blocker" : "major",
        rule.datasetId ? datasets.get(rule.datasetId) : undefined, rule.indexes ?? [],
        {expected:rule.expected,action:"remap-account"},rule.unverifiableReason);
    }
    if (profile === "finance-ledger" && !pairs.length && !figures.length) {
      recordRule("finance.contract", "profile", "blocker", undefined, [],
        {expected:"A reconciliation or independent finance metric contract is required for this profile.",action:"ask-owner"}, "missing-contract");
    }
    const unresolved = rules.filter(rule => rule.status !== "pass");
    const blockingRuleIds = unresolved.filter(rule => rule.severity === "blocker").map(rule => rule.ruleId);
    const major = unresolved.filter(rule => rule.severity === "major");
    const gate = blockingRuleIds.length ? "block" : major.length ? "pass-with-caveats" : "pass";
    assertS158Gate({ gate, blockingRuleIds }, rules);
    return {
      profile, profileSource: input.profile ? "input" : "fallback", snapshots: [...datasets.values()].map(snapshot), rules,
      recomputations: calculated.results.map(entry => entry.recomputation),
      reconciliations: bridges.flatMap(entry => entry.reconciliation ? [entry.reconciliation] : []), gate, blockingRuleIds,
      requiredCaveats: gate === "pass-with-caveats" ? major.map(rule => ({ ruleId: rule.ruleId, text: rule.suggestedRemediation!.rationale })) : [],
      ruleSetDigest: sha([policyVersion, profile, [...datasets.values()].map(({datasetId,primaryKey,columns,grain,timeColumn,timezone}) =>
        ({datasetId,primaryKey,columns,grain,timeColumn,timezone})), input.joins ?? [], input.foreignKeys ?? [],
        figures.map(({ figureId, unit, definition }) => ({figureId,unit,definition})), calculated.planDigests, pairs, recomputeTolerance,
        Object.entries(overrides).sort()]),
    };
  },
};
