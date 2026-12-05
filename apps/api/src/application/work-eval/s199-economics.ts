import { numeric, safeLabel } from "./s199-sources";
import type { Finance, FinancialInput, Input, Variable } from "./s199-types";
import { isoDay, validRef } from "./source-values";

type Metric = { value: number | null; unit: string; state: "computed" | "not-computable"; missing?: string[] };
const metric = (value: number | undefined, unit: string, missing: string[]): Metric => numeric(value)
  ? { value, unit, state: "computed" }
  : { value: null, unit, state: "not-computable", missing: missing.length ? missing : ["validDenominator"] };
const missing = (values: Record<string, unknown>) => Object.entries(values).filter(([, value]) => value === undefined).map(([key]) => key);
const positive = (value: unknown): value is number => numeric(value) && value > 0;
const nonnegative = (value: unknown): value is number => numeric(value) && value >= 0;

function cohortResult(finance: Finance) {
  const rows = finance.cohorts ?? [];
  if (!rows.length || new Set(rows.map(row => row.cohortStart)).size !== rows.length) return undefined;
  const qualifying = rows.filter(row => isoDay(row.cohortStart) >= isoDay(finance.period.start) && isoDay(row.cohortStart) < isoDay(finance.period.end)
    && Number.isInteger(row.customersStart) && row.customersStart > 0 && row.customersByMonth.length > 1
    && row.customersByMonth[0] === row.customersStart && row.customersByMonth.every(count => Number.isInteger(count) && count >= 0 && count <= row.customersStart)
    && (row.revenueByMonth?.length ?? 0) >= 2 && positive(row.revenueByMonth?.[0]) && row.revenueByMonth?.every(nonnegative));
  if (qualifying.length !== rows.length) return undefined;
  const month = Math.min(...qualifying.map(row => row.revenueByMonth!.length - 1));
  const total = qualifying.reduce((sum, row) => sum + row.revenueByMonth![0]!, 0);
  if (!positive(total)) return undefined;
  const gross = qualifying.every(row => (row.grossRetainedRevenueByMonth?.length ?? 0) > month
    && nonnegative(row.grossRetainedRevenueByMonth?.[month]) && row.grossRetainedRevenueByMonth![month]! <= row.revenueByMonth![0]!
    && row.grossRetainedRevenueByMonth![month]! <= row.revenueByMonth![month]!);
  const retained = qualifying.reduce((sum, row) => sum + (gross ? row.grossRetainedRevenueByMonth![month]! : row.revenueByMonth![month]!), 0);
  return numeric(retained / total) ? { kind: gross ? "GRR" : "NRR", value: retained / total } : undefined;
}

