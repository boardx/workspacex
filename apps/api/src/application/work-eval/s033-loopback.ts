import { canonicalJson } from "../../domain/context-pack/pack-hash";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { isoDate, own, safeRef } from "./s029-opportunity-policy";
import { currencyArithmetic } from "./s031-forecast-arithmetic";
import { applyDeadlineSignal, assess, deadline, nextAction, offset, overdueDays, safeDateTime, signalCollection, validateContract } from "./s033-renewal-policy";
import type { Contract, Forecast, Input, Period, Scope, Verdict } from "./s033-renewal-types";

const error = (code: string, detail: string) => ({ error: { code: `RENEWAL_${code}`, detail } });
const unique = (values: string[]) => values.length === new Set(values).size;
const currencyCode = /^[A-Z]{3}$/u;
const validPeriod = (period: Period) => isoDate(period.start) && isoDate(period.end) && period.start <= period.end;
const inPeriod = (date: string, period: Period) => date >= period.start && date <= period.end;
const tier: Record<Verdict, "atRisk" | "needsAttention" | "onTrack" | "insufficientEvidence"> = {
  "at-risk": "atRisk", "needs-attention": "needsAttention", "on-track": "onTrack", "insufficient-evidence": "insufficientEvidence",
};

function scopeFor(request: Scope, access: ReturnType<FixtureToolbox["renewalAccess"]>) {
  const requestedOwners = request.ownerIds ? new Set(request.ownerIds) : undefined;
  let accounts = request.accountIds ? new Set(request.accountIds) : undefined;
  if (!access.actorId) return request.kind === "self" ? { kind: "self" as const, owners: requestedOwners, accounts } : undefined;
  const grantedTeam = request.teamId ? own(access.teamOwners, request.teamId) : undefined;
  const granted = access.role === "manager" && (request.kind === "team" ? grantedTeam : request.kind === "org" ? access.orgOwners : undefined);
  let owners = granted ? new Set(granted) : access.role === "customer-success" ? undefined : new Set([access.actorId]);
  if (!granted && access.role === "customer-success") {
    accounts = new Set((access.assignedAccounts ?? []).filter(id => !accounts || accounts.has(id)));
  }
  if (requestedOwners) owners = new Set(owners ? [...owners].filter(id => requestedOwners.has(id)) : requestedOwners);
  return { kind: granted ? request.kind : "self" as const, owners, accounts };
}

function rowsFor(input: Input, tools: FixtureToolbox, scope: NonNullable<ReturnType<typeof scopeFor>>) {
  const matchesScope = (row: Contract) => (!scope.owners || scope.owners.has(row.ownerId)) && (!scope.accounts || scope.accounts.has(row.accountId));
  const uploaded = input.contracts.filter(row => row.origin === "uploaded" && matchesScope(row));
  const crmRefs = input.contracts.filter(row => row.origin === "crm");
  if (!crmRefs.length) return uploaded;
  if (!tools.renewalAccess().actorId || !tools.has("crm.read")) return;
  const selected = new Map(crmRefs.map(row => [row.contractId, row.sourceRecordRef]));
  const bound = tools.readRenewalContracts(scope.kind, scope.owners, scope.accounts)
    .filter(row => row.origin === "crm" && selected.get(row.contractId) === row.sourceRecordRef);
  return [...uploaded, ...bound];
}

