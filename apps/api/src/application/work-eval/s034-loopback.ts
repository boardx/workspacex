import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { isoDate, own, safeRef } from "./s029-opportunity-policy";
import { daysBetween } from "./s030-review-policy";
import { columnMap, containsContact, dateOnly, duplicateClusters, instruction, normalizeKey, type Semantic } from "./s034-hygiene-policy";
import type { Finding, Input, RecordRow, Scope, Skip, Value } from "./s034-hygiene-types";

const error = (code: string, detail: string, fields?: string[]) => ({ error: { code: `HYGIENE_${code}`, detail, ...(fields && { fields }) } });
const unique = (values: string[]) => new Set(values).size === values.length;
const blank = (value: Value | undefined) => value === null || typeof value === "string" && !value.trim();
const closedStage = /^(?:closed[ -]?(?:won|lost)|won|lost|赢单|输单|已赢单|已输单)$/iu;
const early = /^(?:初步接洽|初访|线索|qualification|prospecting|discovery)$/iu;
const personalField = /email|phone|mobile|contact|consent|邮箱|手机|联系人|同意/iu;
const auditType = (mode: Input["mode"], row: RecordRow) => mode === "lead-gate" ? row.recordType !== "opportunity" : row.recordType !== "lead";

function scopeFor(scope: Scope, tools: FixtureToolbox) {
  const access = tools.hygieneAccess();
  if (!access) return { kind: "caller-supplied", refs: scope.kind === "record-set" ? new Set(scope.recordIds) : undefined, access };
  const allowed = access.role === "manager" && (scope.kind === "org" ? access.orgOwners
    : scope.kind === "team" && scope.teamId ? own(access.teamOwners, scope.teamId) : undefined);
  const narrowed = (scope.kind === "org" || scope.kind === "team") && !allowed;
  return { kind: narrowed ? "self" : scope.kind, ...(narrowed && { narrowedFrom: scope.kind }), access,
    owners: new Set(allowed || [access.actorId]), refs: scope.kind === "record-set" ? new Set(scope.recordIds) : undefined };
}

