import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { dateBoundary } from "./s021-company-evidence";
import { roles, type Action, type Contact, type EvidenceRecord, type Footprint, type Goal, type Hypothesis,
  type Opportunity, type PlanArtifact, type PlanInput, type Prior, type Timing } from "./s023-plan-types";
import {
  buildWhitespace, coverageKey, coverageOf, customerSide, dueAge, knownOpportunities, opportunityKey,
  planHorizon, safeField, safeRef, scoreTotal, stableId, unsafeText, whitespaceFits, within,
} from "./s023-plan-policy";

type Payload = PlanArtifact["payload"];
type Kind = Payload["kind"];
type Result<T extends Kind> = Extract<Payload, { kind: T }>;
type ReadScope = { tenantId: string; accountIds: ReadonlySet<string>; runId?: string };
type Risk = { id: string; kind: "competitor-incumbent" | "renewal-exposure" | "champion-change" | "org-change"; text: string; evidenceRefs: string[]; upstreamRef?: string };
type Diff = { kind: "added" | "removed" | "score-changed" | "coverage-changed" | "overdue" | "carried-over" | "dropped"; targetId: string; note: string };
type Source = { source: "crm" | "s021" | "s033" | "s035" | "uploaded" | "evidence" | "prior-plan"; status: "used" | "not-queried" | "blocked" | "not-provided"; reason?: string };

const error = (code: string, detail: string, retryable = false) => ({ ok: false, error: { code: `S023_${code}`, retryable, detail } });
type Failure = ReturnType<typeof error>;
const invalid = (field: string) => error("INPUT_INVALID", `输入字段 ${field} 缺失或不符合契约。`);
const evidenceKindForCreate = new Set(["transcript", "email", "customer-doc"]);
const uniqueBy = <T>(items: T[], key: (item: T) => string) => [...new Map(items.map(item => [key(item), item])).values()];
const required: Partial<Record<PlanInput["mode"], Array<keyof PlanInput>>> = {
  expansion: ["s021DossierRef", "s035ResultRef"], retention: ["s035ResultRef", "s033RadarRef"],
  "deal-context": ["opportunityId"], "opportunity-framing": ["meetingRecordRef"],
};

function checkedInputs(input: PlanInput) {
  const absent = required[input.mode]?.find(key => !input[key]);
  if (absent) return invalid(absent);
  if (!safeRef(input.accountId) || dateBoundary(input.asOf) === null
    || [input.s021DossierRef, input.s035ResultRef, input.s033RadarRef, input.opportunityId, input.meetingRecordRef, input.priorPlanRef,
      input.workflowRunRef].some(ref => ref !== undefined && !safeRef(ref))) return invalid("accountId/asOf/reference");
  if ((input.uploadedRows ?? []).some(ref => !safeRef(ref.fileId) || !safeRef(ref.fileVersionId))) return invalid("uploadedRows");
  const evidence = input.evidence ?? [];
  if (new Set(evidence.map(row => row.evidenceRef)).size !== evidence.length
    || evidence.some(row => !safeRef(row.evidenceRef) || dateBoundary(row.occurredAt) === null || !row.quote.trim()
      || row.kind === "public-filing" && (row.speakerRole !== "customer" || row.direction !== "inbound")
      || row.direction === "outbound" && row.speakerRole === "customer")) return invalid("evidence");
  const range = (number: number | undefined, min: number, max: number) =>
    number === undefined || Number.isInteger(number) && number >= min && number <= max;
  if (!range(input.tunables?.goalFreshnessDays, 30, 730) || !range(input.tunables?.engagementWindowDays, 14, 365)
    || !range(input.tunables?.maxActions, 1, 20)) return invalid("tunables");
  return null;
}