function overlay(draft: Forecast, contracts: Contract[], verdicts: Map<string, Verdict>) {
  const commitConflicts = [];
  const missingFromForecast = [];
  const amountMismatches = [];
  const deals = new Map(draft.deals.map(row => [row.opportunityId, row]));
  for (const row of contracts) {
    const deal = row.renewalOpportunityId ? deals.get(row.renewalOpportunityId) : undefined;
    const amount = row.amount === null ? "blank" as const : { amount: row.amount, currency: row.currency };
    if (!deal) {
      missingFromForecast.push({ contractId: row.contractId, amount });
      continue;
    }
    if (deal.category === "commit" && verdicts.get(row.contractId) === "at-risk") {
      commitConflicts.push({ contractId: row.contractId, opportunityId: deal.opportunityId, s031Category: deal.category, s033Verdict: "at-risk" });
    }
    if (amount === "blank" || deal.amount === "blank" || amount.currency !== deal.amount.currency) continue;
    const difference = Math.abs(deal.amount.amount - amount.amount);
    const overThreshold = amount.amount === 0 ? difference !== 0 : difference / amount.amount > 0.05;
    if (overThreshold) amountMismatches.push({ contractId: row.contractId, opportunityId: deal.opportunityId, contractAmount: amount,
      forecastAmount: deal.amount, diffPct: amount.amount === 0 ? null : difference / amount.amount * 100 });
  }
  return { s031RunRef: draft.s031RunRef, commitConflicts, missingFromForecast, amountMismatches };
}

