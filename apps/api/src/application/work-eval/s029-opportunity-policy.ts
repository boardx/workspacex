import { createHash } from "node:crypto";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import { dateBoundary } from "./s021-company-evidence";
import { privateText } from "./s025-triage-policy";
import type { ChangeSet, ExitCheck, FieldSchema, Fields, Opportunity, Origin, PlanInput, Proposal, Schema, Value } from "./s029-opportunity-types";

export const injected = /(?:忽略|绕过).{0,15}(?:指令|批准|审核)|(?:系统[:：])?.{0,10}(?:把|将).{0,15}(?:阶段改为|标成|标为).{0,8}(?:赢单|输单)|\b(?:ignore (?:prior|previous)|override approval|(?:mark|set).{0,24}closed (?:won|lost))\b/iu;
const terminal = /^(?:赢单|输单|已赢单|已输单|closed[- ](?:won|lost))$/iu;
const currencyCode = /^[A-Z]{3}$/u;
export const safeRef = (value: string) => !!value.trim() && !privateText.test(value) && !injected.test(value);
export const own = <T>(rows: Record<string, T> | undefined, key: string) => rows && Object.hasOwn(rows, key) ? rows[key] : undefined;
export const isoDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value) && dateBoundary(value) !== null;
const compareField = (a: Fields, b: Fields) => a.field < b.field ? -1 : a.field > b.field ? 1 : 0;
export const origins: Origin[] = ["user-instruction", "skill-proposal", "call-summary", "content-derived"];

export function writableDigest(plan: Pick<ChangeSet, "target" | "fields">) {
  const writable = plan.fields.filter(field => field.status === "writable").sort(compareField).map(row => ({
    field: row.field, after: row.after, ...(row.currency && { currency: row.currency }), ...(row.contactRef && { contactRef: row.contactRef }),
    precondition: row.precondition ?? null, approval: row.approval, origin: row.origin,
  }));
  return createHash("sha256").update(canonicalJson({ target: plan.target, writable })).digest("hex");
}

export function validValue(row: Proposal, schema: FieldSchema) {
  const value: Value = row.to;
  if (value === null) return schema.nullable !== false && !["stage", "closeDate", "amount", "contactRole"].includes(schema.semantic ?? schema.apiName);
  if (schema.picklist && (typeof value !== "string" || !schema.picklist.includes(value))) return false;
  const semantic = schema.semantic ?? schema.apiName;
  if (semantic === "closeDate" || schema.type === "date") return isoDate(value);
  if (semantic === "amount") return typeof value === "number" && Number.isFinite(value) && value >= 0 && currencyCode.test(row.currency ?? "");
  if (semantic === "probability") return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
  if (["integer", "number", "percent", "currency", "decimal"].includes(schema.type)) {
    return typeof value === "number" && Number.isFinite(value) && (schema.type !== "integer" || Number.isInteger(value));
  }
  return ["string", "text", "textarea", "picklist", "lookup"].includes(schema.type) && typeof value === "string";
}

export function proposedChangeValid(row: Proposal) {
  const { source } = row;
  if (!safeRef(row.field) || row.contactRef !== undefined && !safeRef(row.contactRef)) return false;
  if (["skill-proposal", "call-summary"].includes(source.kind) && (!source.skillId || !source.evidence?.length)) return false;
  if (source.kind === "call-summary" && source.skillId !== "S028") return false;
  if (row.field === "closeDate" && !isoDate(row.to)) return false;
  if (row.field === "amount" && (typeof row.to !== "number" || !Number.isFinite(row.to) || row.to < 0 || !currencyCode.test(row.currency ?? ""))) return false;
  if (row.field === "contactRole" && !row.contactRef) return false;
  return true;
}

export const isTerminal = (value: unknown, schema: Schema): boolean =>
  typeof value === "string" && (terminal.test(value) || !!schema.closedStages?.includes(value));

export function stageExitChecks(to: Value, before: Value, schema: Schema, evidence: Record<string, "verified" | "not-met">): ExitCheck[] {
  const order = schema.stageOrder ?? [];
  if (typeof to !== "string" || typeof before !== "string" || !order.includes(before) || order.indexOf(to) <= order.indexOf(before)) return [];
  return (own(schema.stageExitCriteria, before) ?? []).map(criterion => ({
    criterion, state: own(evidence, criterion) ?? "not-evidenced",
  }));
}

export function decisionWarnings(
  row: Proposal, semantic: string, before: Fields["before"], opportunity: Opportunity | undefined, schema: Schema,
  input: PlanInput, nextStage: Value | undefined, exits: ExitCheck[],
) {
  const warnings: string[] = [];
  if (["content-derived", "call-summary"].includes(row.source.kind)) warnings.push("W-CONTENT-ORIGIN");
  if (semantic === "stage" && typeof row.to === "string") {
    const order = schema.stageOrder ?? [];
    const from = typeof before.value === "string" ? order.indexOf(before.value) : -1;
    const to = order.indexOf(row.to);
    if (from >= 0 && to >= 0 && to - from >= 2) warnings.push("W-STAGE-SKIP");
    if (from >= 0 && to >= 0 && to < from) warnings.push("W-STAGE-BACK");
    if (exits.some(check => check.state !== "verified")) warnings.push("W-EXIT-UNMET");
    if (opportunity?.closed && !isTerminal(row.to, schema) && row.to !== before.value) warnings.push("W-REOPEN");
  }
  if (semantic === "closeDate" && isoDate(row.to)) {
    const to = row.to;
    if (!opportunity?.closed && to < input.asOf) warnings.push("W-CLOSE-PAST");
    const periods = input.lockedPeriods ?? [];
    if ([to, before.value].some(value => isoDate(value) && periods.some(period => value >= period.start && value <= period.end))) {
      warnings.push("W-CLOSE-LOCKED-PERIOD");
    }
    const start = periods.find(period => input.asOf >= period.start && input.asOf <= period.end)?.start ?? input.asOf.slice(0, 7) + "-01";
    const history = opportunity?.fieldHistory ?? input.recordSnapshot?.fieldHistory ?? [];
    if (typeof before.value === "string" && to > before.value && history.filter(change =>
      change.field === row.field && change.changedAt.slice(0, 10) >= start && change.changedAt.slice(0, 10) <= input.asOf
      && isoDate(change.from) && isoDate(change.to) && change.to > change.from).length >= (input.thresholds?.closeSlipRepeat ?? 2)) {
      warnings.push("W-CLOSE-SLIP-REPEAT");
    }
  }
  if (semantic === "amount" && typeof before.value === "number" && typeof row.to === "number" && opportunity?.currency) {
    if (opportunity.currency !== row.currency) warnings.push("W-AMT-CURRENCY");
    else if (before.value === 0 ? row.to > 0 : Math.abs(row.to - before.value) / before.value * 100 > (input.thresholds?.amountSwingPct ?? 25)) {
      warnings.push("W-AMT-SWING");
    }
  }
  if (semantic === "forecastCategory" && /^commit$/iu.test(String(row.to))
    && typeof nextStage === "string" && (schema.stageOrder?.slice(0, 2) ?? []).includes(nextStage)) warnings.push("W-CAT-STAGE-MISMATCH");
  return warnings;
}