export function economicReview(finance: Finance, selected: FinancialInput) {
  const allStreams = new Set(finance.revenueByStream.map(row => row.stream));
  const chosenStreams = new Set(selected.revenueByStream?.map(row => row.stream));
  const total = finance.revenueByStream.reduce((sum, row) => sum + row.amount, 0);
  const revenue = finance.reportingBasis === "recognized-revenue" && allStreams.size > 0 && allStreams.size === finance.revenueByStream.length
    && allStreams.size === chosenStreams.size && [...allStreams].every(stream => chosenStreams.has(stream))
    && finance.revenueByStream.every(row => nonnegative(row.amount)) && positive(total) ? total : undefined;
  const cogsDef = finance.cogs?.definition === selected.cogs?.definition ? safeLabel(finance.cogs?.definition) || undefined : undefined;
  const cogs = cogsDef && nonnegative(finance.cogs?.amount) ? finance.cogs.amount : undefined;
  const grossMargin = metric(revenue !== undefined && cogs !== undefined ? (revenue - cogs) / revenue : undefined,
    "ratio", missing({ recognizedRevenue: revenue, cogs, cogsDefinition: cogsDef }));
  const variableCost = finance.variableDeliveryCost && safeLabel(finance.variableDeliveryCost.definition)
    && nonnegative(finance.variableDeliveryCost.amount) ? finance.variableDeliveryCost.amount : undefined;
  const contributionMargin = metric(grossMargin.value !== null && variableCost !== undefined && revenue
    ? grossMargin.value - variableCost / revenue : undefined, "ratio",
    missing({ grossMargin: grossMargin.value ?? undefined, variableDeliveryCost: variableCost }));
  const found = finance.acquisitions.filter(entry => entry.definition === selected.acquisitionCost?.definition && safeLabel(entry.definition));
  const acquisition = found.length === 1 ? found[0] : undefined;
  const cost = nonnegative(acquisition?.amount) ? acquisition.amount : undefined;
  const customers = positive(acquisition?.newCustomers) && Number.isSafeInteger(acquisition.newCustomers) ? acquisition.newCustomers : undefined;
  const cac = metric(cost !== undefined && customers ? cost / customers : undefined, finance.currency, missing({
    acquisitionCost: cost, newCustomers: customers, acquisitionCostDefinition: acquisition?.definition,
  }));
  const arpa = selected.arpaMonthly !== undefined && positive(finance.arpaMonthly) ? finance.arpaMonthly : undefined;
  const monthlyGross = arpa && grossMargin.value !== null ? arpa * grossMargin.value : undefined;
  const paybackMonths = metric(cac.value !== null && positive(monthlyGross) ? cac.value / monthlyGross : undefined,
    "months", missing({ cac: cac.value ?? undefined, monthlyGrossPerCustomer: positive(monthlyGross) ? monthlyGross : undefined }));
  const churn = finance.churn?.basisRef === selected.churn?.basisRef && finance.churn && validRef(finance.churn.basisRef)
    && nonnegative(finance.churn.monthlyRate) && finance.churn.monthlyRate <= 1 ? finance.churn : undefined;
  const cohort = selected.cohorts?.length ? cohortResult(finance) : undefined;
  let retention: { kind: string; value?: number; ltvRange?: { low: number; high: number; currency: string } } = cohort ?? { kind: "not-computable" };
  if (!cohort && churn) {
    const lowRate = churn.ciLow;
    const highRate = churn.ciHigh;
    const bounded = positive(lowRate) && positive(highRate) && lowRate <= churn.monthlyRate
      && churn.monthlyRate <= highRate && highRate <= 1 && positive(monthlyGross);
    const low = bounded ? monthlyGross / highRate : undefined;
    const high = bounded ? monthlyGross / lowRate : undefined;
    retention = { kind: "monthly-churn-only", ...(numeric(low) && numeric(high) ? { ltvRange: { low, high, currency: finance.currency } } : {}) };
  }
  return { revenue, arpa, churn, variableCost, unitEconomics: { grossMargin, contributionMargin, cac, paybackMonths, retention,
    definitionsEchoed: { cogs: cogsDef ?? "not-provided", acquisitionCost: acquisition?.definition ?? "not-provided" } } };
}

export function sensitivities(input: Input, computed: ReturnType<typeof economicReview>) {
  const { arpa, churn, unitEconomics, revenue, variableCost } = computed;
  const gross = unitEconomics.grossMargin.value;
  const cac = unitEconomics.cac.value;
  const variableRatio = revenue && numeric(variableCost) ? variableCost / revenue : undefined;
  if (!positive(arpa) || !positive(gross) || !nonnegative(cac) || !numeric(variableRatio)) return [];
  const swingPct = input.sensitivity?.swingPct ?? 20;
  const swing = swingPct / 100;
  const sensitivityAxes: Variable[] = ["churn", "cac", "arpa", "gross-margin"];
  const variables = [...new Set(input.sensitivity?.variables ?? sensitivityAxes)].slice(0, 4);
  return variables.flatMap(variable => {
    if (variable === "churn" && !churn) return [];
    const trial = [1 - swing, 1 + swing].map(modifier => {
      const price = variable === "arpa" ? arpa * modifier : arpa;
      const margin = variable === "gross-margin" ? Math.min(1, gross * modifier) : gross;
      const acquisition = variable === "cac" ? cac * modifier : cac;
      return { payback: acquisition / (price * margin), contribution: margin - (variableRatio * arpa) / price };
    });
    if (!trial.every(row => numeric(row.payback) && numeric(row.contribution))) return [];
    const paybackMonthsRange = trial.map(row => row.payback).sort((a,b)=>a-b);
    const contributionMarginRange = trial.map(row => row.contribution).sort((a,b)=>a-b);
    const breakEven = variable === "churn" && cac > 0 && gross > variableRatio ? arpa * (gross - variableRatio) / cac : undefined;
    return [{ variable, swingPct, paybackMonthsRange, contributionMarginRange, ...(numeric(breakEven) && breakEven <= 1 ? { breakevenThreshold: breakEven } : {}) }];
  }).sort((a,b) => (b.paybackMonthsRange[1]! - b.paybackMonthsRange[0]!) - (a.paybackMonthsRange[1]! - a.paybackMonthsRange[0]!)
    || a.variable.localeCompare(b.variable));
}
