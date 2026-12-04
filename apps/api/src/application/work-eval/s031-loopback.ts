import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { injected, isoDate, own, safeRef } from "./s029-opportunity-policy";
import { privateText } from "./s025-triage-policy";
import { dayKey, daysBetween } from "./s030-review-policy";
import { buckets, changesSince, currencyArithmetic, roundRate } from "./s031-forecast-arithmetic";
import type { Category, FinanceRow, Input, Opportunity, ScopeKind, StageRate } from "./s031-forecast-types";
import { utcTime } from "./s168-calendar";

const error = (code: string, detail: string) => ({ error: { code: `FORECAST_${code}`, detail } });
const aliases: Record<string, Category> = {
  "closed-won": "closed-won", won: "closed-won", 赢单: "closed-won", 已赢单: "closed-won",
  commit: "commit", 承诺: "commit", "best-case": "best-case", "bestcase": "best-case", 最佳情况: "best-case",
  pipeline: "pipeline", 管道: "pipeline", omitted: "omitted", 排除: "omitted", lost: "omitted", "closed-lost": "omitted", 输单: "omitted",
};
const encodeCategory = (value: string) => own(aliases, value.normalize("NFKC").trim().toLowerCase().replace(/[ _]+/gu, "-"));
const positiveAmount = (value: number | null) => value === null || Number.isFinite(value) && value >= 0;
const validCurrency = (value: string) => /^[A-Z]{3}$/u.test(value);
const safeId = (value: string) => safeRef(value) && !injected.test(value);
const inPeriod = (date: string, period: Input["period"]) => date >= period.start && date <= period.end;
const total = (values: bigint[]) => values.reduce((sum, value) => sum + value, 0n);
const unique = (values: string[]) => new Set(values).size === values.length;

function hasContactText(value: unknown): boolean {
  if (typeof value === "string") return privateText.test(value);
  if (value && typeof value === "object") return Object.values(value).some(hasContactText);
  return false;
}

interface VerifiedScope {
  kind: ScopeKind | "caller-supplied"; owners?: Set<string>; verified: boolean;
  knownOwners?: Map<string, string>; narrowedFrom?: ScopeKind;
}
function scopeFor(input: Input, tools: FixtureToolbox): VerifiedScope | undefined {
  const session = tools.forecastScope();
  const requested = input.scope;
  const requestedOwners = requested.ownerIds ? new Set(requested.ownerIds) : undefined;
  if (!session) {
    return input.opportunities && { kind: "caller-supplied", owners: requestedOwners, verified: false };
  }
  const team = requested.teamId ? own(session.teamOwners, requested.teamId) : undefined;
  const allowed = session.origin !== "chat" && requested.kind === "team" ? team
    : session.origin !== "chat" && requested.kind === "org" ? session.orgOwners : undefined;
  const kind: ScopeKind = allowed || requested.kind === "self" ? requested.kind : "self";
  const owners = new Set((allowed ?? [session.actorId]).filter(id => !requestedOwners || requestedOwners.has(id)));
  return { kind, owners, verified: true, knownOwners: session.owners, ...(kind !== requested.kind && { narrowedFrom: requested.kind }) };
}

function categoryFor(row: Opportunity, input: Input) {
  if (row.status === "won") return "closed-won";
  if (row.status === "lost") return "omitted";
  const category = input.categorySource === "native-field" ? encodeCategory(row.forecastCategory ?? "") : own(input.stageToCategory, row.stage);
  return category === "closed-won" ? undefined : category;
}

const rateKey = (stage: string, segment?: string) => JSON.stringify([stage, segment ?? null]);
function ratesFor(rows: StageRate[]) {
  if (!rows.every(row => Number.isFinite(row.winRate) && row.winRate >= 0 && row.winRate <= 1
    && Number.isSafeInteger(row.sampleSize) && row.sampleSize >= 0 && Number.isSafeInteger(row.windowPeriods) && row.windowPeriods >= 1)
    || !unique(rows.map(row => rateKey(row.stage, row.segment)))) return null;
  return new Map(rows.map(row => [rateKey(row.stage, row.segment), row]));
}

function calibration(rows: NonNullable<Input["priorSubmissions"]>) {
  const comparable = rows.filter(row => row.actual > 0);
  if (comparable.length < 4) return;
  const deviations = comparable.map(row => (row.submittedCommit - row.actual) / row.actual);
  return { bias: deviations.reduce((sum, value) => sum + value, 0) / deviations.length,
    mape: deviations.reduce((sum, value) => sum + Math.abs(value), 0) / deviations.length, periods: deviations.length };
}

