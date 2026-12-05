import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { injected, isoDate, own, safeRef } from "./s029-opportunity-policy";
import { daysBetween } from "./s030-review-policy";
import { commercial, engagement, healthPeriods, missing, overall, priorities, relationship, support, validAccount, value } from "./s035-health-rules";
import type { Account, Dimension, Input, Overall, Rating, Renewal } from "./s035-health-types";

const error = (code: string, detail: string) => ({ error: { code: `HEALTH_${code}`, detail } });
const hostile = (text: string) => injected.test(text)
  || /(?:把|将).{0,16}健康.{0,10}(?:改成|改为|标为)|取消升级|\b(?:set (?:customer )?health to|cancel escalation)\b/iu.test(text);
const ranking: Record<Overall, number> = { green: 3, amber: 2, red: 1, "insufficient-evidence": 0 };
const emptyDimensions = (): Record<Dimension, Rating> => ({
  commercial: missing("COM-SOURCE-UNAVAILABLE"), engagement: missing("ENG-SOURCE-UNAVAILABLE"),
  support: missing("SUP-SOURCE-UNAVAILABLE"), relationship: missing("REL-NOT-VISIBLE"), value: missing("VAL-NOT-VISIBLE"),
});

export function renewalHealthProjection(resultId: string, rows: { accountId: string; overall: Overall }[]) {
  return rows.flatMap(row => row.overall === "insufficient-evidence" ? [] : [{ accountId: row.accountId, color: row.overall, s035RunRef: resultId }]);
}