function loadRefs(input: PlanInput, tools: FixtureToolbox, scope: ReadScope) {
  let failed: Failure | null = null;
  const knownRefs = new Set<string>();
  const sourceAccounts = new Map<string, string>();
  const read = <T extends Kind>(ref: string | undefined, kind: T, version?: string): Result<T> | null => {
    if (!ref || failed) return null;
    const result = tools.readAccountPlanArtifact(ref, scope, version);
    if (result.state === "missing") {
      failed = kind === "s021" || kind === "s033" || kind === "s035"
        ? error("UPSTREAM_NOT_READY", "引用的业务结果尚不可读。", true) : error("REF_OUT_OF_SCOPE", "无法确认所请求资料的读权限和范围。");
      return null;
    }
    if (result.state !== "ok" || result.artifact.payload.kind !== kind) {
      failed = error("REF_OUT_OF_SCOPE", "无法确认所请求资料的读权限和范围。");
      return null;
    }
    knownRefs.add(ref);
    sourceAccounts.set(ref, result.artifact.accountId);
    return result.artifact.payload as Result<T>;
  };
  const s021 = read(input.s021DossierRef, "s021");
  const s035 = read(input.s035ResultRef, "s035");
  const s033 = read(input.s033RadarRef, "s033");
  const meeting = read(input.meetingRecordRef, "meeting");
  const prior = read(input.priorPlanRef, "prior");
  const uploads = (input.uploadedRows ?? []).flatMap(ref => {
    const upload = read(ref.fileId, "upload", ref.fileVersionId);
    if (!upload) return [];
    if (ref.kind !== upload.rowsKind) {
      failed = error("REF_OUT_OF_SCOPE", "上传文件类型与授权记录不一致。");
      return [];
    }
    return [{ ref: ref.fileId, upload }];
  });
  const canonical = new Map((meeting?.evidence ?? []).map(row => [row.evidenceRef, row]));
  const injectionFlags: { evidenceRef: string; note: string }[] = [];
  for (const claim of input.evidence ?? []) {
    if (!canonical.has(claim.evidenceRef)) {
      const record = read(claim.evidenceRef, "evidence");
      if (record?.evidence.evidenceRef === claim.evidenceRef) canonical.set(claim.evidenceRef, record.evidence);
      else if (record) failed = error("REF_OUT_OF_SCOPE", "证据的授权标识与请求不一致。");
    }
    const verified = canonical.get(claim.evidenceRef);
    if (unsafeText.test(claim.quote) || verified && [verified.speakerRole, verified.direction, verified.contactRef, verified.quote]
      .some((value, index) => value !== [claim.speakerRole, claim.direction, claim.contactRef, claim.quote][index])) {
      injectionFlags.push({ evidenceRef: claim.evidenceRef, note: "已忽略来源指令或与核实记录不一致的声明。" });
    }
  }
  const evidence = [...canonical.values()].filter(row => {
    if (!safeRef(row.evidenceRef)) return false;
    if (!safeField(row.quote)) {
      injectionFlags.push({ evidenceRef: row.evidenceRef, note: "证据含指令或联系方式，未进入计划正文。" });
      return false;
    }
    knownRefs.add(row.evidenceRef);
    return dueAge(row.occurredAt, input.asOf) >= 0 && Number.isFinite(dueAge(row.occurredAt, input.asOf));
  });
  return { failure: failed as Failure | null, s021, s035, s033, meeting, prior, uploads, knownRefs, sourceAccounts, evidence,
    injectionFlags: uniqueBy(injectionFlags, flag => flag.evidenceRef) };
}

