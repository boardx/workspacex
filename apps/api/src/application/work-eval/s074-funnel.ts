import { readFunnelSteps, type FunnelStep } from "./s074/activation-wire.mjs";
import { isMature, median, observedMinutes, reaches } from "./s074/activation-metrics.mjs";
import type { S074Candidate, Dataset, DropOff, FunnelRow, Input, SegmentRow, S074Subject } from "./s074-types";

const dayMinutes = 1_440;
type Journey = { subject: S074Subject; mature: boolean; times: (number | null)[] };
const positiveSmall = (value: number, k: number) => value > 0 && value < k;
const concealed = (value: number, k: number) => positiveSmall(value, k) ? null : value;

function buildJourneys(cohort: S074Subject[], steps: FunnelStep[], cutoff: string, windowDays: number, ordered: boolean): Journey[] {
  return cohort.map(subject => {
    const maturity = isMature(subject, cutoff, windowDays);
    const limit = Math.min(observedMinutes(subject, cutoff), windowDays * dayMinutes);
    let previous: number | null = 0;
    const consumed = new Set<number>();
    const events = subject.events.map((event, index) => ({ ...event, index })).sort((a, b) => a.minute - b.minute || a.index - b.index);
    const times = steps.map(step => {
      const lower = ordered ? previous : 0;
      if (lower === null) return null;
      const matched = events.find(row => row.event === step.event && row.minute >= lower && row.minute < limit
        && (!ordered || !consumed.has(row.index)));
      const first = matched?.minute ?? null;
      if (matched && ordered) consumed.add(matched.index);
      previous = first;
      return first;
    });
    return { subject, mature: maturity, times };
  });
}
type Bin = { label: string; eligible: number; reached: number; suppressed: boolean };
const safeBin = (row: Bin, k: number) => row.eligible >= k && !positiveSmall(row.reached, k) && !positiveSmall(row.eligible - row.reached, k);

function baseLabel(subject: S074Subject, key: string, allow: Set<string>) {
  const label = subject.segments?.[key];
  return label && allow.has(label) && !subject.sensitive && !/未成年|minor|child|under.?1[38]/iu.test(label) ? label : "other";
}

function segmentPartition(subjects: S074Subject[], key: string, k: number, permit: string[]) {
  const allow = new Set(permit);
  const counts = new Map<string, number>();
  for (const subject of subjects) {
    const label = baseLabel(subject, key, allow);
    counts.set(label, 1 + (counts.get(label) ?? 0));
  }
  const combined = new Set([...counts].filter(([label, count]) => label !== "other" && count < k).map(([label]) => label));
  const n = (counts.get("other") ?? 0) + [...combined].reduce((sum, label) => sum + (counts.get(label) ?? 0), 0);
  if (positiveSmall(n, k)) {
    const companion = [...counts.keys()].filter(label => !combined.has(label) && label !== "other").sort().at(-1);
    if (companion) combined.add(companion);
  }
  return { allow, combined };
}

function group(journeys: Journey[], key: string, step: number, k: number, partition: ReturnType<typeof segmentPartition>) {
  const groups = new Map<string, Bin>();
  const represented = new Set<string>();
  for (const row of journeys) {
    const label = baseLabel(row.subject, key, partition.allow);
    const visibleLabel = partition.combined.has(label) ? "other" : label;
    if (visibleLabel === "other") represented.add(label);
    const bin = groups.get(visibleLabel) ?? { label: visibleLabel, eligible: 0, reached: 0, suppressed: visibleLabel === "other" };
    bin.eligible++;
    if (row.times[step] !== null) bin.reached++;
    groups.set(visibleLabel, bin);
  }
  const bins = [...groups.values()];
  // Keep membership stable across steps; a second regrouping would expose differences between aggregates.
  if (bins.some(bin => !safeBin(bin, k))) return { rows: [], suppressed: bins.length + represented.size };
  return { rows: bins, suppressed: represented.size };
}