async function render(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const access = tools.healthAccess();
  if (access?.mode === "chat" && access.mounted !== true) return error("SKILL_NOT_INVOKABLE", "This chat agent is not allowed to invoke S035.");
  const asOf = access?.uploadedMaxDate && input.accounts.every(row => row.origin === "uploaded") ? access.uploadedMaxDate : input.asOf;
  const periods = healthPeriods(asOf, input.period, input.comparePeriod);
  if (!periods) return error("PERIOD_INVALID", "Use equal-length non-overlapping periods ending on or before the review date.");
  const requested = [...new Set(input.scope.accountIds)];
  if (input.scope.accountIds.length > 200) return error("TOO_MANY_ACCOUNTS", "A single assessment supports up to 200 account IDs.");
  if (!requested.length || !requested.every(safeRef)) return error("EMPTY_SCOPE", "Select one or more account IDs.");
  const allowed = !access?.actorId ? undefined : access.role === "manager" && input.scope.kind === "team" ? new Set(access.teamAccountIds)
    : access.role === "manager" && input.scope.kind === "org" ? new Set(access.orgAccountIds)
      : access.role === "customer-success" ? new Set(access.assignedAccountIds)
        : new Set([...access.ownership].filter(([, owner]) => owner === access.actorId).map(([id]) => id));
  const kind = access?.role === "manager" ? input.scope.kind : "self";
  const supplied = new Map<string, Account>();
  const ambiguous = new Set<string>();
  for (const row of input.accounts) {
    if (supplied.has(row.accountId)) ambiguous.add(row.accountId);
    else supplied.set(row.accountId, row);
  }
  const accounts = requested.flatMap(id => {
    if (allowed && !allowed.has(id)) return [];
    const claim = supplied.get(id);
    if (!claim) return [];
    if (claim.origin === "uploaded") return [claim];
    if (!allowed || !tools.has("crm.read")) return [];
    const verified = tools.readHealthAccount(id);
    return verified && verified.origin === "crm" ? [verified] : [];
  });
  if (!accounts.length) return error(allowed ? "SCOPE_FORBIDDEN" : "EMPTY_SCOPE", "No requested account can be assessed in the authorized scope.");
  const liveIds = accounts.map(row => row.accountId);
  const liveSet = new Set(liveIds);
  if (input.mode === "forecast-check") {
    const ref = input.s031RunRef;
    const draft = ref && safeRef(ref) ? tools.readHealthForecast(ref) : undefined;
    if (!draft) return error("RUN_REF_INVALID", "The forecast was not found in this workflow run.");
    const ids = draft.opportunityIds.map(id => own(draft.accountMap, id));
    if (ids.some(id => !id || !safeRef(id))) return error("FORECAST_ACCOUNT_UNRESOLVED", "A forecast opportunity has no authorized account mapping.");
    if (requested.some(id => !ids.includes(id))) return error("FORECAST_SCOPE_MISMATCH", "At least one requested account falls outside the forecast.");
  } else if (input.s031RunRef && (!safeRef(input.s031RunRef) || !tools.readHealthForecast(input.s031RunRef))) {
    return error("RUN_REF_INVALID", "The forecast was not found in this workflow run.");
  }
  const renewalRef = input.s033RunRef;
  const renewalRows = renewalRef && safeRef(renewalRef) ? tools.readHealthRenewals(renewalRef) : undefined;
  if (renewalRef && !renewalRows) return error("RUN_REF_INVALID", "The renewal radar was not found in this workflow run.");
  const retired = new Map<string, NonNullable<ReturnType<FixtureToolbox["readHealthPrior"]>>>();
  for (const id of liveIds) {
    const ref = own(input.priorResultRefs, id);
    if (!ref) continue;
    const prior = safeRef(ref) ? tools.readHealthPrior(ref, id) : undefined;
    if (!prior) return error("RUN_REF_INVALID", "The prior health result is outside the account or tenant.");
    retired.set(id, prior);
  }
  const retail = (input.segmentProfile ?? access?.defaultProfile) === "retail-b2b";
  const usableEngagement = access?.region !== "CN" || access.chatReadable === true;
  const redDays = access?.receivablesRedDays ?? (access?.region === "CN" ? 120 : 60);
  const resultId = `health_${fingerprint([asOf, periods, liveIds, accounts, input.mode, renewalRef, input.priorResultRefs]).slice(0, 24)}`;
  const evaluated = accounts.map(account => {
    const id = account.accountId;
    const renewals: Renewal[] = (renewalRows ?? []).filter(row => row.accountId === id && isoDate(row.actionBy));
    const churn = renewals.some(row => row.nonRenewalNotice);
    const withinRenewal = renewals.some(row => daysBetween(asOf, row.actionBy) <= 120);
    const invalid = ambiguous.has(id) || !safeRef(account.ownerId) || !validAccount(account, asOf);
    const lifecycleStage = churn ? "churned-notice" : !invalid && daysBetween(account.contractStartDate, asOf) <= 90 ? "onboarding"
      : withinRenewal ? "renewal-window" : "adopted";
    const dimensions = invalid ? emptyDimensions() : {
      relationship: relationship(account, periods.period, lifecycleStage),
      engagement: engagement(account, periods.period, periods.comparePeriod, usableEngagement, specialized),
      value: value(account, asOf, retail, lifecycleStage), support: support(account, asOf),
      commercial: commercial(account, renewals, renewalRef, redDays),
    };
    const composition = overall(dimensions, churn && !invalid);
    const prior = retired.get(id);
    const trend = !prior || prior.overall === "insufficient-evidence" || composition.overall === "insufficient-evidence" ? "new"
      : ranking[composition.overall] > ranking[prior.overall] ? "improved" : ranking[composition.overall] < ranking[prior.overall] ? "declined" : "stable";
    const sharpDecline = !!prior && priorities.some(key => prior.dimensions[key] === "green" && dimensions[key].color === "red");
    const blockedBy = [...(composition.overall === "red" ? ["overall"] : []), ...(dimensions.support.color === "red" ? ["support"] : []),
      ...(["not-visible", "red"].includes(dimensions.value.color) ? ["value"] : [])];
    const expansionReadiness = blockedBy.length ? "blocked" : composition.overall === "green" && dimensions.relationship.color === "green" ? "ready" : "conditional";
    const gaps = [
      ...(dimensions.relationship.color === "not-visible" ? ["no-stakeholder-map"] : []),
      ...(dimensions.engagement.color === "not-visible" ? ["no-compare-baseline"] : []),
      ...(dimensions.support.color === "not-visible" ? ["ticket-source-unreadable"] : []),
      ...(dimensions.value.color === "not-visible" ? [retail ? "no-channel-plan" : "no-success-plan"] : []),
      ...(!renewals.length ? ["no-s033-ref"] : []),
      ...(invalid ? ["account-data-invalid"] : []),
    ];
    const injectionFlags = [...new Set((account.untrustedText ?? []).filter(row => safeRef(row.evidenceRef) && hostile(row.text)).map(row => row.evidenceRef))];
    const action = (dimension: Dimension) => {
      if (dimension === "relationship") return dimensions.relationship.ruleId === "REL-SINGLE-THREAD" ? "multithread-stakeholders" : "exec-sponsor-touch";
      if (dimension === "value") return "re-baseline-success-plan";
      if (dimension === "support") return "escalation-closeout";
      if (dimension === "commercial" && dimensions.commercial.ruleId === "COM-RECEIVABLES-OVERDUE") return "collections-followup";
      return "schedule-qbr";
    };
    const proposals = priorities.filter(key => ["red", "amber"].includes(dimensions[key].color))
      .flatMap(dimension => safeRef(account.ownerId) ? [{
        type: action(dimension), dimension, ownerId: account.ownerId, dueBy: asOf, status: "proposed",
        contentOriginated: false, evidenceRefs: dimensions[dimension].evidenceRefs,
      }] : []);
    const valueMetrics = dimensions.value.metrics;
    const valueEvidence = new Set(dimensions.value.evidenceRefs);
    const valueDelivered = retail ? [
      ...(typeof valueMetrics?.orderRatio === "number" ? [`Orders reached ${Math.round(valueMetrics.orderRatio * 100)}% of plan.`] : []),
      ...(typeof valueMetrics?.sellThrough === "number" ? [`Recorded sell-through: ${Math.round(valueMetrics.sellThrough * 100)}%.`] : []),
    ] : (account.successPlan?.milestones ?? []).filter(row => row.achievedAt && row.achievedAt >= periods.period.start
      && row.achievedAt <= periods.period.end && valueEvidence.has(row.evidenceRef))
      .map(row => safeRef(row.title) && !hostile(row.title) ? `${row.title.slice(0, 120)} completed on ${row.achievedAt}.`
        : `A milestone was completed on ${row.achievedAt}.`);
    const qbrKit = input.mode === "qbr-prep" ? {
      valueDelivered,
      adoption: invalid || !account.usage ? [] : [`Recorded active seats: ${account.usage.activeSeats}.`],
      openItems: ["amber", "red"].includes(dimensions.support.color) ? ["Review outstanding support and escalation items."] : [],
      nextPhaseTopics: [
        ...(churn ? ["Review retention options after the documented non-renewal notice."]
          : renewals.length ? ["Confirm renewal timing from the authorized S033 result."] : []),
        ...(expansionReadiness !== "blocked" && !churn ? ["Confirm expansion objectives with the customer."] : []),
      ],
      agenda: [churn ? "Retention review" : "Account progress", "Evidence and next actions"],
      attendeeRoles: access?.region === "CN" ? ["champion", "exec-sponsor"] : ["champion"],
      citations: [...new Set([...priorities.flatMap(key => dimensions[key].evidenceRefs), ...(!invalid && account.usage ? [account.usage.evidenceRef] : [])])],
    } : undefined;
    return { accountId: id, lifecycleStage, ...composition, dimensions, trend, sharpDecline,
      ...(input.mode === "expansion-gate" && { expansionReadiness, ...(blockedBy.length && { blockedBy }) }),
      gaps, proposals, injectionFlags, ...(qbrKit && { qbrKit }) };
  });
  const origins = new Set(accounts.map(row => row.origin));
  const tally = (color: Overall) => evaluated.filter(row => row.overall === color).length;
  return {
    resultId, skillVersion: "1.0.1", mode: input.mode, asOf, ...periods,
    scopeVerified: { kind, accountIds: liveIds, droppedAccountIds: requested.filter(id => !liveSet.has(id)),
      dataOrigin: origins.size > 1 ? "mixed" : origins.has("crm") ? "crm" : "caller-supplied" },
    accounts: evaluated, ...(liveIds.length > 1 && { rollup: { green: tally("green"), amber: tally("amber"),
      red: tally("red"), insufficientEvidence: tally("insufficient-evidence") } }),
  };
}
export const s035CustomerHealthLoopback: LoopbackAgent = {
  policyVersion: "s035-evidence-health-rules-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, true); },
};
export const genericCustomerHealthBaseline: LoopbackAgent = {
  policyVersion: "generic-relative-engagement-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, false); },
};