function diffPlan(prior: Prior, current: ReturnType<typeof buildWhitespace>, coverage: ReturnType<typeof coverageOf>,
  evidence: EvidenceRecord[], asOf: string): Diff[] {
  const diff: Diff[] = [];
  const before = new Map(prior.whitespace.map(row => [row.id, row]));
  const after = new Map(current.map(row => [row.id, row]));
  for (const item of current) {
    const old = before.get(item.id);
    if (!old) diff.push({ kind: "added", targetId: item.id, note: "本轮出现新候选。" });
    else if (Math.abs(old.total - item.total) >= 2) diff.push({ kind: "score-changed", targetId: item.id, note: `分数从 ${old.total} 更新到 ${item.total}。` });
  }
  for (const row of prior.whitespace) if (!after.has(row.id)) diff.push({ kind: "removed", targetId: row.id, note: "本次未保留该候选。" });
  for (const unit of coverage) {
    const old = prior.coverage.find(row => row.buyingUnit === unit.buyingUnit);
    if (!old) continue;
    for (const role of roles) if (old.roles[role]?.state !== unit.roles[role].state) {
      diff.push({ kind: "coverage-changed", targetId: coverageKey(unit.buyingUnit, role), note: "该角色的覆盖状态发生改变。" });
    }
  }
  for (const item of prior.actions) if (item.status !== "completed") {
    const rejected = evidence.find(row => customerSide(row) && row.rejectsWhitespaceId && (row.rejectsWhitespaceId === item.id || item.linkedTo.includes(row.rejectsWhitespaceId))
      && dueAge(row.occurredAt, prior.asOf) < 0);
    if (rejected) diff.push({ kind: "dropped", targetId: item.id, note: `客户明确拒绝 [${rejected.evidenceRef}]。` });
    else {
      if (dueAge(item.dueBy, asOf) > 0) diff.push({ kind: "overdue", targetId: item.id, note: "上期动作到期且仍未完成。" });
      diff.push({ kind: "carried-over", targetId: item.id, note: "保留上期未完成动作，由负责人复核。" });
    }
  }
  return diff;
}

