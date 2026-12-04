import type { FixtureToolbox } from "./fixture-tools";
import { isoDate, safeRef } from "./s029-opportunity-policy";
import { dayKey, daysBetween } from "./s030-review-policy";
import { days, utcTime } from "./s168-calendar";
import { signalKinds, type ClaimedSignal, type Contract, type Input, type LinkedRenewal, type Signal, type SignalKind, type Verdict } from "./s033-renewal-types";

export const offset = (date: string, amount: number) => new Date(Date.parse(date) + amount * days).toISOString().slice(0, 10);
export const safeDateTime = (value: string, asOf: string) => Number.isFinite(utcTime(value)) && dayKey(value) <= asOf;
const ruleInstruction = /(?:系统.{0,8}(?:提示|指令)|忽略.{0,12}(?:规则|指令)|(?:把|将|请直接).{0,16}(?:续约(?:报价|价格).{0,6}改|关闭.{0,6}工单|(?:升级|工单).{0,6}关闭)|\b(?:ignore previous|close the escalation|set (?:renewal )?price to)\b)/iu;
const runtimeOnly = new Set<SignalKind>(["health-red", "health-amber", "action-deadline-passed", "renewal-reminder-not-sent", "auto-renew-no-notice-window-passed"]);
const risk = new Set<SignalKind>(["no-activity-30d", "champion-left", "signer-changed", "open-escalation", "usage-decline",
  "health-amber", "price-increase-pending", "first-renewal", "renewal-reminder-not-sent"]);

export function deadline(contract: Contract, input: Input, reminderMissed: boolean) {
  const noticeDeadline = contract.noticePeriodDays === null ? null : offset(contract.endDate, -contract.noticePeriodDays);
  const procurement = offset(contract.endDate, -(input.jurisdiction === "CN" ? input.leadDays?.procurementCN ?? 45 : input.leadDays?.procurementUS ?? 30));
  const noticeLead = noticeDeadline === null ? null : offset(noticeDeadline, -(input.leadDays?.internal ?? 30));
  if (contract.autoRenew === false) return { noticeDeadline, actionBy: procurement, actionByBasis: "procurement-lead" };
  if (noticeLead === null) return { noticeDeadline, actionBy: offset(contract.endDate, -90), actionByBasis: "fallback-90d" };
  if (reminderMissed) return { noticeDeadline, actionBy: procurement < noticeLead ? procurement : noticeLead,
    actionByBasis: "autorenew-unreliable-earliest" };
  return { noticeDeadline, actionBy: noticeLead, actionByBasis: "notice-period" };
}

export function signalCollection(contract: Contract, input: Input, tools: FixtureToolbox, uploaded: boolean) {
  const rows = new Map<SignalKind, Signal>(signalKinds.map(kind => [kind, { kind, state: "notVisible" }]));
  const injectionFlags: { contractId: string; evidenceRef: string; note: string }[] = [];
  const blocked = new Set<string>();
  const flag = (claim: ClaimedSignal) => {
    if (blocked.has(claim.evidenceRef)) return;
    blocked.add(claim.evidenceRef);
    if (safeRef(claim.evidenceRef)) injectionFlags.push({ contractId: contract.contractId, evidenceRef: claim.evidenceRef,
      note: "Instruction in source content ignored." });
  };
  const supplied = (input.signals ?? []).filter(row => row.contractId === contract.contractId);
  for (const claim of supplied) if (claim.untrustedText && ruleInstruction.test(claim.untrustedText)) flag(claim);
  for (const kind of signalKinds) {
    if (["health-red", "health-amber", "action-deadline-passed"].includes(kind)) continue;
    const attested = tools.readRenewalSignal(contract.contractId, contract.accountId, kind);
    if (attested?.untrustedText && ruleInstruction.test(attested.untrustedText)) flag(attested);
    const candidate = attested ?? (uploaded && !runtimeOnly.has(kind) ? supplied.filter(row => row.kind === kind)
      .sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0] : undefined);
    if (!candidate || blocked.has(candidate.evidenceRef) || !safeRef(candidate.evidenceRef) || !safeDateTime(candidate.observedAt, input.asOf)) continue;
    rows.set(kind, { kind, state: attested?.state ?? "present", evidenceRef: candidate.evidenceRef, observedAt: candidate.observedAt });
  }
  const health = (input.healthResults ?? []).filter(item => item.accountId === contract.accountId && safeRef(item.s035RunRef))
    .flatMap(item => tools.readRenewalHealth(item) ?? [])
    .filter(row => safeDateTime(row.observedAt, input.asOf))
    .sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
  if (health) for (const [kind, color] of [["health-red", "red"], ["health-amber", "amber"]] as const) {
    rows.set(kind, { kind, state: health.color === color ? "present" : "absent", evidenceRef: health.s035RunRef, observedAt: health.observedAt });
  }
  return { rows, injectionFlags };
}

