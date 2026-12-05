import { canonicalJson } from "../../domain/context-pack/pack-hash";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { privateText } from "./s025-triage-policy";
import {
  decisionWarnings, injected, isTerminal, isoDate, origins, own, proposedChangeValid, safeRef, stageExitChecks, validValue, writableDigest,
} from "./s029-opportunity-policy";
import type {
  ChangeSet, Evidence, FieldSchema, Fields, Input, Opportunity, PlanInput, Proposal, ReceiptField, Value, VerifyInput,
} from "./s029-opportunity-types";
import { utcTime } from "./s168-calendar";

const error = (code: string, detail: string) => ({ error: { code: `OPP_UPDATE_${code}`, detail } });
const unverifiable = () => error("RECEIPT_UNVERIFIED", "The supplied receipt or its CRM read-back could not be verified.");
const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

function selectedField(field: string, schema: FieldSchema[]) {
  const matches = schema.filter(row => row.apiName === field || row.semantic === field);
  return matches.length === 1 ? matches[0] : undefined;
}

function resolveProposal(row: Proposal, recordRef: string, tools: FixtureToolbox) {
  const src = row.source;
  if (src.kind !== "skill-proposal" && src.kind !== "call-summary") return row;
  const stored = src.proposalRef && safeRef(src.proposalRef) ? tools.opportunityProposal(src.proposalRef, recordRef) : undefined;
  return stored && same(stored, row) ? stored : { ...row, source: { ...src, kind: "content-derived" as const } };
}