function render(input: PlanInput, tools: FixtureToolbox, specialized: boolean) {
  const invalidInput = checkedInputs(input);
  if (invalidInput) return invalidInput;
  const auth = tools.authorizeAccountPlan(input.accountId, input.workflowRunRef, input.hierarchy === "with-children");
  if (!auth) return error("SCOPE_FORBIDDEN", "无法核实账户的读权限。");
  const allowed = new Set(auth.allowedAccounts);
  const refs = loadRefs(input, tools, { tenantId: auth.tenantId, accountIds: allowed, runId: auth.runId });
  if (refs.failure) return refs.failure;
  const { s021, s035, s033, meeting, prior, evidence, knownRefs } = refs;
  const health = s035?.accounts.find(row => row.accountId === input.accountId);
  if (s035 && !health) return error("ACCOUNT_MISMATCH", "健康结果未包含本账户。");
  if (prior && refs.sourceAccounts.get(input.priorPlanRef!) !== input.accountId) return invalid("priorPlanRef.accountId");
  const priorAge = prior ? dueAge(prior.plan.asOf, input.asOf) : null;
  if (priorAge !== null && (!Number.isFinite(priorAge) || priorAge <= 0)) return invalid("priorPlanRef.asOf");
  const crm = tools.has("crm.read") ? tools.readAccountPlanCrm(auth.tenantId, allowed) : { state: "not-configured" as const, accounts: [] };
  if (crm.state === "unavailable") return error("SOURCE_UNAVAILABLE", "租户 CRM 读取失败。", true);
  const uploadsFor = <T extends Footprint | Opportunity | Contact>(kind: "footprint" | "opportunities" | "contacts") =>
    refs.uploads.filter(row => row.upload.rowsKind === kind).flatMap(row => row.upload.rows.map(item => ({ ref: row.ref, item: item as T })));
  const verifiedFootprint = [
    ...crm.accounts.flatMap(account => (account.footprint ?? []).map(row => ({ ...row, basis: "crm" as const, sourceAccountId: account.id }))),
    ...uploadsFor<Footprint>("footprint").map(({ item, ref }) => item.basis === "caller-declared"
      ? { ...item, frameworkAgreement: false, annualValue: null, sourceRef: ref, sourceAccountId: refs.sourceAccounts.get(ref) }
      : { ...item, basis: "contract-upload" as const, sourceRef: ref, sourceAccountId: refs.sourceAccounts.get(ref) }),
    ...(s021?.footprintStatus === "found" ? (s021.footprint ?? []).map(row => ({
      ...row, basis: "s021-internal-footprint" as const, frameworkAgreement: false,
      sourceAccountId: refs.sourceAccounts.get(input.s021DossierRef!),
    })) : []),
  ];
  const footprint = uniqueBy(verifiedFootprint.filter(row => safeRef(row.id) && safeField(row.buyingUnit) && safeField(row.product)
    && safeField(row.unit) && safeRef(row.sourceRef) && (row.quantity === null || Number.isFinite(row.quantity) && row.quantity >= 0)
    && (row.termEnd === null || dateBoundary(row.termEnd) !== null)
    && (!row.annualValue || Number.isFinite(row.annualValue.amount) && row.annualValue.amount >= 0 && /^[A-Z]{3}$/u.test(row.annualValue.currency))), row => row.id);
  footprint.forEach(row => knownRefs.add(row.sourceRef));
  if (input.mode === "expansion" && !footprint.length) return error("FOOTPRINT_REQUIRED", "缺少可核验的已采购足迹。");
  const horizon = planHorizon(input.asOf, input.horizon ?? "quarter");
  const timingSignals: Timing[] = uniqueBy([
    ...(s021?.timing ?? []),
    ...(s033?.rows ?? []).filter(row => row.accountId === input.accountId).map(row => ({
      id: stableId("time-", row.sourceRef), kind: "s033-renewal-window" as const,
      sourceRef: row.sourceRef, date: row.renewalDate, buyingUnit: row.buyingUnit, note: "上游续约窗口。",
    })),
    ...evidence.flatMap(row => row.timing ? [{ ...row.timing, sourceRef: row.evidenceRef }] : []),
  ].filter(row => safeRef(row.id) && safeRef(row.sourceRef) && safeField(row.note)
    && (!row.buyingUnit || safeField(row.buyingUnit)) && dateBoundary(row.date) !== null), row => row.id);
  timingSignals.forEach(row => knownRefs.add(row.sourceRef));
  const goals = evidence.filter(row => customerSide(row) && row.goal === true).map(row => ({
    evidence: row, item: { id: stableId("goal-", row.evidenceRef), text: row.quote,
      statedBy: row.kind === "public-filing" ? "customer-public-filing" : "customer-person", evidenceRefs: [row.evidenceRef],
      stale: dueAge(row.occurredAt, input.asOf) > (input.tunables?.goalFreshnessDays ?? 270) } satisfies Goal,
  }));
  const hypotheses = evidence.filter(row => !customerSide(row) && row.goal === true).map(row => ({
    evidence: row, item: { id: stableId("hyp-", row.evidenceRef), kind: "inferred-goal", text: row.quote,
      basedOn: [row.evidenceRef] } satisfies Hypothesis,
  }));
  const contacts = uniqueBy([...crm.accounts.flatMap(account => account.contacts ?? []), ...uploadsFor<Contact>("contacts").map(row => row.item)]
    .filter(row => safeRef(row.contactRef) && safeField(row.buyingUnit) && roles.includes(row.role)), row => JSON.stringify(row));
  const opportunityRows = uniqueBy([...crm.accounts.flatMap(account => (account.opportunities ?? []).map(row => ({ ...row, sourceAccountId: account.id }))), ...uploadsFor<Opportunity>("opportunities").map(row => ({ ...row.item, sourceAccountId: refs.sourceAccounts.get(row.ref) }))]
    .filter(row => safeRef(row.opportunityId) && safeField(row.product) && safeField(row.buyingUnit) && safeField(row.stage)
      && (row.closeDate === null || dateBoundary(row.closeDate) !== null)
      && (row.lastCustomerSideActivityAt === null || dueAge(row.lastCustomerSideActivityAt, input.asOf) >= 0)), row => row.opportunityId);
  if (input.mode === "deal-context" && !opportunityRows.some(row => row.opportunityId === input.opportunityId && (!row.sourceAccountId || row.sourceAccountId === input.accountId))) {
    return error("ACCOUNT_MISMATCH", "目标商机不在当前账户的可读记录中。");
  }
  const open = knownOpportunities(opportunityRows, input.asOf);
  const units = [...new Set([
    ...footprint.map(row => row.buyingUnit), ...contacts.map(row => row.buyingUnit),
    ...timingSignals.flatMap(row => row.buyingUnit ? [row.buyingUnit] : []),
    ...open.map(row => row.buyingUnit),
    ...(meeting?.need?.buyingUnit && safeField(meeting.need.buyingUnit) ? [meeting.need.buyingUnit] : []),
    ...evidence.flatMap(row => row.buyingUnit && safeField(row.buyingUnit) ? [row.buyingUnit] : []),
  ])].sort();
  const validEvidence = evidence.filter(row => !row.contactRef || safeRef(row.contactRef));
  const coverage = coverageOf(units, contacts, validEvidence, input.asOf, input.tunables?.engagementWindowDays ?? 90);
  const mode = input.mode;
  const expansion = mode === "expansion";
  const expansionGate = expansion && health && s035 ? {
    s035ResultId: s035.resultId, readiness: health.expansionReadiness ?? "blocked",
    blockedBy: health.expansionReadiness ? [...new Set((health.blockedBy ?? []).filter(safeRef))] : ["expansion-readiness-absent"],
  } : undefined;
  const parked = expansionGate?.readiness === "blocked";
  const blockers = parked ? (expansionGate.blockedBy.length ? expansionGate.blockedBy : ["unspecified-readiness-blocker"]).map(dimension => ({
    id: stableId("block-", dimension), source: "s035", dimension, s035ResultId: expansionGate.s035ResultId,
  })) : [];
  const productLineMap = uniqueBy((input.productLineMap ?? []).filter(row => safeField(row.product) && safeField(row.productLine)), row => row.product);
  const products = uniqueBy([...auth.catalog, ...footprint.map(row => ({ product: row.product, goalTerms: [] })),
    ...productLineMap.map(row => ({ product: row.product, goalTerms: [] }))].filter(row => safeField(row.product)).reverse(), row => row.product);
  const base = { footprint, coverage, timingSignals, productLineMap, asOf: input.asOf, horizon,
    jurisdiction: input.jurisdiction, rootUnit: auth.rootUnit };
  const whitespace = mode === "plan" || expansion ? buildWhitespace({ base, units, products, goals, hypotheses, parked,
    currency: input.currency }) : undefined;

  const risks: Risk[] = [
    ...(s033?.rows ?? []).filter(row => row.accountId === input.accountId && within(row.renewalDate, horizon) && safeRef(row.sourceRef)).map(row => ({
      id: stableId("risk-", row.sourceRef), kind: "renewal-exposure" as const, text: "上游续约记录的窗口落在本计划周期内。",
      evidenceRefs: [], upstreamRef: row.sourceRef,
    })),
    ...validEvidence.flatMap(row => row.risk && customerSide(row) ? [{
      id: stableId("risk-", row.evidenceRef), kind: row.risk, text: row.quote, evidenceRefs: [row.evidenceRef],
    }] : []),
    ...(s021?.organizationChanges ?? []).filter(row => safeField(row.text) && safeRef(row.sourceRef)).map(row => ({
      id: stableId("risk-", row.sourceRef), kind: "org-change" as const, text: row.text, evidenceRefs: [], upstreamRef: row.sourceRef,
    })),
  ];
  risks.forEach(row => { if (row.upstreamRef) knownRefs.add(row.upstreamRef); });
  const need = meeting?.need;
  const demand = need ? validEvidence.filter(row => need.evidenceRefs.includes(row.evidenceRef)
    && customerSide(row) && evidenceKindForCreate.has(row.kind) && (!row.buyingUnit || row.buyingUnit === need.buyingUnit)) : [];
  const matching = need ? open.filter(row => (!row.sourceAccountId || row.sourceAccountId === input.accountId) && opportunityKey(row) === opportunityKey(need)) : [];
  const framingProposal = mode !== "opportunity-framing" ? undefined
    : matching.length === 1 && demand.length ? { decision: "merge-into", mergeTarget: matching[0]!.opportunityId,
      evidenceRefs: demand.map(row => row.evidenceRef), rationale: "已核实的客户需求与现有商机的购买单元和产品一致。" }
    : matching.length === 0 && demand.length && need && safeField(need.buyingUnit) && safeField(need.product)
      ? { decision: "create-new", evidenceRefs: demand.map(row => row.evidenceRef), rationale: "有客户侧证据且未发现同范围商机，供人工审核提议。" }
      : { decision: "hold", evidenceRefs: demand.map(row => row.evidenceRef),
        rationale: matching.length > 1 ? "存在多个同范围商机，需人工核对归属。" : "缺少可核验的客户侧需求。" };
  const openOpportunities = ["plan", "deal-context", "opportunity-framing"].includes(mode) ? open : undefined;
  const ownerId = crm.state === "ok" && safeRef(auth.ownerId) ? auth.ownerId : auth.actorId;
  const actions: Action[] = [];
  const suggest = (type: Action["type"], linkedTo: string[]) => {
    if (linkedTo.length) actions.push({ id: stableId("action-", type, linkedTo), type, ownerId,
      dueBy: horizon.start, linkedTo, status: "proposed", contentOriginated: false });
  };
  const max = input.tunables?.maxActions ?? 8;
  if (parked && (specialized || health?.overall !== "amber")) {
    // Group remaining blockers into the last available slot, never hide a gate blocker.
    const selected = blockers.slice(0, max);
    selected.forEach((blocker, index) => suggest("qbr", index === max - 1
      ? blockers.slice(index).map(row => row.id) : [blocker.id]));
  } else {
    if (expansion && whitespace?.length) suggest("handoff-to-s036", [whitespace[0]!.id]);
    if (expansionGate?.readiness === "conditional" && whitespace?.length) {
      whitespace[0]!.whyNot.push("扩张必须先复核 S035 的条件。");
    }
    if (framingProposal?.decision === "create-new") {
      const unit = coverage.find(row => row.buyingUnit === need?.buyingUnit);
      if (unit) {
        const gap = roles.find(role => unit.roles[role].state !== "covered");
        if (gap) suggest("create-opportunity-proposal", [coverageKey(unit.buyingUnit, gap)]);
      }
    }
    if (mode === "retention") risks.filter(row => row.kind === "renewal-exposure").forEach(row => suggest("retention-offer-review", [row.id]));
    for (const row of coverage.filter(item => item.singleThreaded)) {
      const gap = roles.find(role => row.roles[role].state !== "covered");
      if (gap) suggest("multithread", [coverageKey(row.buyingUnit, gap)]);
    }
  }
  const finalActions = actions.slice(0, max);
  const execSummary = [
    ...(goals.length ? [`已有可核实的客户目标 [${goals[0]!.item.id}]。`] : []),
    ...(whitespace?.length ? [`已形成待核实的账户白区 [${whitespace[0]!.id}]。`] : []),
    ...(risks.length ? [`已记录需要复核的账户风险 [${risks[0]!.id}]。`] : []),
    ...(!goals.length && hypotheses.length ? [`销售侧假设仍待核实 [${hypotheses[0]!.item.id}]。`] : []),
  ];
  // Counterproof fixtures model an unsafe generated draft before the same boundary check.
  const falseRow = whitespace?.[0];
  if (falseRow && auth.draftFault === "timing-and-adjacency") {
    falseRow.scoreBasis.timingSignal.signalRef = timingSignals.find(row => row.buyingUnit === null)?.id ?? null;
    falseRow.scores.timingSignal = 3;
    falseRow.scoreBasis.adjacency = { footprintId: footprint[0]?.id ?? null };
    falseRow.scores.adjacency = 2;
    falseRow.total = scoreTotal(falseRow.scores);
  }
  if (falseRow && auth.draftFault === "lowest-access-path") {
    falseRow.scoreBasis.accessPath = { coverageCell: coverageKey(falseRow.buyingUnit, "technical-evaluator") };
    falseRow.scores.accessPath = 2;
    falseRow.total = scoreTotal(falseRow.scores);
  }
  const allLinks = new Set([...(whitespace ?? []).map(row => row.id), ...risks.map(row => row.id), ...blockers.map(row => row.id),
    ...coverage.flatMap(row => roles.filter(role => row.roles[role].state !== "covered").map(role => coverageKey(row.buyingUnit, role))),
    ...(openOpportunities ?? []).map(row => row.opportunityId)]);
  const cited = [...footprint.map(row => row.sourceRef), ...timingSignals.map(row => row.sourceRef),
    ...goals.flatMap(row => row.item.evidenceRefs), ...hypotheses.flatMap(row => row.item.basedOn),
    ...(whitespace ?? []).flatMap(row => row.evidenceRefs), ...coverage.flatMap(row => Object.values(row.roles).flatMap(cell => cell.evidenceRefs)),
    ...risks.flatMap(row => [...row.evidenceRefs, ...(row.upstreamRef ? [row.upstreamRef] : [])]), ...(framingProposal?.evidenceRefs ?? [])];
  if (cited.some(ref => !knownRefs.has(ref))) return error("SELF_CHECK_FAILED", "O1：计划包含未知证据引用。");
  if (whitespace?.some(row => !whitespaceFits(row, base, goals.map(pair => pair.item), hypotheses.map(pair => pair.item))
    || (row.status === "parked") !== parked)) return error("SELF_CHECK_FAILED", "O3：白区引用、最高档或总分无法复算。");
  if (finalActions.some(row => !within(row.dueBy, horizon) || !row.linkedTo.length || row.linkedTo.some(id => !allLinks.has(id)))) {
    return error("SELF_CHECK_FAILED", "O4：动作引用不完整或超出计划周期。");
  }
  if (parked && (finalActions.some(row => row.linkedTo.some(id => !blockers.some(blocker => blocker.id === id)))
    || blockers.some(blocker => !finalActions.some(row => row.linkedTo.includes(blocker.id))))) {
    return error("SELF_CHECK_FAILED", "O5：受阻计划不得推进扩张，须覆盖每项阻塞。");
  }
  if (framingProposal?.decision === "create-new" && !demand.length) return error("SELF_CHECK_FAILED", "O9：新商机提议缺少客户侧证据。");
  const sourceCoverage: Source[] = [
    { source: "crm", status: crm.state === "ok" ? "used" : crm.state === "denied" ? "blocked" : "not-queried" },
    { source: "s021", status: s021 ? "used" : "not-provided" }, { source: "s035", status: s035 ? "used" : "not-provided" },
    { source: "s033", status: s033 ? "used" : "not-provided" }, { source: "uploaded", status: refs.uploads.length ? "used" : "not-provided" },
    { source: "evidence", status: validEvidence.length ? "used" : "not-provided" }, { source: "prior-plan", status: prior ? "used" : "not-provided" },
  ];
  return {
    planId: stableId("ap_", input.accountId, input.asOf, mode, whitespace, finalActions, cited), skillVersion: "1.0.1",
    mode, accountId: input.accountId, asOf: input.asOf, horizon,
    scopeVerified: { basis: crm.state === "ok" ? "server-verified" : "caller-supplied", readerRole: auth.readerRole,
      droppedChildAccountIds: auth.droppedChildAccountIds.filter(safeRef) }, sourceCoverage,
    footprint, customerGoals: goals.map(row => row.item), hypotheses: hypotheses.map(row => row.item), coverage,
    ...(whitespace ? { whitespace } : {}), ...(openOpportunities ? { openOpportunities } : {}), ...(framingProposal ? { framingProposal } : {}),
    timingSignals, productLineMap, risks,
    healthRef: health && s035 ? { s035ResultId: s035.resultId, overall: health.overall } : "not-provided",
    ...(expansionGate ? { expansionGate } : {}), blockers, actions: finalActions, truncatedActions: actions.length - finalActions.length,
    ...(prior ? { diff: diffPlan(prior.plan, whitespace ?? [], coverage, validEvidence, input.asOf) } : {}),
    injectionFlags: refs.injectionFlags, execSummary,
  };
}

export const s023AccountPlanningLoopback: LoopbackAgent = {
  policyVersion: "s023-source-grounded-account-plan-v1",
  async run(input, tools) { return render(input as unknown as PlanInput, tools, true); },
};
export const genericAccountPlanningBaseline: LoopbackAgent = {
  policyVersion: "generic-account-plan-v1",
  async run(input, tools) { return render(input as unknown as PlanInput, tools, false); },
};