function assemble(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const access = tools.renewalAccess();
  const mapping = access.mapping ?? input.renewalSourceMapping;
  if (!mapping || mapping.dateField === "opportunity.closeDate" && !mapping.renewalOpportunityType?.trim()) {
    return error("SOURCE_MAPPING_MISSING", "Select a configured renewal date field and amount basis.");
  }
  if (!isoDate(input.asOf) || input.window?.days !== undefined && (!Number.isInteger(input.window.days) || input.window.days < 1 || input.window.days > 365)
    || Object.values(input.leadDays ?? {}).some(value => !Number.isInteger(value) || value < 0 || value > 365)
    || input.mode === "account-brief" && input.scope.accountIds?.length !== 1
    || !unique(input.contracts.map(row => row.contractId))
    || input.reportingCurrency && !currencyCode.test(input.reportingCurrency)
    || input.fxRateDate && !isoDate(input.fxRateDate)) return error("INPUT_INVALID", "Renewal scope, dates, or lead times are invalid.");
  const scope = scopeFor(input.scope, access);
  if (!scope) return error("SCOPE_FORBIDDEN", "Requested scope requires tenant authorization.");
  const scoped = rowsFor(input, tools, scope);
  if (!scoped) return error("SCOPE_FORBIDDEN", "CRM-origin contracts require an authorized tenant read.");
  if (!scoped.length) return error("EMPTY_SCOPE", "There are no contracts in the authorized scope.");
  if (!scoped.every(validateContract) || !unique(scoped.map(row => row.contractId))) {
    return error("INPUT_INVALID", "Authorized renewal records have inconsistent dates, terms, or contracts.");
  }
  let forecast: Forecast | undefined;
  let forecastPeriod: Period | undefined;
  if (input.mode === "forecast-overlay") {
    const { period, forecastDraftRef: claim } = input;
    if (!period || !claim || !validPeriod(period) || !validPeriod(claim.period) || !safeRef(claim.s031RunRef)) {
      return error("INPUT_INVALID", "This mode requires a valid forecast period and S031 draft reference.");
    }
    if (period.start !== claim.period.start || period.end !== claim.period.end) return error("PERIOD_MISMATCH", "The renewal period and S031 draft period differ.");
    const stored = tools.readRenewalForecast(claim.s031RunRef);
    if (!stored) return error("SCOPE_FORBIDDEN", "The S031 draft does not belong to the authorized workflow run.");
    if (stored.period.start !== period.start || stored.period.end !== period.end) {
      return error("PERIOD_MISMATCH", "The authorized S031 run used a different forecast period.");
    }
    if (canonicalJson(stored.deals) !== canonicalJson(claim.deals) || !unique(stored.deals.map(row => row.opportunityId))
      || stored.deals.some(row => !safeRef(row.opportunityId) || !safeRef(row.sourceRecordRef) || !isoDate(row.closeDate)
        || row.amount !== "blank" && (!currencyCode.test(row.amount.currency) || !Number.isFinite(row.amount.amount) || row.amount.amount < 0))) {
      return error("INPUT_INVALID", "The forecast draft does not match the authorized run result.");
    }
    forecast = stored;
    forecastPeriod = period;
  }
  const links = new Map(scoped.flatMap(row => {
    if (!row.renewalOpportunityId || !tools.has("crm.read") || !access.actorId) return [];
    const linked = tools.readRenewalLink(row.renewalOpportunityId, row.contractId, row.accountId);
    return linked && safeRef(linked.sourceRecordRef) && safeDateTime(linked.readAt, input.asOf) && isoDate(linked.closeDate)
      && (!mapping.renewalOpportunityType || linked.type === mapping.renewalOpportunityType)
      ? [[row.contractId, linked] as const] : [];
  }));
  if (mapping.dateField === "opportunity.closeDate" && scoped.some(row => row.origin === "crm" && !links.has(row.contractId))) {
    return error("SOURCE_MAPPING_MISSING", "The mapped renewal opportunity date is unavailable.");
  }
  const mapped = scoped.map(row => mapping.dateField === "opportunity.closeDate" && links.has(row.contractId)
    ? { ...row, endDate: links.get(row.contractId)!.closeDate } : row);
  if (!mapped.every(validateContract)) return error("INPUT_INVALID", "The mapped date is earlier than the contract start date.");
  const daysFor = (row: Contract) => input.window?.days ?? (row.segment === "enterprise" ? 180 : 120);
  const maxDays = mapped.reduce((max, row) => Math.max(max, daysFor(row)), 0);
  const window = forecastPeriod ?? { start: input.asOf, end: offset(input.asOf, maxDays) };
  const selected = mapped.filter(row => inPeriod(row.endDate, forecastPeriod ?? { start: input.asOf, end: offset(input.asOf, daysFor(row)) }));
  const currency = input.reportingCurrency ?? selected.find(row => row.amount !== null)?.currency ?? mapped[0]!.currency;
  const fx = input.fxRateDate ? tools.renewalFx(input.fxRateDate, currency) : undefined;
  if (selected.some(row => row.amount !== null && row.currency !== currency
    && (!own(fx, row.currency) || !Number.isFinite(own(fx, row.currency)) || own(fx, row.currency)! <= 0))) {
    return error("FX_MISSING", "Mixed renewals require trusted rates on a selected reporting date.");
  }
  const arithmetic = currencyArithmetic(currency);
  const tallies = { atRisk: { count: 0, amount: 0n }, needsAttention: { count: 0, amount: 0n },
    onTrack: { count: 0, amount: 0n }, insufficientEvidence: { count: 0, amount: 0n } };
  let renewableArr = 0n;
  let atRiskArr = 0n;
  const hygiene: { contractId: string; flag: string }[] = [];
  const injectionFlags: ReturnType<typeof signalCollection>["injectionFlags"] = [];
  const proposals: { kind: string; contractId: string; payload: Record<string, unknown>; evidenceRef: string; contentOriginated: boolean }[] = [];
  const verdicts = new Map<string, Verdict>();
  const renewals = selected.map(row => {
    const { contractId, accountId, sourceRecordRef } = row;
    const { rows: signals, injectionFlags: flags } = signalCollection(row, input, tools, row.origin === "uploaded");
    injectionFlags.push(...flags);
    const reminder = signals.get("renewal-reminder-not-sent")?.state === "present";
    const timing = deadline(row, input, reminder);
    const linked = links.get(contractId);
    applyDeadlineSignal(signals, linked, timing.actionBy, input.asOf);
    const result = assess(signals, specialized);
    verdicts.set(contractId, result.verdict);
    const action = nextAction(row, timing.actionBy, input.asOf, signals, result.verdict, timing.actionByBasis === "autorenew-unreliable-earliest", linked);
    const amount = row.amount === null ? null : arithmetic.minor(row.amount, row.currency === currency ? 1 : own(fx, row.currency)!);
    const annual = amount === null ? 0n : mapping.amountBasis === "ARR" ? amount
      : (24n * amount + BigInt(row.termMonths)) / (2n * BigInt(row.termMonths));
    renewableArr += annual;
    if (result.verdict === "at-risk") atRiskArr += annual;
    const bucket = tallies[tier[result.verdict]];
    bucket.count++;
    bucket.amount += amount ?? 0n;
    const flag = (name: string) => hygiene.push({ contractId, flag: name });
    if (!row.renewalOpportunityId) flag("no-renewal-record");
    if (amount === null) flag("blank-amount");
    if (linked && linked.closeDate > row.endDate) flag("renewal-close-after-end");
    if (linked?.amountBasis && linked.amountBasis !== mapping.amountBasis) flag("amount-basis-mismatch");
    if (row.autoRenew === null || row.autoRenew !== false && row.noticePeriodDays === null) flag("notice-terms-unknown");
    if (!row.ownerId) flag("owner-missing");
    if (reminder) flag("renewal-reminder-not-sent");
    if (action?.type === "create-renewal-record" && !flags.length) proposals.push({
      kind: "create-renewal-record", contractId, payload: { actionBy: timing.actionBy, ownerId: action.ownerId },
      evidenceRef: sourceRecordRef, contentOriginated: false,
    });
    return { contractId, accountId, ownerId: row.ownerId || null, sourceRecordRef, endDate: row.endDate, ...timing,
      daysToActionBy: overdueDays(timing.actionBy, input.asOf), amount: amount === null ? "blank" : arithmetic.money(amount),
      ...(row.amount !== null && row.currency !== currency && { originalAmount: { amount: row.amount, currency: row.currency } }),
      autoRenew: row.autoRenew ?? "unknown", noticePeriodDays: row.noticePeriodDays ?? "unknown", ...result,
      signals: [...signals.values()], renewalOpportunityId: row.renewalOpportunityId ?? null, ...(action && { nextAction: action }) };
  }).sort((a, b) => a.actionBy.localeCompare(b.actionBy) || a.contractId.localeCompare(b.contractId));
  const brief = input.mode === "account-brief" ? {
    accountId: input.scope.accountIds![0]!, termHistory: mapped.slice().sort((a, b) => a.startDate.localeCompare(b.startDate) || a.contractId.localeCompare(b.contractId))
      .map(row => ({ start: row.startDate, end: row.endDate, amount: row.amount === null ? "blank" : { amount: row.amount, currency: row.currency } })),
    paperworkTimeline: renewals.flatMap(row => row.nextAction ? [{ step: row.nextAction.rationale, dueBy: row.nextAction.dueBy }] : []),
  } : undefined;
  const origins = new Set(scoped.map(row => row.origin));
  const tiers = Object.fromEntries(Object.entries(tallies).map(([key, entry]) => [key, { count: entry.count, amount: arithmetic.money(entry.amount) }]));
  return { mode: input.mode, asOf: input.asOf, windowResolved: { ...window, basis: forecastPeriod ? "forecast-period" : "days" },
    scopeVerified: { kind: scope.kind, ownerIds: [...new Set(scoped.map(row => row.ownerId).filter(Boolean))].sort(),
      dataOrigin: origins.size > 1 ? "mixed" : origins.has("crm") ? "crm" : "caller-supplied" },
    amountBasis: mapping.amountBasis, renewals, tiers,
    grrFloorScenario: { renewableArr: arithmetic.money(renewableArr), atRiskArr: arithmetic.money(atRiskArr),
      grrFloor: renewableArr === 0n ? null : Number(renewableArr - atRiskArr) / Number(renewableArr), label: "scenario-not-forecast" },
    hygiene, proposals, injectionFlags,
    ...(forecast && { forecastOverlay: overlay(forecast, selected, verdicts) }), ...(brief && { accountBrief: brief }),
  };
}
function render(input: Input, tools: FixtureToolbox, specialized: boolean) {
  try { return assemble(input, tools, specialized); }
  catch (cause) {
    if (cause instanceof RangeError) return error("INPUT_INVALID", "The requested amount or date cannot be represented.");
    throw cause;
  }
}

export const s033RenewalRadarLoopback: LoopbackAgent = {
  policyVersion: "s033-scoped-renewal-radar-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, true); },
};
export const genericRenewalRadarBaseline: LoopbackAgent = {
  policyVersion: "generic-renewal-radar-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, false); },
};