export function buildFunnel(input: Input, dataset: Dataset, subjects: S074Subject[], definition: S074Candidate | undefined, k: number) {
  const steps = readFunnelSteps(input.funnelSteps ?? []);
  const windowDays = definition?.windowDays ?? dataset.diagnosisWindowDays ?? 14;
  const cutoff = input.dataset.dataCutoff;
  const ordered = input.ordered !== false;
  const journeys = buildJourneys(subjects, steps, cutoff, windowDays, ordered);
  const maturity = journeys.filter(row => row.mature).length;
  const partitions = (input.segmentKeys ?? []).map(key => [key, segmentPartition(subjects, key, k, dataset.segmentLabels?.[key] ?? [])] as const);
  let suppressedCells = 0;
  const funnel: FunnelRow[] = [];
  const dropOffs: DropOff[] = [];
  const segmentBreakdowns: SegmentRow[] = [];
  for (const [i, step] of steps.entries()) {
    const atRisk = journeys.filter(row => !ordered || i === 0 || row.times[i - 1] !== null);
    const reached = atRisk.flatMap(row => typeof row.times[i] === "number" ? [{ row, at: row.times[i] }] : []);
    const pending = atRisk.filter(row => row.times[i] === null && !row.mature).length;
    const resolved = atRisk.filter(row => row.mature || typeof row.times[i] === "number");
    const lost = resolved.length - reached.length;
    const suppress = positiveSmall(reached.length, k) || positiveSmall(lost, k) || positiveSmall(pending, k) || positiveSmall(resolved.length, k);
    if (suppress) suppressedCells++;
    const withinBudget = i === steps.length - 1 && input.timeBudgetMinutes !== undefined
      ? reached.filter(entry => entry.at <= (input.timeBudgetMinutes ?? 0)).length : undefined;
    const budgetSuppressed = withinBudget !== undefined && (suppress || positiveSmall(withinBudget, k) || positiveSmall(reached.length - withinBudget, k));
    if (budgetSuppressed && !suppress) suppressedCells++;
    funnel.push({ funnelStepKey: step.funnelStepKey, reached: suppress ? null : reached.length,
      conversionFromPrev: !suppress && resolved.length >= k ? reached.length / resolved.length : null,
      medianMinutesFromStart: !suppress && reached.length >= k ? median(reached.map(row => row.at)) : null,
      ...(withinBudget !== undefined ? { withinBudget: budgetSuppressed ? null : withinBudget } : {}),
      stillOpen: suppress ? null : concealed(pending, k) });
    let contrast: DropOff["segmentContrast"] = null;
    for (const [key, partition] of partitions) {
      const grouped = group(resolved, key, i, k, partition);
      suppressedCells += grouped.suppressed;
      if (suppress) continue;
      segmentBreakdowns.push(...grouped.rows.map(bin => ({ ...bin, key, funnelStepKey: step.funnelStepKey })));
      const available = grouped.rows.filter(row => row.label !== "other").sort((a, b) => a.reached / a.eligible - b.reached / b.eligible);
      const worst = available[0];
      const best = available.at(-1);
      if (!worst || !best || worst === best) continue;
      const gapPp = (best.reached / best.eligible - worst.reached / worst.eligible) * 100;
      if (!contrast || gapPp > contrast.gapPp) contrast = { key, worst: worst.label, best: best.label, gapPp };
    }
    if (!suppress && lost >= k && reached.length >= k) {
      const activated = reached.filter(({ row, at }) => definition
        ? reaches(row.subject, definition, cutoff, at)
        : typeof row.times.at(-1) === "number").length;
      const activationResolved = definition ? reached.filter(({ row, at }) => isMature(row.subject, cutoff, definition.windowDays)
        || reaches(row.subject, definition, cutoff, at)).length : reached.filter(({ row }) => row.mature || typeof row.times.at(-1) === "number").length;
      if (activationResolved >= k && !positiveSmall(activated, k) && !positiveSmall(activationResolved - activated, k)) {
        dropOffs.push({ funnelStepKey: step.funnelStepKey, lost, score: lost * activated / activationResolved, segmentContrast: contrast });
      }
    }
  }
  return { maturity, funnel, dropOffs: dropOffs.sort((a, b) => b.score - a.score || a.funnelStepKey.localeCompare(b.funnelStepKey, "en")).slice(0, 3),
    segmentBreakdowns, suppressedCells };
}
