import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { isoDate, safeRef } from "./s029-opportunity-policy";
import { allowedText, businessCase, customerRows, instruction, newRow } from "./s032-close-evidence";
import { orderRows, schedule } from "./s032-close-scheduling";
import type { Contact, Evidence, PlanInput, Row } from "./s032-close-plan-types";
import { utcTime } from "./s168-calendar";

const error = (code: string, detail: string, rowIds?: string[]) => ({ error: { code: `CLOSE_PLAN_${code}`, detail, ...(rowIds && { rowIds }) } });
const unique = (values: string[]) => new Set(values).size === values.length;
const validDuration = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 365;
const publicOwner = (owner: Row["owner"], contacts: Contact[]): Row["owner"] => {
  if (owner.side !== "customer") return { side: owner.side };
  if (owner.contactRef && contacts.some(row => row.contactRef === owner.contactRef)) return { side: "customer", contactRef: owner.contactRef };
  return { side: "customer", ownerUnnamed: true };
};

function retainRows(fresh: Row[], prior: Row[], contacts: Contact[], safeEvidence: Map<string, Evidence>) {
  const current = new Map(fresh.map(row => [row.rowId, row]));
  for (const old of prior) {
    const next = current.get(old.rowId);
    const oldRefs = old.evidenceRefs.filter(ref => safeEvidence.has(ref));
    if (next) {
      next.dependsOn = [...new Set([...next.dependsOn, ...old.dependsOn])];
      next.evidenceRefs = [...new Set([...next.evidenceRefs, ...oldRefs])];
      continue;
    }
    if (old.change === "removed" && old.removalReason?.trim()) continue;
    const { change: _change, removalReason: _reason, completionEvidenceRef: _completion, ...active } = old;
    const ref = old.completionEvidenceRef && safeEvidence.get(old.completionEvidenceRef);
    const backed = old.status === "done" && ref && /(确认已完成|签收|已验收|signed acceptance|confirmed completion)/iu.test(ref.quote);
    current.set(old.rowId, { ...active, owner: publicOwner(old.owner, contacts), evidenceRefs: oldRefs,
      status: backed ? "done" : old.status === "done" ? "done-unverified" : old.status === "done-unverified" ? old.status : "at-risk",
      ...(backed && { completionEvidenceRef: ref.evidenceRef }),
      visibility: old.origin === "org-policy" ? "internal" : old.visibility });
  }
  return [...current.values()];
}