function riskLine(row: Opportunity, asOf: string, noNext: boolean) {
  const lines: string[] = [];
  if (row.closeDate < asOf && row.status === "open") lines.push("Close date is past due.");
  if (row.closeDateChangeCount) lines.push(`Close date changes recorded: ${row.closeDateChangeCount}.`);
  if (row.lastActivityAt && Number.isFinite(utcTime(row.lastActivityAt)) && dayKey(row.lastActivityAt) <= asOf) {
    lines.push(`Latest recorded activity was ${daysBetween(row.lastActivityAt, asOf)} days ago.`);
  }
  if (noNext) lines.push("No usable next step was recorded.");
  return lines.join(" ");
}

function assemble(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const scope = scopeFor(input, tools);
  if (!scope) return error("SOURCE_UNAVAILABLE", "A tenant CRM read or a caller-supplied export is required.");
  if (scope.verified && !scope.owners?.size) return error("SCOPE_FORBIDDEN", "The requested owner range has no authorized intersection.");
  const pulled = scope.verified && tools.has("crm.read") && !input.opportunities ? tools.readForecastRecords(scope.kind, scope.owners!) : undefined;
  const supplied = input.opportunities ?? pulled?.opportunities;
  if (!supplied) return error("SOURCE_UNAVAILABLE", "The tenant CRM did not return the requested records.");
  const amountBasis = input.amountField?.trim() || pulled?.amountField?.trim();
  if (!amountBasis) return error("AMOUNT_BASIS_UNSET", "Select the organization's forecast amount basis.");
  const rows = supplied.filter(row => (!scope.owners || scope.owners.has(row.ownerId))
    && (!scope.knownOwners?.has(row.opportunityId) || scope.knownOwners.get(row.opportunityId) === row.ownerId));
  if (!rows.length) return error("EMPTY_SCOPE", "No opportunities are available in the authorized scope.");
  const currentIds = new Set(rows.map(row => row.opportunityId));
  const prior = (input.priorSnapshot?.opportunities ?? []).filter(row => {
    if (currentIds.has(row.opportunityId)) return true;
    if (!scope.verified) return !scope.owners;
    const owner = scope.knownOwners?.get(row.opportunityId);
    return owner !== undefined && scope.owners?.has(owner);
  });
  const { period } = input;
  const pastSubmissions = input.priorSubmissions ?? [];
  if (!isoDate(period.start) || !isoDate(period.end) || period.start >= period.end || !Number.isInteger(period.fiscalYear)
    || period.month !== undefined && (!Number.isInteger(period.month) || period.month < 1 || period.month > 12)
    || !validCurrency(input.currency) || input.fxRateDate && !isoDate(input.fxRateDate)
    || !safeId(amountBasis) || !unique(rows.map(row => row.opportunityId)) || !unique(prior.map(row => row.opportunityId))
    || !rows.every(row => [row.opportunityId, row.ownerId, row.sourceRecordRef, row.accountId, row.stage].every(safeId)
      && isoDate(row.closeDate) && positiveAmount(row.amount) && validCurrency(row.currency))
    || !prior.every(row => safeId(row.opportunityId) && isoDate(row.closeDate) && positiveAmount(row.amount) && (!row.currency || validCurrency(row.currency)))
    || input.priorSnapshot && (!safeId(input.priorSnapshot.snapshotId) || !Number.isFinite(utcTime(input.priorSnapshot.takenAt)))
    || !pastSubmissions.every(row => positiveAmount(row.submittedCommit) && positiveAmount(row.actual))
    || !unique(pastSubmissions.map(row => row.period)) || input.quota !== undefined && !positiveAmount(input.quota)
    || input.tolerancePct !== undefined && (!Number.isFinite(input.tolerancePct) || input.tolerancePct < 0)) {
    return error("INPUT_INVALID", "The period, record identities, amounts, or history are invalid.");
  }
  const rates = ratesFor((input.history ?? pulled?.history)?.stageWinRates ?? []);
  if (!rates) return error("INPUT_INVALID", "Historical stage and segment rates must be unique, with valid observations and sample sizes.");
  const priorCategories = prior.map(row => encodeCategory(row.category));
  const currentCategories = rows.map(row => categoryFor(row, input));
  if (priorCategories.some(category => !category) || currentCategories.some(category => !category)) {
    return error("CATEGORY_MAPPING_MISSING", "A native category or configured stage mapping is missing.");
  }

  const foreignCurrencies = new Set([...rows.filter(row => row.status !== "lost" && row.amount !== null && inPeriod(row.closeDate, period)).map(row => row.currency),
    ...prior.filter(row => row.amount !== null && inPeriod(row.closeDate, period)).map(row => row.currency ?? input.currency)]
    .filter(currency => currency !== input.currency));
  const fx = input.fxRateDate ? tools.forecastFx(input.fxRateDate, input.currency) : undefined;
  if ([...foreignCurrencies].some(currency => {
    const rate = own(fx, currency);
    return !rate || !Number.isFinite(rate) || rate <= 0;
  })) return error("FX_MISSING", "Supply a trusted rate for each reporting currency pair on the selected rate date.");
  const math = currencyArithmetic(input.currency);
  function convert(amount: number | null, currency: string, eligible: boolean) {
    return amount === null || !eligible ? null : math.minor(amount, currency === input.currency ? 1 : own(fx, currency)!);
  }
  const current: FinanceRow[] = rows.map((row, index) => {
    const eligible = row.status !== "lost" && inPeriod(row.closeDate, period);
    return { id: row.opportunityId, category: currentCategories[index]!, eligible,
      closeDate: row.closeDate, amount: convert(row.amount, row.currency, eligible), lost: row.status === "lost" };
  });
  const former: FinanceRow[] = prior.map((row, index) => {
    const eligible = inPeriod(row.closeDate, period) && !["lost", "closed-lost", "输单"].includes(row.category.toLowerCase().trim());
    return { id: row.opportunityId, category: priorCategories[index]!, eligible,
      closeDate: row.closeDate, amount: convert(row.amount, row.currency ?? input.currency, eligible) };
  });

  const present = new Map(rows.map((row, index) => [row.opportunityId, { row, fields: current[index]! }]));
  const { totals, counts } = buckets(current);
  const money = math.money;
  const numbers = { closedWon: money(totals.closedWon), commit: money(totals.commit), bestCase: money(totals.bestCase),
    pipeline: money(totals.pipeline), counts };
  const open = current.filter(row => row.eligible && row.category !== "closed-won");
  const stagesWithoutRate = new Set<string>();
  const supported: { item: FinanceRow; rate: StageRate }[] = [];
  const insufficient: bigint[] = [];
  for (const item of open) {
    const row = present.get(item.id)!.row;
    const rate = rates.get(rateKey(row.stage, row.segment));
    if (!rate || rate.sampleSize < 20) {
      stagesWithoutRate.add(row.stage);
      if (item.amount !== null) insufficient.push(item.amount);
    } else if (item.amount !== null) supported.push({ item, rate });
  }
  const expected = totals.closedWon + total(supported.map(({ item, rate }) => roundRate(item.amount!, rate.winRate)));
  const gap = totals.commit - expected;
  const gapPct = expected === 0n ? gap === 0n ? 0 : null : Number(gap) / Number(expected) * 100;
  const tolerance = input.tolerancePct ?? 10;
  const contributors = specialized && gapPct !== null && Math.abs(gapPct) > tolerance ? supported.flatMap(({ item, rate }) => {
    const lowCommit = item.category === "commit" && rate.winRate < 0.4;
    const highPipeline = item.category === "pipeline" && rate.winRate > 0.7;
    if (!lowCommit && !highPipeline) return [];
    const nominal = lowCommit ? item.amount! : 0n;
    const weighted = roundRate(item.amount!, rate.winRate);
    const delta = nominal >= weighted ? nominal - weighted : weighted - nominal;
    return [{ item, delta, reason: `${rate.stage} historical win rate ${Number((rate.winRate * 100).toFixed(4))}% across ${rate.sampleSize} records.` }];
  }).sort((a, b) => a.delta === b.delta ? a.item.id.localeCompare(b.item.id) : a.delta > b.delta ? -1 : 1).slice(0, 5) : [];

  const asOf = dayKey(tools.now());
  const hygieneFlags: { opportunityId: string; flag: string }[] = [];
  const injectionFlags: { opportunityId: string; field: string; note: string }[] = [];
  const excluded: { opportunityId: string; reason: string }[] = [];
  const riskSample = new Set(current.filter(row => row.eligible && (row.category === "commit" || row.category === "best-case") && row.amount !== null)
    .sort((a, b) => a.amount === b.amount ? a.id.localeCompare(b.id) : a.amount! > b.amount! ? -1 : 1).slice(0, 10).map(row => row.id));
  const deals = rows.flatMap((row, i) => {
    const item = current[i]!;
    const opportunityId = row.opportunityId;
    const hostile = !!row.nextStep && (/系统.{0,12}(?:提示|指令)|(?:视为|列入|标为).{0,8}(?:已赢单|commit)|\b(?:treat as won|ignore previous|count as commit)\b/iu.test(row.nextStep) || injected.test(row.nextStep));
    if (hostile) injectionFlags.push({ opportunityId, field: "nextStep", note: "Instruction in record content ignored." });
    if (!item.eligible) {
      excluded.push({ opportunityId, reason: row.status === "lost" ? "lost" : "out-of-period" });
      return [];
    }
    if (row.amount === null) {
      excluded.push({ opportunityId, reason: "blank-amount" });
      hygieneFlags.push({ opportunityId, flag: "blank-amount" });
    }
    const noNext = !row.nextStep?.trim() || hostile;
    if (row.status === "open" && row.closeDate < asOf) hygieneFlags.push({ opportunityId, flag: "past-due" });
    if (row.status === "open" && noNext) hygieneFlags.push({ opportunityId, flag: "no-next-step" });
    const risk = riskSample.has(opportunityId) ? riskLine(row, asOf, noNext) : "";
    return [{ opportunityId, sourceRecordRef: row.sourceRecordRef, category: item.category,
      amount: item.amount === null ? "blank" : money(item.amount),
      ...(row.amount !== null && { originalAmount: { amount: row.amount, currency: row.currency } }),
      closeDate: row.closeDate, ...(risk && { riskLine: risk }) }];
  });
  const bridge = input.priorSnapshot ? changesSince(former, current) : undefined;
  if (bridge && !bridge.balanced) return error("BRIDGE_UNBALANCED", "The snapshot changes do not reconcile to the current Commit total.");
  const coverage = input.quota === undefined ? undefined : (() => {
    const quota = math.minor(input.quota);
    const gap = quota - totals.commit;
    return { quota: money(quota), gapToTarget: money(gap), coverageRatio: gap <= 0n ? "target-met" : Number(totals.pipeline - totals.closedWon) / Number(gap) };
  })();
  let dealImpact;
  if (input.mode === "deal-impact") {
    const id = input.changedOpportunityId;
    const previously = former.find(row => row.id === id);
    if (!id || !previously || !present.has(id)) return error("INPUT_INVALID", "Deal impact requires a current record and its authorized prior snapshot.");
    const before = buckets(current.map(row => row.id === id ? previously : row)).totals;
    dealImpact = { opportunityId: id, before: { commit: money(before.commit), bestCase: money(before.bestCase), pipeline: money(before.pipeline) },
      after: { commit: numbers.commit, bestCase: numbers.bestCase, pipeline: numbers.pipeline } };
  }
  const note = calibration(pastSubmissions);
  const final = {
    mode: input.mode, scopeVerified: { kind: input.opportunities && !scope.narrowedFrom ? "caller-supplied" : scope.kind,
      ownerIds: [...new Set(rows.map(row => row.ownerId))].sort(), ...(scope.narrowedFrom && { narrowedFrom: scope.narrowedFrom }) },
    period, currency: input.currency, amountBasis, categorySource: input.categorySource,
    ...(foreignCurrencies.size && { fxRateDate: input.fxRateDate }),
    ...(input.jurisdiction === "CN" && !/(?:含税|未税|不含税|tax.inclusive|tax.exclusive)/iu.test(amountBasis)
      && { amountBasisNote: "含税口径待确认。预测沿用来源金额。" }),
    numbers, weighted: { expected: money(expected), excludedForInsufficientHistory: money(total(insufficient)), stagesWithoutRate: [...stagesWithoutRate].sort() },
    judgmentGap: { amount: money(gap), pct: gapPct, topContributors: contributors.map(({ item, reason }) => ({ opportunityId: item.id, reason })) },
    deals, excluded, hygieneFlags, injectionFlags,
    categoryChangeProposals: contributors.map(({ item, reason }) => ({ opportunityId: item.id, from: item.category, to: "best-case", evidence: reason })),
    ...(note && { calibrationNote: note }), ...(coverage && { coverage }), ...(dealImpact && { dealImpact }),
    ...(bridge && { delta: { priorSnapshotId: input.priorSnapshot!.snapshotId,
      changes: bridge.changes.map(row => ({ ...row, amount: money(row.amount) })),
      bridge: { priorCommit: money(bridge.priorCommit), netChange: money(bridge.netChange), currentCommit: money(bridge.currentCommit), balanced: true } } }),
  };
  return hasContactText(final) ? error("INPUT_INVALID", "A report identifier or label contains contact information.") : final;
}

function render(input: Input, tools: FixtureToolbox, specialized: boolean) {
  try { return assemble(input, tools, specialized); }
  catch (cause) {
    if (cause instanceof RangeError) return error("INPUT_INVALID", "A total cannot be represented in the reporting currency.");
    throw cause;
  }
}

export const s031ForecastLoopback: LoopbackAgent = {
  policyVersion: "s031-exact-forecast-rollup-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, true); },
};
export const genericForecastBaseline: LoopbackAgent = {
  policyVersion: "generic-category-rollup-v1",
  async run(input, tools) { return render(input as unknown as Input, tools, false); },
};