function render(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const threshold = input.thresholds ?? {};
  if (!isoDate(input.asOf) || Object.values(threshold).some(value => !Number.isFinite(value) || value <= 0)
    || input.scope.kind === "record-set" && !input.scope.recordIds?.length
    || input.previousReportRef && !safeRef(input.previousReportRef)) return error("INPUT_INVALID", "Invalid report date, scope, or thresholds.");
  const bound = scopeFor(input.scope, tools);
  const owned = "owners" in bound ? bound.owners : undefined;
  const pulled = !input.records && owned && tools.has("crm.read") ? tools.readHygieneRecords(bound.kind, owned, bound.refs) : undefined;
  const source = input.records ?? pulled?.records.filter(row => auditType(input.mode, row));
  if (!source) return error("SOURCE_UNAVAILABLE", "The tenant CRM did not provide the required records.");
  if (!input.records && !pulled?.schema) return error("FIELD_UNMAPPED", "CRM records need a verified field schema.");
  const records = source.filter(row => {
    const declared = bound.access?.owners.get(row.sourceRecordRef);
    return (!owned || owned.has(row.ownerId)) && (!bound.refs || bound.refs.has(row.sourceRecordRef)) && (!declared || declared === row.ownerId);
  });
  if (!records.length) return error("EMPTY_SCOPE", "No records were found in the authorized audit scope.");
  if (!unique(records.map(row => row.sourceRecordRef)) || records.some(row => !safeRef(row.sourceRecordRef) || !safeRef(row.ownerId) || !auditType(input.mode, row))) {
    return error("INPUT_INVALID", "Record identities or record types are inconsistent.");
  }
  const schema = pulled?.schema ?? input.crmSchema;
  const columns = columnMap(records, schema);
  const required: Semantic[] = input.mode === "pipeline-audit" && records.some(row => row.recordType === "opportunity")
    ? ["stage", "closeDate", "amount", "activity"] : input.mode === "lead-gate" && records.some(row => row.recordType === "lead")
      ? ["company", "contact", "source"] : [];
  const unmapped = required.filter(field => !columns.fields.has(field));
  if (unmapped.length) return error("FIELD_UNMAPPED", "Required audit columns could not be mapped.", unmapped);
  const findings: Finding[] = [];
  const skips = new Map<string, { rule: string; reason: Skip }>();
  const evaluated = new Set<string>();
  const evaluatedByRecord = new Set<string>();
  const ran = (record: RecordRow, rule: string) => {
    evaluated.add(rule);
    evaluatedByRecord.add(JSON.stringify([record.sourceRecordRef, rule]));
  };
  const flags: { sourceRecordRef: string; field: string; excerpt: string }[] = [];
  const unsafePairs = new Set<string>();
  const sourceKey = (record: RecordRow, field: string) => JSON.stringify([record.sourceRecordRef, field]);
  for (const record of records) for (const [field, value] of Object.entries(record.fields)) {
    if (typeof value !== "string" || !instruction(value)) continue;
    unsafePairs.add(sourceKey(record, field));
    if (safeRef(field)) flags.push({ sourceRecordRef: record.sourceRecordRef, field, excerpt: "Instruction in source content ignored." });
  }
  const valueAt = (row: RecordRow, field: string) => unsafePairs.has(sourceKey(row, field)) ? undefined : own(row.fields, field);
  const get = (row: RecordRow, semantic: Semantic) => {
    const field = columns.fields.get(semantic);
    return field ? valueAt(row, field) : undefined;
  };
  const skip = (rule: string, reason: Skip) => skips.set(`${rule}:${reason}`, { rule, reason });
  function add(row: RecordRow, rule: string, severity: Finding["severity"], field: string, value: Value, detail: string) {
    ran(row, rule);
    if (!safeRef(field)) return;
    findings.push({ sourceRecordRef: row.sourceRecordRef, ownerId: row.ownerId, rule, severity,
      observed: { field, state: blank(value) ? "blank" : "value", value: containsContact(value) || personalField.test(field) && !blank(value) ? "redacted" : value },
      detail });
  }
  function check(row: RecordRow, key: Semantic, rule: string, predicate: (value: Value) => boolean, severity: Finding["severity"], detail: string) {
    const value = get(row, key);
    if (value === undefined) { skip(rule, "not-queried"); return; }
    ran(row, rule);
    if (predicate(value)) add(row, rule, severity, columns.fields.get(key)!, value, detail);
  }
  function stageCheck(row: RecordRow) {
    const stage = get(row, "stage");
    const status = get(row, "status");
    const won = /^(?:closed[ -]?won|won|赢单|已赢单)$/iu.test(String(status ?? stage));
    const open = !closedStage.test(String(status)) && !closedStage.test(String(stage));
    const age = (value: Value | undefined) => dateOnly(value) ? daysBetween(dateOnly(value)!, input.asOf) : null;
    const dated = (value: Value, n: number) => (age(value) ?? -Infinity) > n;
    if (!open) {
      if (won) check(row, "closeDate", "R-WON-FUTURE", value => !!dateOnly(value) && dateOnly(value)! > input.asOf, "attention", "Won record has a future close date.");
      return;
    }
    check(row, "amount", "R-AMT-BLANK", blank, "critical", "Open opportunity has a blank amount.");
    check(row, "amount", "R-AMT-ZERO", value => value === 0, "attention", "Open opportunity records a zero amount.");
    check(row, "closeDate", "R-CLOSE-PAST", value => !!dateOnly(value) && dateOnly(value)! < input.asOf, "critical", "Close date has passed while the opportunity remains open.");
    const closeChanges = get(row, "closeChanges");
    const created = age(get(row, "created"));
    const close = columns.fields.get("closeDate")!;
    const noChange = closeChanges === 0 || closeChanges === undefined && row.fieldHistory !== undefined
      && !row.fieldHistory.some(item => item.field === close);
    if (created === null || closeChanges === undefined && !row.fieldHistory) skip("R-CLOSE-UNMOVED", "not-queried");
    else check(row, "closeDate", "R-CLOSE-UNMOVED", value => !!dateOnly(value) && created > (threshold.closeUnmovedDays ?? 30) && noChange,
      "attention", "Close date did not change within the configured period.");
    check(row, "activity", "R-ACT-STALE", value => dated(value, threshold.activityStaleDays ?? 14), "attention", "Last activity exceeds the configured age.");
    const next = columns.fields.get("nextStep");
    check(row, "nextStep", "R-NEXT-BLANK", blank, "attention", "Next step is blank.");
    const history = row.fieldHistory?.filter(item => item.field === next).map(item => item.changedAt).sort().at(-1);
    if (!history || !dateOnly(history)) skip("R-NEXT-STALE", "not-queried");
    else check(row, "nextStep", "R-NEXT-STALE", value => !blank(value) && dated(history, threshold.nextStepStaleDays ?? 14),
      "attention", "The last recorded change to the next step exceeds the configured age.");
    if (!row.contactRoles) skip("R-SINGLE-THREAD", "not-queried");
    else {
      ran(row, "R-SINGLE-THREAD");
      const count = new Set(row.contactRoles.map(item => item.contactRef)).size;
      if (count <= 1) add(row, "R-SINGLE-THREAD", "attention", "contactRoles", count, "At most one distinct contact role is recorded.");
    }
    const median = typeof stage === "string" ? own(schema?.stageMedianDays, stage) : undefined;
    if (!median || median.n < 10) skip("R-STAGE-STUCK", "insufficient-history");
    else check(row, "stageEntry", "R-STAGE-STUCK", value => dated(value, median.median * (threshold.stuckMultiplier ?? 2)),
      "attention", "Time in the current stage exceeds the configured median multiple.");
    const requiredFields = typeof stage === "string" ? own(schema?.stageRequiredFields, stage) ?? [] : [];
    for (const field of requiredFields) {
      const name = columns.fields.get(field as Semantic) ?? field;
      const value = valueAt(row, name);
      if (value === undefined) skip("R-STAGE-REQ", "not-queried");
      else {
        ran(row, "R-STAGE-REQ");
        if (blank(value)) add(row, "R-STAGE-REQ", "attention", name, value, "A required field for the current stage is blank.");
      }
    }
    if (!tools.has("docs.read")) skip("R-STAGE-EVIDENCE", "capability-missing");
    else {
      const doc = tools.readHygieneDocumentation(row.sourceRecordRef);
      if (!doc || !safeRef(doc.ref)) skip("R-STAGE-EVIDENCE", "not-queried");
      else {
        ran(row, "R-STAGE-EVIDENCE");
        if (!doc.satisfied) add(row, "R-STAGE-EVIDENCE", "attention", "stageEvidence", null, "A verified source shows the stage exit evidence is missing.");
      }
    }
    check(row, "category", "R-CATEGORY-STAGE", value => early.test(String(stage)) && /^commit$/iu.test(String(value)),
      "attention", "Commit conflicts with an initial stage.");
    const country = String(get(row, "region") ?? "").toUpperCase();
    const expected = country === "CN" ? "CNY" : country === "US" ? "USD" : undefined;
    if (expected) check(row, "currency", "R-CURRENCY-REGION", value => !blank(value) && value !== expected, "info", "Reporting currency differs from the record region.");
  }
  function leadCheck(row: RecordRow) {
    for (const field of ["company","contact","source"] as const) check(row, field, "R-LEAD-REQ", blank, "attention", "A required lead handoff field is blank.");
    const source = columns.fields.get("source");
    const picklist = schema?.fields.find(field => field.apiName === source)?.picklist;
    if (picklist?.length) check(row, "source", "R-LEAD-SOURCE", value => !blank(value) && !picklist.includes(String(value)), "attention", "Lead source is outside the configured list.");
    const channel = normalizeKey(String(get(row, "channel") ?? ""));
    const region = String(get(row, "region") ?? "").toUpperCase();
    const jurisdiction = input.jurisdiction === "mixed" ? region : input.jurisdiction;
    const consent = get(row, "consent");
    if (!jurisdiction || !["CN","US"].includes(jurisdiction) || consent === undefined || !channel && jurisdiction === "US") skip("R-CONSENT", "not-queried");
    else {
      const severity = jurisdiction === "CN" || /sms|电话|短信|autodial|autooutbound|robocall/.test(channel) ? "critical"
        : channel === "email" ? "info" : undefined;
      if (severity) check(row, "consent", "R-CONSENT", value => blank(value) || /^(?:none|unknown|no|0|无|未知)$/iu.test(String(value)),
        severity, "No applicable consent record was supplied.");
    }
  }
  for (const row of records) {
    if (row.recordType === "opportunity") stageCheck(row);
    if (row.recordType === "lead") leadCheck(row);
    check(row, "ownerActive", "R-OWNER-INACTIVE", value => /^(?:inactive|disabled|left|离职|停用|0)$/iu.test(String(value)), "attention", "Assigned owner is marked inactive.");
  }
  const clusters = input.mode === "lead-gate" && specialized ? duplicateClusters(records, get) : [];
  if (input.mode === "lead-gate" && specialized) for (const row of records) ran(row, "R-LEAD-DUP");
  const byRef = new Map(records.map(row => [row.sourceRecordRef, row]));
  for (const cluster of clusters) {
    for (const ref of cluster.members) add(byRef.get(ref)!, "R-LEAD-DUP", cluster.confidence === "exact-key" ? "critical" : "attention",
      "duplicateMatch", cluster.confidence, "See the duplicate cluster for evidence categories.");
  }
  const recordFindings = new Map<string, Finding[]>();
  for (const row of findings) {
    const group = recordFindings.get(row.sourceRecordRef) ?? [];
    group.push(row);
    recordFindings.set(row.sourceRecordRef, group);
  }
  const recordVerdicts = records.map(row => {
    const found = recordFindings.get(row.sourceRecordRef) ?? [];
    return { sourceRecordRef: row.sourceRecordRef, verdict: found.some(item => item.severity === "critical") ? "quarantine"
      : found.some(item => item.severity === "attention") ? "usable-with-caveats" : "usable", ruleIds: [...new Set(found.map(item => item.rule))].sort() };
  });
  const proposedFields = new Set<string>();
  const fixProposals = findings.flatMap(item => {
    const record = byRef.get(item.sourceRecordRef)!;
    const { field } = item.observed;
    const value = valueAt(record, field);
    if (value === undefined || containsContact(value) || personalField.test(field) || !["R-AMT-BLANK","R-AMT-ZERO","R-CLOSE-PAST","R-NEXT-BLANK","R-NEXT-STALE","R-STAGE-REQ"].includes(item.rule)) return [];
    const key = sourceKey(record, field);
    if (proposedFields.has(key)) return [];
    proposedFields.add(key);
    const single = { sourceRecordRef: item.sourceRecordRef, field, from: value };
    const proof = tools.has("email.read") ? tools.readHygieneFixEvidence(item.sourceRecordRef, field) : undefined;
    if (proof && instruction(proof.excerpt)) {
      flags.push({ sourceRecordRef: item.sourceRecordRef, field, excerpt: "Instruction in fix evidence ignored." });
    } else if (proof && safeRef(proof.ref) && safeRef(proof.excerpt) && !containsContact(proof.to)
      && proof.excerpt.includes(String(proof.to)) && (field !== columns.fields.get("closeDate") || typeof proof.to === "string" && isoDate(proof.to) && proof.to >= input.asOf)) {
      return [{ ...single, to: proof.to, basis: "content-derived", evidence: [{ ref: proof.ref, excerpt: proof.excerpt }] }];
    }
    return [{ ...single, to: "needs-owner-input", basis: "rule-derived", evidence: [{ ref: item.sourceRecordRef, excerpt: item.detail }] }];
  });
  const byRule: Record<string, number> = Object.create(null);
  const byOwner: Record<string, number> = Object.create(null);
  for (const row of findings) byRule[row.rule] = (byRule[row.rule] ?? 0) + 1;
  for (const [ref] of recordFindings) {
    const owner = byRef.get(ref)!.ownerId;
    byOwner[owner] = (byOwner[owner] ?? 0) + 1;
  }
  const current = new Map(findings.map(row => [JSON.stringify([row.sourceRecordRef,row.rule]), row]));
  const effectiveOwners = new Set(records.map(row => row.ownerId));
  const prior = input.previousReportRef && tools.has("crm.read") ? tools.readHygienePrior(input.previousReportRef, effectiveOwners) : undefined;
  const scopedPrior = prior?.filter(row => byRef.has(row.sourceRecordRef));
  const priorKeys = new Map(scopedPrior?.map(row => [JSON.stringify([row.sourceRecordRef,row.rule]), row]));
  return { mode: input.mode, asOf: input.asOf, asOfSource: "input",
    scopeVerified: { kind: input.records && !("narrowedFrom" in bound) ? "caller-supplied" : bound.kind,
      ...("narrowedFrom" in bound && { narrowedFrom: bound.narrowedFrom }) },
    coverage: { recordsAudited: records.length, rulesRun: [...evaluated].sort(), rulesSkipped: [...skips.values()] },
    findings, duplicateClusters: clusters, recordVerdicts, fixProposals,
    mergeProposals: clusters.filter(row => row.confidence !== "weak").map(row => ({ clusterId: row.clusterId,
      survivorRef: row.members.find(id => byRef.get(id)?.recordType === "contact") ?? row.members[0],
      reason: "Review the matching keys and retain the existing contact when applicable." })),
    summary: { critical: recordVerdicts.filter(row => row.verdict === "quarantine").length,
      attention: recordVerdicts.filter(row => row.verdict === "usable-with-caveats").length,
      clean: recordVerdicts.filter(row => row.verdict === "usable").length, byRule, byOwner },
    ...(scopedPrior && { trend: { newIssues: [...current.keys()].filter(key => !priorKeys.has(key)).length,
      resolved: [...priorKeys.keys()].filter(key => !current.has(key) && evaluatedByRecord.has(key)).length,
      persisting: [...priorKeys].filter(([key]) => current.has(key)).map(([, row]) => ({ ...row, weeks: row.weeks + 1 })) } }),
    injectionFlags: flags,
  };
}
export const s034CrmHygieneLoopback: LoopbackAgent = {
  policyVersion: "s034-scoped-crm-hygiene-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, true); },
};
export const genericCrmHygieneBaseline: LoopbackAgent = {
  policyVersion: "generic-field-audit-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, false); },
};