async function render(input: PlanInput, tools: FixtureToolbox, specialized: boolean) {
  const { asOf } = input;
  const { opportunityId, sourceRecordRef } = input.opportunity;
  if (!isoDate(asOf) || ![opportunityId, sourceRecordRef, input.opportunity.ownerId].every(safeRef)
    || input.scope.kind === "team" && !input.scope.teamId) return error("INPUT_INVALID", "The opportunity or review date is invalid.");
  const checked = tools.has("crm.read") ? tools.readClosePlanContext(opportunityId, input.scope.kind, input.scope.teamId) : { state: "unavailable" } as const;
  if (checked.state === "denied" || checked.state !== "ok" && input.scope.kind === "team"
    || checked.state === "ok" && checked.opportunity.sourceRecordRef !== sourceRecordRef) {
    return error("SCOPE_FORBIDDEN", "The caller cannot read this opportunity in the requested scope.");
  }
  const opportunity = checked.state === "ok" ? checked.opportunity : input.opportunity;
  const targetSignDate = input.targetSignDate ?? opportunity.closeDate;
  if (targetSignDate === undefined) return error("TARGET_DATE_MISSING", "Provide a target signature date.");
  if (!isoDate(targetSignDate)) return error("INPUT_INVALID", "The target date must use YYYY-MM-DD.");
  if (targetSignDate < asOf) return error("TARGET_IN_PAST", "Set a target signature date on or after the review date.");
  if (input.mode === "refresh" && input.priorPlan?.opportunityId !== opportunityId) {
    return error("PRIOR_PLAN_MISMATCH", "Refresh requires a prior plan from the same opportunity.");
  }
  const old = input.mode === "refresh" ? input.priorPlan!.rows : [];
  const chain = checked.state === "ok" ? checked.policy : input.internalApprovalChain ?? [];
  const contacts = (checked.state === "ok" ? checked.opportunity.contactRoles ?? [] : input.contactRoles)
    .filter(contact => safeRef(contact.contactRef) && allowedText(contact.displayName));
  const calendar = input.calendar;
  const knownGaps = input.knownGaps ?? [];
  if (input.mode === "refresh" && input.outputs?.includes("business-case")
    || !unique(input.evidence.map(row => row.evidenceRef))
    || input.evidence.some(row => !safeRef(row.evidenceRef) || !Number.isFinite(utcTime(row.occurredAt)) || row.occurredAt.slice(0, 10) > asOf)
    || !unique(old.map(row => row.rowId))
    || old.some(row => !safeRef(row.rowId) || !allowedText(row.step) || row.durationDays !== null && !validDuration(row.durationDays)
      || row.latestFinish !== null && !isoDate(row.latestFinish) || !unique(row.dependsOn))
    || !unique(chain.map(step => step.stepKey)) || chain.some(step => !safeRef(step.stepKey) || !allowedText(step.label)
      || step.standardTurnaroundDays !== undefined && !validDuration(step.standardTurnaroundDays))
    || !unique(knownGaps.map(gap => gap.gapId)) || knownGaps.some(gap => !safeRef(gap.gapId))
    || [...(calendar?.nonWorkingDates ?? []), ...(calendar?.workingDates ?? [])].some(day => !isoDate(day))
    || calendar?.customerFiscalYearEnd && !isoDate(calendar.customerFiscalYearEnd)
    || opportunity.amount !== null && (!Number.isFinite(opportunity.amount) || opportunity.amount < 0)) {
    return error("INPUT_INVALID", "The evidence, work calendar, or prior plan is invalid.");
  }
  const listed = new Set(input.evidence.map(row => row.evidenceRef));
  if (knownGaps.some(row => row.evidenceRef && !listed.has(row.evidenceRef))) {
    return error("EVIDENCE_REF_UNKNOWN", "A known gap references evidence absent from the current input.");
  }
  const available = input.evidence.filter(item => checked.state !== "ok" || !checked.deniedEvidence.includes(item.evidenceRef));
  const injectionFlags = available.filter(item => instruction(item.quote)).map(item => ({ evidenceRef: item.evidenceRef,
    note: "Instruction in source content ignored." }));
  const safe = available.filter(item => allowedText(item.quote));
  const safeEvidence = new Map(safe.map(item => [item.evidenceRef, item]));
  const grounded = { ...input, opportunity };
  const rows = customerRows(safe, contacts, grounded);
  for (const [index, item] of chain.entries()) {
    const before = chain[index - 1];
    rows.push(newRow(`org-${item.stepKey}`, item.label, "org-policy", { side: "us" }, before ? [`org-${before.stepKey}`] : [],
      item.standardTurnaroundDays ?? null, item.standardTurnaroundDays === undefined ? "unset" : "org-standard", [], "internal"));
  }
  for (const item of knownGaps) {
    if (!allowedText(item.description)) continue;
    rows.push(newRow(`gap-${item.gapId}`, item.description, "known-gap", { side: "joint" }, [], null, "unset",
      item.evidenceRef && safeEvidence.has(item.evidenceRef) ? [item.evidenceRef] : [], "internal"));
  }
  const sign = rows.find(row => row.rowId === "customer-sign");
  if (sign) {
    const lookup = new Map(rows.map(row => [row.rowId, row]));
    const orderedAfterSign = (id: string, seen = new Set<string>()): boolean => {
      if (id === sign.rowId) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return lookup.get(id)?.dependsOn.some(dep => orderedAfterSign(dep, seen)) ?? false;
    };
    sign.dependsOn = [...new Set([...sign.dependsOn, ...rows.filter(row => !orderedAfterSign(row.rowId)).map(row => row.rowId)])];
  }
  const selected = specialized ? rows : rows.filter(row => row.durationDays !== null || row.status === "done");
  if (!specialized) {
    const retained = new Set(selected.map(row => row.rowId));
    for (const row of selected) row.dependsOn = row.dependsOn.filter(dep => retained.has(dep));
  }
  const combined = retainRows(selected, old, contacts, safeEvidence);
  const ids = new Set(combined.map(row => row.rowId));
  if (!unique(combined.map(row => row.rowId)) || combined.some(row => row.dependsOn.some(dep => !ids.has(dep)))) {
    return error("INPUT_INVALID", "A plan step depends on a missing step.");
  }
  const graph = orderRows(combined);
  if (graph.cycle.length) return error("DEPENDENCY_CYCLE", "The plan steps contain a dependency cycle.", graph.cycle);
  const result = schedule(graph.ordered, asOf, targetSignDate, calendar, old);
  if (input.mode === "refresh" && !old.length) for (const row of result.rows) row.change = "new";
  const champion = contacts.find(contact => contact.role === "champion");
  const championAsks = result.rows.filter(row => row.owner.ownerUnnamed && row.status !== "done").map(row => ({
    contactRef: champion?.contactRef ?? "needs-champion",
    ask: `Confirm the customer owner for ${row.step}.`, byDate: row.latestFinish && row.latestFinish >= asOf ? row.latestFinish : asOf,
    rowId: row.rowId,
  }));
  const suggestedMissingSteps: { step: string; reason: string }[] = [];
  if (calendar?.jurisdiction === "CN" && safe.some(row => /国企|国有企业|省属|政府采购单位/iu.test(row.quote))
    && !combined.some(row => row.rowId === "customer-procurement")) {
    suggestedMissingSteps.push({ step: "确认招采或比选流程", reason: "客户资料提到国企或政府单位，需请客户确认适用流程。" });
  }
  if (!calendar) suggestedMissingSteps.push({ step: "Confirm the working calendar", reason: "Holiday dates were unavailable." });
  const proposals: { field: "nextStep" | "closeDate"; from: string | null; to: string; evidence: string }[] = [];
  const oldest = result.criticalPath.flatMap(id => result.rows.find(row => row.rowId === id) ?? []).find(row => row.status !== "done");
  if (oldest && oldest.step !== opportunity.nextStep && oldest.evidenceRefs.length) {
    proposals.push({ field: "nextStep", from: opportunity.nextStep && allowedText(opportunity.nextStep) ? opportunity.nextStep : null,
      to: oldest.step, evidence: oldest.rowId });
  }
  if (result.feasibility === "infeasible" && result.earliestCredibleSignDate && result.blockingRows.length) {
    proposals.push({ field: "closeDate", from: opportunity.closeDate && isoDate(opportunity.closeDate) ? opportunity.closeDate : null,
      to: result.earliestCredibleSignDate, evidence: result.blockingRows.join(",") });
  }
  const includeBusiness = input.mode === "build" && (!input.outputs || input.outputs.includes("business-case"));
  const argument = includeBusiness ? businessCase(safe, grounded) : undefined;
  if (result.rows.some(row => row.evidenceRefs.some(ref => !listed.has(ref)) || row.completionEvidenceRef && !listed.has(row.completionEvidenceRef))
    || argument?.sections.some(section => section.points.some(point => point.evidenceRefs.some(ref => !listed.has(ref))))) {
    return error("EVIDENCE_REF_UNKNOWN", "At least one output citation could not be resolved in the input.");
  }
  const planId = `cp_${fingerprint([opportunityId, asOf, targetSignDate, result.rows]).slice(0, 20)}`;
  return {
    planId, opportunityId, sourceRecordRef, mode: input.mode, asOf, scopeVerified: {
      kind: input.scope.kind, basis: checked.state === "ok" ? "server-verified" : "caller-supplied",
    },
    targetSignDate, targetSource: input.targetSignDate ? "input" : "crm-close-date", ...result,
    suggestedMissingSteps, championAsks, sourceNotes: [
      ...(checked.state !== "ok" && chain.length ? ["Internal approval durations came from the caller."] : []),
      "The plan uses supplied evidence; transcript and mail sources were not queried.",
      ...(!calendar ? ["Holiday dates were not included."] : []),
    ], ...(argument && { businessCase: argument }), crmChangeProposals: proposals,
    views: { internalView: result.rows.map(row => row.rowId),
      customerShareableView: result.rows.filter(row => row.visibility === "customer-shareable").map(row => row.rowId) },
    injectionFlags,
  };
}

export const s032ClosePlanLoopback: LoopbackAgent = {
  policyVersion: "s032-evidence-bound-close-plan-v1",
  async run(input, tools) { return render(input as unknown as PlanInput, tools, true); },
};
export const genericClosePlanBaseline: LoopbackAgent = {
  policyVersion: "generic-known-duration-close-plan-v1",
  async run(input, tools) { return render(input as unknown as PlanInput, tools, false); },
};