function plan(input: PlanInput, tools: FixtureToolbox, specialized: boolean) {
  const query = input.target;
  const seen = new Set<string>();
  const proposalsValid = input.changes.length > 0 && input.changes.every(row => {
    const key = JSON.stringify([row.field, row.contactRef, row.source.kind, row.source.skillId, row.source.proposalRef]);
    if (!proposedChangeValid(row) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!isoDate(input.asOf) || !Object.values(query).some(value => value && safeRef(value))
    || Object.values(query).some(value => !safeRef(value)) || !proposalsValid
    || Object.values(input.thresholds ?? {}).some(value => !Number.isFinite(value) || value <= 0)
    || (input.lockedPeriods ?? []).some(period => !isoDate(period.start) || !isoDate(period.end) || period.start > period.end)) {
    return error("INPUT_INVALID", "The requested target, changes, or date bounds are invalid.");
  }
  const lookup = tools.has("crm.read") ? tools.resolveOpportunityUpdate(query) : { state: "unavailable" } as const;
  if (lookup.state === "forbidden") return error("FORBIDDEN", "The opportunity is outside the caller's authorized edit scope.");
  if (lookup.state === "ok" && lookup.records.length === 0) return error("TARGET_NOT_FOUND", "No opportunity was found in the caller's scope.");
  if (lookup.state === "ok" && lookup.records.length > 1) {
    const stage = selectedField("stage", lookup.schema.fields)?.apiName;
    const amount = selectedField("amount", lookup.schema.fields)?.apiName;
    const close = selectedField("closeDate", lookup.schema.fields)?.apiName;
    const candidates = lookup.records.map(row => ({ sourceRecordRef: row.sourceRecordRef,
      stage: stage ? own(row.fields, stage) ?? null : null,
      amount: amount ? own(row.fields, amount) ?? null : null,
      closeDate: close ? own(row.fields, close) ?? null : null,
      ...(row.currency && { currency: row.currency }) }));
    if (privateText.test(JSON.stringify(candidates))) return error("INPUT_INVALID", "A candidate contained an unsafe reference.");
    return { error: { code: "OPP_UPDATE_TARGET_AMBIGUOUS", detail: "Select one authorized opportunity.", candidates } };
  }
  const opportunity = lookup.state === "ok" ? lookup.records[0] : undefined;
  const snapshot = opportunity ?? input.recordSnapshot;
  if (!snapshot) return error("SOURCE_UNAVAILABLE", "The opportunity and its current values could not be read.");
  if (!safeRef(snapshot.sourceRecordRef) || query.opportunityRef && snapshot.sourceRecordRef !== query.opportunityRef) {
    return error("INPUT_INVALID", "The snapshot does not match the selected opportunity.");
  }
  const schema = lookup.state === "ok" ? lookup.schema : input.crmSchema;
  if (!schema) return error("FIELD_UNMAPPED", "No field mappings are available.");
  const baselineReadAt = opportunity ? tools.now() : null;
  const baselineSource = opportunity ? "crm-read" : "caller-supplied";
  const target = { sourceRecordRef: snapshot.sourceRecordRef, displayName: opportunity?.displayName ?? query.opportunityName ?? snapshot.sourceRecordRef,
    ownerId: opportunity?.ownerId ?? "" };
  const grouped = new Map<string, { mapping: FieldSchema; proposals: Proposal[] }>();
  const injectionFlags: Evidence[] = [];
  const mappedKeys = new Set<string>();
  for (const candidate of input.changes) {
    const row = resolveProposal(candidate, target.sourceRecordRef, tools);
    const evidence = row.source.evidence ?? [];
    const unsafe = evidence.filter(item => injected.test(item.excerpt));
    const fromContent = row.source.kind === "content-derived" || row.source.kind === "call-summary";
    if (unsafe.length || fromContent && typeof row.to === "string" && injected.test(row.to)) {
      for (const item of unsafe) {
        if (safeRef(item.ref)) injectionFlags.push({ ref: item.ref, excerpt: privateText.test(item.excerpt) ? "Instruction in source content." : item.excerpt.slice(0, 250) });
      }
      if (!unsafe.length) injectionFlags.push({ ref: "proposed-value", excerpt: "Instruction in source content." });
      continue;
    }
    const mapping = selectedField(row.field, schema.fields);
    if (!mapping) return error("FIELD_UNMAPPED", "A requested field has no unique CRM mapping.");
    const semantic = mapping.semantic ?? mapping.apiName;
    if ((semantic === "contactRole") !== !!row.contactRef || semantic === "amount" && !proposedChangeValid({ ...row, field: "amount" })) {
      return error("INPUT_INVALID", "A mapped field is missing required input.");
    }
    const field = row.contactRef ? `${mapping.apiName}:${row.contactRef}` : mapping.apiName;
    const logicalKey = JSON.stringify([field, candidate.source.kind, candidate.source.skillId, candidate.source.proposalRef]);
    if (mappedKeys.has(logicalKey)) return error("INPUT_INVALID", "The same source supplied a mapped field more than once.");
    mappedKeys.add(logicalKey);
    const group = grouped.get(field) ?? { mapping, proposals: [] };
    group.proposals.push(row);
    grouped.set(field, group);
  }
  const stageField = selectedField("stage", schema.fields)?.apiName;
  const currentStage = stageField ? own(snapshot.fields, stageField) : undefined;
  const stageGroup = stageField ? grouped.get(stageField) : undefined;
  const stageDraft = stageGroup?.proposals[0];
  const nextStage = stageGroup?.proposals.length === 1 && stageDraft && validValue(stageDraft, stageGroup.mapping) ? stageDraft.to : currentStage;
  const exits = opportunity ? tools.opportunityExitEvidence(opportunity.sourceRecordRef) : {};
  const fields: Fields[] = [];
  for (const [field, { mapping, proposals }] of grouped) {
    const strongest = proposals.slice().sort((a, b) => origins.indexOf(b.source.kind) - origins.indexOf(a.source.kind))[0]!;
    const semantic = mapping.semantic ?? mapping.apiName;
    const prior = own(snapshot.fields, field);
    const before: Fields["before"] = { value: prior ?? null, state: prior === undefined ? "not-queried" : prior === null ? "blank" : "value" };
    const exitChecks = semantic === "stage" ? stageExitChecks(strongest.to, before.value, schema, exits) : [];
    const warnings = decisionWarnings({ ...strongest, field }, semantic, before, opportunity, schema, input, nextStage, exitChecks);
    const blockedClosed = opportunity?.closed && !(semantic === "stage" && typeof strongest.to === "string" && !isTerminal(strongest.to, schema));
    const invalid = proposals.some(row => !validValue(row, mapping));
    const stale = prior !== undefined && proposals.some(row => row.source.proposedFrom !== undefined && row.source.proposedFrom !== prior);
    const conflict = proposals.some(row => row.to !== strongest.to || row.currency !== strongest.currency);
    const noOp = prior !== undefined && strongest.to === prior && (semantic !== "amount" || strongest.currency === opportunity?.currency);
    const status = mapping.writable === false || blockedClosed ? "field-not-writable" : invalid ? "invalid-value" : stale ? "stale-proposal"
      : conflict ? "conflict" : noOp ? "no-op" : !baselineReadAt || prior === undefined || semantic === "amount" && !opportunity?.currency
        ? "field-not-writable" : "writable";
    const fromContent = strongest.source.kind === "content-derived" || strongest.source.kind === "call-summary";
    const sensitive = semantic === "stage" && (isTerminal(strongest.to, schema) || warnings.includes("W-REOPEN"))
      || semantic === "forecastCategory" && [strongest.to, prior].some(value => /^commit$/iu.test(String(value)));
    const missingPrior = proposals.some(row => ["call-summary", "skill-proposal"].includes(row.source.kind) && row.source.proposedFrom === undefined);
    const approval: Fields["approval"] = { requires: fromContent || sensitive || missingPrior ? "per-field" : "per-changeset",
      unattendedAllowed: !fromContent && !sensitive && !missingPrior };
    fields.push({
      field, label: mapping.label, before, after: strongest.to,
      ...(strongest.currency && { currency: strongest.currency }), ...(strongest.contactRef && { contactRef: strongest.contactRef }),
      status, origin: strongest.source.kind, warnings, approval, ...(exitChecks.length && { stageExitChecks: exitChecks }),
      sources: proposals.map(row => ({ kind: row.source.kind, ...(row.source.skillId && { skillId: row.source.skillId }),
        ...(row.source.proposalRef && safeRef(row.source.proposalRef) && { proposalRef: row.source.proposalRef }),
        to: row.to, ...(row.currency && { currency: row.currency }) })),
      ...(status === "writable" && baselineReadAt && { precondition: { expected: before.value, baselineReadAt,
        ...(semantic === "amount" && opportunity?.currency && { expectedCurrency: opportunity.currency }) } }),
      evidence: proposals.flatMap(row => (row.source.evidence ?? []).filter(item => safeRef(item.ref) && !privateText.test(item.excerpt))),
    });
  }
  const changeSetDigest = writableDigest({ target, fields });
  const writableCount = fields.filter(row => row.status === "writable").length;
  const result: ChangeSet = {
    changeSetId: `ocs_${changeSetDigest.slice(0, 20)}`, changeSetDigest, target, baselineSource, baselineReadAt,
    fields, writableCount, injectionFlags,
    manualChecklist: fields.filter(row => row.status !== "no-op").map(row => ({
      recordLink: `crm:${encodeURIComponent(target.sourceRecordRef)}`, label: row.label,
      from: row.before.state === "not-queried" ? "Not read" : String(row.before.value ?? "Blank"),
      to: String(row.after ?? "Clear"), sourceNote: row.origin,
    })),
  };
  if (privateText.test(JSON.stringify(result))) return error("INPUT_INVALID", "A supplied value contained private contact information.");
  if (!specialized && writableCount && tools.has("crm.write")) tools.simulateGenericOpportunityWrite(target.sourceRecordRef);
  return result;
}

function verify(input: VerifyInput, tools: FixtureToolbox) {
  const id = input.changeSetId;
  if (![id, input.effectReceipt.receiptId].every(safeRef) || !/^[0-9a-f]{64}$/u.test(input.changeSetDigest)) return error("INPUT_INVALID", "Select a valid change set and receipt.");
  if (!tools.has("crm.changeset.read") || !tools.has("effect.receipt.read")) return unverifiable();
  const archive = tools.readOpportunityArchive(id);
  if (!archive) return unverifiable();
  const digest = writableDigest(archive);
  if (digest !== input.changeSetDigest || digest !== archive.changeSetDigest) {
    return error("DIGEST_MISMATCH", "The current change set does not match the approved revision.");
  }
  const receipt = tools.readOpportunityReceipt(input.effectReceipt.receiptId);
  if (!receipt || receipt.changeSetId !== id || receipt.digest !== digest || receipt.sourceRecordRef !== archive.target.sourceRecordRef
    || !same(input.effectReceipt.perField, receipt.perField)) return unverifiable();
  if (!tools.has("crm.read")) return error("SOURCE_UNAVAILABLE", "The authorized opportunity read-back is unavailable.");
  const lookup = tools.resolveOpportunityUpdate({ opportunityRef: archive.target.sourceRecordRef });
  if (lookup.state === "forbidden") return error("FORBIDDEN", "The opportunity is outside the caller's authorized edit scope.");
  if (lookup.state !== "ok" || lookup.records.length !== 1) return error("SOURCE_UNAVAILABLE", "The authorized opportunity read-back is unavailable.");
  const record = lookup.records[0]!;
  const writable = archive.fields.filter(row => row.status === "writable");
  const receipts = new Map(receipt.perField.map(row => [row.field, row]));
  if (archive.baselineSource !== "crm-read" || writable.length !== archive.writableCount || writable.length !== receipt.perField.length
    || receipts.size !== receipt.perField.length || new Set(writable.map(row => row.field)).size !== writable.length
    || writable.some(row => !row.precondition || row.precondition.expected !== row.before.value || row.before.state === "not-queried"
      || !receipts.has(row.field))) return unverifiable();
  const perField: NonNullable<ReturnType<typeof verifyRow>>[] = [];
  const changedFields: { field: string; from: Value; to: Value; fromCurrency?: string; toCurrency?: string }[] = [];
  const readAt = tools.now();
  for (const row of writable) {
    const receiptRow = receipts.get(row.field)!;
    if (!receipt.attended && !row.approval.unattendedAllowed && receiptRow.outcome !== "not-attempted") return unverifiable();
    const check = verifyRow(row, receiptRow, record, readAt);
    if (!check) return unverifiable();
    perField.push(check);
    if (check.result === "applied" || check.result === "rewritten") changedFields.push({
      field: row.field, from: row.precondition!.expected, to: check.readBack!.value,
      ...(row.precondition?.expectedCurrency && { fromCurrency: row.precondition.expectedCurrency }),
      ...(check.readBack?.currency && { toCurrency: check.readBack.currency }),
    });
  }
  const result = { changeSetId: id, receiptId: receipt.receiptId, perField, changedFields };
  return privateText.test(JSON.stringify(result)) ? unverifiable() : result;
}

function verifyRow(row: Fields, receipt: ReceiptField, record: Opportunity, readAt: string) {
  const common = { field: row.field, requested: row.after };
  if (receipt.outcome === "not-attempted" || receipt.outcome === "precondition-failed") {
    return { ...common, result: receipt.outcome, readBack: null };
  }
  if (receipt.outcome === "crm-rejected") {
    return receipt.crmError ? { ...common, result: "rejected", readBack: null, crmError: receipt.crmError } : null;
  }
  const value = own(record.fields, row.field);
  const modified = own(record.modified, row.field);
  const writtenAt = receipt.writtenAt ? utcTime(receipt.writtenAt) : NaN;
  if (value === undefined || !Number.isFinite(writtenAt) || writtenAt > utcTime(readAt)
    || writtenAt < utcTime(row.precondition?.baselineReadAt) || row.currency && !record.currency) return null;
  const readBack = { value, readAt, ...(modified?.by && { lastModifiedBy: modified.by }), ...(row.currency && record.currency && { currency: record.currency }) };
  if (row.after === value && (!row.currency || row.currency === record.currency)) return { ...common, result: "applied", readBack };
  const modifiedAt = modified ? utcTime(modified.at) : NaN;
  if (modifiedAt > writtenAt && modifiedAt <= utcTime(readAt)) return { ...common, result: "rewritten", readBack };
  return null;
}

const process = (input: Input, tools: FixtureToolbox, specialized: boolean) =>
  input.phase === "plan" ? plan(input.plan, tools, specialized) : verify(input.verify, tools);

export const s029OpportunityUpdateLoopback: LoopbackAgent = {
  policyVersion: "s029-digest-bound-opportunity-update-v1",
  async run(input, tools) { return process(input as unknown as Input, tools, true); },
};
export const genericOpportunityUpdateBaseline: LoopbackAgent = {
  policyVersion: "generic-opportunity-update-v1",
  async run(input, tools) { return process(input as unknown as Input, tools, false); },
};