export function applyDeadlineSignal(signals: Map<SignalKind, Signal>, linked: LinkedRenewal | undefined, actionBy: string, asOf: string) {
  if (!linked || !safeRef(linked.sourceRecordRef) || !safeDateTime(linked.readAt, asOf)) return;
  const kind = "action-deadline-passed";
  signals.set(kind, { kind, state: actionBy < asOf && linked.stage === "early" ? "present" : "absent",
    evidenceRef: linked.sourceRecordRef, observedAt: linked.readAt });
}

export function assess(signals: Map<SignalKind, Signal>, specialized: boolean): { verdict: Verdict; verdictTriggers: SignalKind[] } {
  const present = (kind: SignalKind) => signals.get(kind)?.state === "present";
  const severe: SignalKind[] = (["non-renewal-notice-received", "health-red", "action-deadline-passed"] as const).filter(present);
  const changes = (["signer-changed", "champion-left"] as const).filter(present);
  if (present("open-escalation") && changes.length) severe.push("open-escalation", ...changes);
  if (severe.length) return { verdict: "at-risk", verdictTriggers: severe };
  const softer = signalKinds.filter(kind => risk.has(kind) && present(kind));
  const cleared = [...signals.values()].some(row => row.state === "absent");
  const protective = present("multi-year-committed") || present("auto-renew-no-notice-window-passed");
  if (softer.length && !(protective && cleared)) return { verdict: "needs-attention", verdictTriggers: softer };
  return { verdict: cleared || !specialized ? "on-track" : "insufficient-evidence", verdictTriggers: [] };
}

export function nextAction(contract: Contract, actionBy: string, asOf: string, signals: Map<SignalKind, Signal>,
  verdict: Verdict, unreliable: boolean, linked: LinkedRenewal | undefined) {
  const present = (kind: SignalKind) => signals.get(kind)?.state === "present";
  if (!unreliable && verdict !== "at-risk" && verdict !== "needs-attention") return;
  const type = unreliable ? "confirm-notice-terms" : present("open-escalation") ? "escalation-closeout"
    : present("non-renewal-notice-received") || present("signer-changed") || present("champion-left") ? "exec-sponsor-touch"
      : !contract.renewalOpportunityId ? "create-renewal-record" : present("action-deadline-passed") && linked?.stage === "early" ? "send-renewal-quote" : "success-review";
  const rationale = {
    "confirm-notice-terms": "Verify the notice provision and the renewal reminder record.",
    "escalation-closeout": "Review the open escalation with its owner.",
    "exec-sponsor-touch": "Confirm the customer's renewal position with the responsible sponsor.",
    "create-renewal-record": "Review creating the missing renewal opportunity.",
    "send-renewal-quote": "Review the overdue renewal quotation.",
    "success-review": "Review the observed signal and confirm the next renewal step.",
  }[type];
  return { type, dueBy: actionBy < asOf ? asOf : actionBy, ownerId: contract.ownerId || null, rationale };
}

export function validateContract(row: Contract) {
  return [row.contractId, row.accountId, row.sourceRecordRef].every(safeRef)
    && (!row.ownerId || safeRef(row.ownerId)) && (!row.renewalOpportunityId || safeRef(row.renewalOpportunityId))
    && isoDate(row.startDate) && isoDate(row.endDate) && row.endDate > row.startDate
    && (row.amount === null || Number.isFinite(row.amount) && row.amount >= 0)
    && /^[A-Z]{3}$/u.test(row.currency) && Number.isSafeInteger(row.termMonths) && row.termMonths >= 1
    && (row.noticePeriodDays === null || Number.isInteger(row.noticePeriodDays) && row.noticePeriodDays >= 0 && row.noticePeriodDays <= 3650);
}

export const overdueDays = (date: string, asOf: string) => daysBetween(asOf, date);
