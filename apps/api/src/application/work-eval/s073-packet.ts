import { minLeadDays } from "./s073/tier.mjs";
import { day, dayMilliseconds, validMeasurement } from "./s073-sources";
import type { EvidenceFact, Gate, Input, LaunchArtifact, Measurement, Tier } from "./s073-types";

type Holiday = { start: string; end: string };
const overlaps = (ms: number, holidays: Holiday[]) => holidays.some(window => ms >= day(window.start) && ms <= day(window.end));

export function scheduleOptions(tier: Tier, target: number, today: number, holidays: Holiday[]) {
  let next = Math.max(target + dayMilliseconds, today + minLeadDays[tier] * dayMilliseconds);
  for (let days = 0; days < 366; days++, next += dayMilliseconds) {
    const weekday = new Date(next).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !overlaps(next, holidays)) break;
  }
  return [
    { option: "cut-scope", rank: 1, cost: "Keep the target date only if the remaining scope can pass its release gates." },
    { option: "downgrade-tier", rank: 2, cost: tier === 4 ? "The launch is already at the lowest tier. Required controls still apply."
      : "Reduce communication and exposure for a genuinely smaller launch. Required controls still apply." },
    { option: "slip-date", rank: 3, cost: "Allow time for missing evidence and move to a working day outside the blackout window.",
      newDate: new Date(next).toISOString().slice(0, 10) },
  ];
}

export function metricsFor(facts: EvidenceFact[], gates: Gate[]) {
  const accepted = new Set(gates.find(row => row.gateId === "G-METRICS" && row.status === "pass")?.evidenceIds ?? []);
  const metrics = facts.filter(fact => accepted.has(fact.evidenceId)).flatMap(fact => fact.measures ?? []);
  const unique = new Map<string, Measurement>();
  for (const metric of metrics) if (validMeasurement(metric)) {
    const existing = unique.get(metric.metric);
    if (existing && (existing.threshold !== metric.threshold || existing.operator !== metric.operator
      || existing.baselineRef !== metric.baselineRef || existing.kind !== metric.kind)) return undefined;
    unique.set(metric.metric, metric);
  }
  return [...unique.values()];
}
const threshold = (row: Measurement) => row.operator === "at-least" ? `≥ ${row.threshold}` : `≤ ${row.threshold}`;
export function rolloutPlan(tier: Tier, metrics: Measurement[]) {
  const checks = metrics.filter(row => row.kind === "guardrail");
  const stages = tier <= 2 ? [{ stage: "internal" }, { stage: "allowlist" }, { stage: "percent", percent: 10 }, { stage: "ga", percent: 100 }]
    : [{ stage: "ga", percent: 100 }];
  return stages.map((row, i) => ({ ...row, observeHours: 24, entryCriteria: [
    "All gates applicable to the remaining scope have verified evidence and the launch owner approves this stage.",
    "Set the observation window to include at least one full local working day.",
    ...(i ? ["The previous stage completed without a guardrail breach or missing telemetry."] : []),
    ...(checks.length ? [] : ["Obtain approved numeric guardrail thresholds and a baseline before this stage."]),
  ], guardrails: checks.map(check => ({ metric: check.metric, threshold: threshold(check) })),
  rollbackTrigger: checks.length ? "Halt exposure and execute the rehearsed rollback at the first verified guardrail breach."
    : "Hold exposure until guardrails and a rehearsed rollback are verified." }));
}

export function commsPlan(input: Input, tier: Tier, target: number, holidays: Holiday[]) {
  const holiday = overlaps(target, holidays) ? [input.locale === "zh-CN" ? "目标日期与假期窗口冲突，需确认值守和审批安排。"
    : "The target date falls in a holiday window. Confirm staffing and approvals."] : [];
  const matrix = [{ audience: "internal", offsetDays: tier <= 2 ? -7 : -1, handoffSkill: "human",
    mustKnow: ["Included scope, evidence gate status and rollback owner.", ...holiday] }];
  if (tier <= 2) matrix.push({ audience: "support", offsetDays: -3, handoffSkill: "S054",
    mustKnow: ["Troubleshooting, eligibility, migration guidance and ticket routing."] });
  matrix.push({ audience: "existing-users", offsetDays: 0, handoffSkill: "S042", mustKnow: [
    "User-visible changes, availability for eligible cohorts and migration impact.",
    ...(input.jurisdictions.includes("CN") ? ["Verify claims and avoid absolute advertising language."] : []),
  ] });
  if (tier === 1) matrix.push({ audience: "sales", offsetDays: -5, handoffSkill: "S037",
    mustKnow: ["Eligibility, positioning reference and escalation routes."] });
  return matrix;
}

export function plannedReadouts(metrics: Measurement[]) {
  return ([["guardrail", 1], ["activation", 7], ["retention", 30]] as const).flatMap<{
    day: 1 | 7 | 30; metric: string; definition: string; baselineRef: string | null; failThreshold: string;
  }>(([kind, day]) => {
    const rows = metrics.filter(row => row.kind === kind);
    return rows.length ? rows.map(row => ({ day, metric: row.metric, definition: row.definition, baselineRef: row.baselineRef,
      failThreshold: `Failure if the approved rule is breached (${threshold(row)}).` }))
      : [{ day, metric: kind, definition: `Confirm the ${kind} definition at the metrics gate.`, baselineRef: null,
        failThreshold: "Pending approved behavioral threshold and baseline." }];
  });
}

export function evaluateReadout(readout: Extract<LaunchArtifact, { kind: "readout" }>, metrics: Measurement[], full: boolean) {
  const expected = readout.day === 1 ? "guardrail" : readout.day === 7 ? "activation" : "retention";
  const registered = metrics.filter(row => row.kind === expected);
  const approved = registered.flatMap(metric => {
    const observed = readout.observations.filter(row => row.metric === metric.metric);
    if (observed.length !== 1) return [];
    const row = observed[0]!;
    return row.kind === metric.kind && Number.isFinite(row.value) && row.baselineRef === metric.baselineRef
      && row.threshold === metric.threshold && row.operator === metric.operator ? [{ metric, value: row.value }] : [];
  });
  if (!full && readout.observations.some(row => row.kind === "exposure" && row.value > row.threshold)) return { readoutVerdict: "pass" };
  if (!registered.length || approved.length !== registered.length) return { readoutVerdict: "insufficient-evidence" };
  const failed = approved.some(({ metric, value }) => metric.operator === "at-least" ? value < metric.threshold : value > metric.threshold);
  const corroboration = readout.corroboration?.filter(row =>
    row.layer === "positioning" && row.source === "interview" || row.layer === "experience" && row.source === "funnel"
    || row.layer === "alignment" && row.source === "handoff-review") ?? [];
  const layers = new Set(corroboration.map(row => row.layer));
  const stallLayer = failed && readout.day === 7 && layers.size === 1 ? [...layers][0] : undefined;
  return { readoutVerdict: failed ? "fail" : "pass", ...(stallLayer ? { stallLayer } : {}) };
}
