import { isoDate, safeRef } from "./s029-opportunity-policy";
import { daysBetween } from "./s030-review-policy";
import type { Account, Color, Dimension, Overall, Period, Rating, Renewal } from "./s035-health-types";
import { days } from "./s168-calendar";
export const priorities: Dimension[] = ["commercial", "support", "relationship", "value", "engagement"];
const key = (time: number) => new Date(time).toISOString().slice(0, 10);
const contained = (date: string, range: Period) => date.slice(0, 10) >= range.start && date.slice(0, 10) <= range.end;
export const missing = (ruleId: string): Rating => ({ color: "not-visible", ruleId, evidenceRefs: [] });
const rating = (color: Color, ruleId: string, refs: string[], metrics?: Rating["metrics"]): Rating => {
  const evidenceRefs = [...new Set(refs.filter(safeRef))];
  return evidenceRefs.length ? { color, ruleId, evidenceRefs, ...(metrics && { metrics }) } : missing(ruleId + "-SOURCE-UNAVAILABLE");
};
const goodDate = (value: string) => isoDate(value.slice(0,10)) && Number.isFinite(Date.parse(value));
const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;
export function validAccount(account: Account, asOf: string) {
  return isoDate(account.contractStartDate) && account.contractStartDate <= asOf
    && (account.purchasedSeats == null || natural(account.purchasedSeats))
    && (account.stakeholders ?? []).every(row => safeRef(row.contactRef) && safeRef(row.evidenceRef)
      && (row.lastEngagedAt === null || goodDate(row.lastEngagedAt) && row.lastEngagedAt.slice(0,10) <= asOf))
    && (account.interactions ?? []).every(row => safeRef(row.evidenceRef) && goodDate(row.at) && row.at.slice(0,10) <= asOf)
    && (account.successPlan?.milestones ?? []).every(row => safeRef(row.evidenceRef) && isoDate(row.dueDate)
      && (row.achievedAt === null || isoDate(row.achievedAt) && row.achievedAt <= asOf))
    && (account.tickets ?? []).every(row => safeRef(row.id) && goodDate(row.openedAt) && row.openedAt.slice(0,10) <= asOf
      && (row.closedAt === null || goodDate(row.closedAt) && row.closedAt.slice(0,10) <= asOf && Date.parse(row.closedAt) >= Date.parse(row.openedAt)))
    && (!account.usage || natural(account.usage.activeSeats) && isoDate(account.usage.asOf) && account.usage.asOf <= asOf && safeRef(account.usage.evidenceRef))
    && (!account.receivables || natural(account.receivables.overdueDaysMax) && safeRef(account.receivables.evidenceRef));
}
export function healthPeriods(asOf: string, current?: Period, baseline?: Period) {
  if (!isoDate(asOf)) return;
  const date = new Date(asOf);
  const quarterStart = Date.UTC(date.getUTCFullYear(), Math.floor(date.getUTCMonth() / 3) * 3, 1);
  const before = new Date(quarterStart);
  before.setUTCMonth(before.getUTCMonth() - 3);
  const period = current ?? { start: key(before.getTime()), end: key(quarterStart - days) };
  if (![period.start, period.end].every(isoDate) || period.start > period.end || period.end > asOf) return;
  const width = daysBetween(period.start, period.end) + 1;
  const comparePeriod = baseline ?? { start: key(Date.parse(period.start) - width * days), end: key(Date.parse(period.start) - days) };
  if (![comparePeriod.start, comparePeriod.end].every(isoDate) || comparePeriod.end >= period.start
    || daysBetween(comparePeriod.start, comparePeriod.end) + 1 !== width) return;
  return { period, comparePeriod };
}
export function relationship(account: Account, period: Period, lifecycle: string): Rating {
  if (!account.stakeholders?.length) return missing("REL-NOT-VISIBLE");
  const all = account.stakeholders;
  const active = all.filter(row => row.status === "active");
  const champions = active.filter(row => row.role === "champion");
  const current = new Set(active.filter(row => row.lastEngagedAt && contained(row.lastEngagedAt, period)).map(row => row.contactRef));
  const sponsor = active.some(row => row.role === "exec-sponsor" && row.lastEngagedAt && contained(row.lastEngagedAt, period));
  const sponsorKnown = all.some(row => row.role === "exec-sponsor" && row.status !== "unknown");
  const refs = all.map(row => row.evidenceRef);
  if (!champions.length && all.some(row => row.role === "champion" && row.status === "left")) return rating("red", "REL-CHAMPION-LEFT", refs);
  if (sponsorKnown && !sponsor && lifecycle === "renewal-window") return rating("red", "REL-RENEWAL-SPONSOR-NO-CONTACT", refs);
  if (current.size === 1) return rating("amber", "REL-SINGLE-THREAD", refs, { activeContacts: 1 });
  if (sponsorKnown && !sponsor) return rating("amber", "REL-SPONSOR-NO-CONTACT", refs);
  if (current.size >= 2 && champions.length) return rating("green", "REL-MULTI-THREAD", refs, { activeContacts: current.size });
  return missing("REL-NOT-ESTABLISHED");
}
export function engagement(account: Account, period: Period, comparePeriod: Period, allowed: boolean, specialized: boolean): Rating {
  if (!allowed || !account.interactions) return missing("ENG-SOURCE-UNAVAILABLE");
  const count = (range: Period) => [...new Map(account.interactions!.filter(row => contained(row.at, range)
    && (row.kind === "meeting" || row.customerReplied)).map(row => [row.evidenceRef, row])).values()];
  const current = count(period);
  const prior = count(comparePeriod);
  const covered = account.interactionCoverage?.comparable;
  if (covered === false || !prior.length && !covered) return missing("ENG-BASELINE-MISSING");
  const delta = (current.length - prior.length) / Math.max(prior.length, 1);
  const lowBase = prior.length < 3;
  const color = !lowBase || !specialized ? delta <= -0.4 ? "red" : delta <= -0.15 ? "amber" : "green" : "amber";
  const rule = lowBase && specialized ? "ENG-LOW-BASE" : color === "red" ? "ENG-DELTA-40" : color === "amber" ? "ENG-DELTA-15" : "ENG-STABLE";
  return rating(color, rule, [...current, ...prior].map(row => row.evidenceRef).concat(account.interactionCoverage?.evidenceRef ?? []),
    { current: current.length, previous: prior.length, delta, lowBase });
}
export function value(account: Account, asOf: string, retail: boolean, lifecycle: string): Rating {
  if (retail) {
    const channel = account.channelPlan;
    if (!channel) return missing("VAL-NO-CHANNEL-PLAN");
    const order = channel.plannedOrders && channel.plannedOrders > 0 && channel.actualOrders !== undefined && natural(channel.actualOrders)
      ? channel.actualOrders / channel.plannedOrders : undefined;
    const sell = channel.sellThrough !== undefined && channel.sellThrough >= 0 && channel.sellThrough <= 1 ? channel.sellThrough : undefined;
    if (order === undefined && sell === undefined) return missing("VAL-NO-CHANNEL-PLAN");
    const red = (order ?? 1) < .7 || (sell ?? 1) < .5;
    const amber = (order ?? 1) < .9 || (sell ?? 1) < .7;
    return rating(red ? "red" : amber ? "amber" : "green", red ? "VAL-CHANNEL-BELOW-FLOOR" : amber ? "VAL-CHANNEL-BELOW-PLAN" : "VAL-CHANNEL-ON-PLAN",
      [channel.evidenceRef], { lowBase: order === undefined || sell === undefined, ...(order !== undefined && { orderRatio: order }), ...(sell !== undefined && { sellThrough: sell }) });
  }
  const all = account.successPlan?.milestones;
  if (!all?.length) return missing("VAL-NO-SUCCESS-PLAN");
  const rows = lifecycle === "onboarding" ? all.slice().sort((a,b) => a.dueDate.localeCompare(b.dueDate)).slice(0,1) : all;
  const late = rows.filter(row => row.dueDate < asOf && !row.achievedAt);
  const fraction = late.length / rows.length;
  const ratio = account.usage && account.purchasedSeats ? account.usage.activeSeats / account.purchasedSeats : undefined;
  const usageLow = ratio !== undefined && ratio < .4;
  const color = fraction >= .5 ? "red" : fraction > 0 || usageLow ? "amber" : "green";
  return rating(color, color === "red" ? "VAL-MILESTONES-LATE-HALF" : late.length ? "VAL-MILESTONE-LATE" : usageLow ? "VAL-USAGE-LOW" : "VAL-ON-PLAN",
    [...rows.map(row => row.evidenceRef), ...(account.usage ? [account.usage.evidenceRef] : [])], { overdueRatio: fraction, ...(ratio !== undefined && { utilization: ratio }) });
}
export function support(account: Account, asOf: string): Rating {
  if (!account.tickets) return missing("SUP-SOURCE-UNAVAILABLE");
  const open = account.tickets.filter(row => !row.closedAt || row.closedAt.slice(0, 10) > asOf);
  const p1 = open.filter(row => row.priority === "P1" || row.escalationRef);
  const breach = open.filter(row => row.slaBreached);
  const refs = (p1.length ? p1 : breach.length ? breach : account.tickets).map(row => row.escalationRef ?? row.id);
  return rating(p1.length ? "red" : breach.length ? "amber" : "green", p1.length ? "SUP-OPEN-P1-OR-ESCALATION"
    : breach.length ? "SUP-SLA-BREACHED" : "SUP-CLEAR", refs.length ? refs : [`snapshot:${account.accountId}:tickets`], { openTickets: open.length });
}
export function commercial(account: Account, renewals: Renewal[], ref: string | undefined, redDays: number): Rating {
  const rows = renewals.filter(row => row.verdict !== "insufficient-evidence");
  const refs = [...(ref && renewals.length ? [ref] : []), ...(account.receivables ? [account.receivables.evidenceRef] : []),
    ...(account.contractionThisPeriod != null ? [`snapshot:${account.accountId}:contraction`] : [])];
  if (renewals.some(row => row.nonRenewalNotice)) return rating("red", "HEALTH-CHURN-NOTICE", refs);
  if (rows.some(row => row.verdict === "at-risk")) return rating("red", "COM-RENEWAL-AT-RISK", refs);
  if ((account.receivables?.overdueDaysMax ?? 0) > redDays) return rating("red", "COM-RECEIVABLES-OVERDUE", refs);
  if (account.contractionThisPeriod) return rating("amber", "COM-CONTRACTION", refs);
  if (rows.some(row => row.verdict === "needs-attention")) return rating("amber", "COM-RENEWAL-ATTENTION", refs);
  return rows.length || account.receivables || account.contractionThisPeriod === false
    ? rating("green", "COM-CLEAR", refs) : missing("COM-SOURCE-UNAVAILABLE");
}
export function overall(dimensions: Record<Dimension, Rating>, churned: boolean) {
  const visibleDimensions = priorities.filter(key => dimensions[key].color !== "not-visible").length;
  const red = priorities.filter(key => dimensions[key].color === "red").slice(0,2);
  const amber = priorities.filter(key => dimensions[key].color === "amber").slice(0,2);
  const result: Overall = churned || red.length ? "red" : visibleDimensions < 3 ? "insufficient-evidence" : amber.length ? "amber" : "green";
  const drivers: Dimension[] = churned ? ["commercial"] : result === "red" ? red : result === "amber" ? amber : [];
  return { overall: result, drivers, visibleDimensions, ...(!churned && red.length && visibleDimensions < 3 && { evidenceThin: true }) };
}
