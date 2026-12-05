import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { bucket, days, formatter, localDay } from "./s168-calendar";
import { businessClock, duration, isoWeek, measureTickets, percentile, percentiles } from "./s194-calculations";
import { resolveOps } from "./s194-sources";
import type { Input } from "./s194-types";
import { instant, isoDay, validRef } from "./source-values";

const minute = 60_000;
function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const verified = resolveOps(input, tools);
  if ("error" in verified) return verified;
  const { definitions, sla: policy, calendar, start, end, catalog, historyFrom, incidents, staffing } = verified;
  const { measures, dataQuality } = measureTickets(input.tickets, definitions, policy, end);
  const zh = input.timeZone === "Asia/Shanghai";
  const inside = (at: number) => at >= start && at <= end;
  const open = measures.filter(row => row.openAtEnd);
  const closed = measures.filter(row => row.closed !== undefined && inside(row.closed));
  const entered = measures.filter(row => inside(row.opened));
  const byOwnerState = { waitingOnUs: 0, waitingOnCustomer: 0, waitingOnThirdParty: 0 };
  const edges = [...new Set(input.ageBuckets ?? definitions.ageBuckets)].filter(edge => Number.isInteger(edge) && edge >= 0).sort((a,b)=>a-b);
  const ageDistribution = [...edges.map((edge,index) => ({ bucket: index === 0 ? "0-" + edge + "d" : (edges[index-1]! + 1) + "-" + edge + "d", count: 0 })),
    { bucket: edges.length ? ">" + edges.at(-1) + "d" : "all", count: 0 }];
  let oldest: typeof open[number] | undefined;
  let oldestAge = -1;
  const gapNotes: string[] = [];
  for (const row of open) {
    byOwnerState[row.owner]++;
    if (row.owner !== "waitingOnUs") continue;
    const age = duration(row.opened, end, row.resolutionPauses);
    const index = edges.findIndex(edge => Math.floor(age / days) <= edge);
    ageDistribution[index < 0 ? ageDistribution.length - 1 : index]!.count++;
    if (age > oldestAge || age === oldestAge && oldest && row.ticket.ticketId < oldest.ticket.ticketId) { oldestAge = age; oldest = row; }
  }
  const backlog = { total: open.length, byOwnerState, ageDistribution, ...(oldest ? { oldestOpenTicketId: oldest.ticket.ticketId } : {}) };
  const clock = businessClock(policy, calendar, entered.reduce((earliest, row) => Math.min(earliest, row.opened), start), end);
  const layers = new Map<string, { due: number; met: number }>();
  const minN = Math.max(definitions.minN, input.minN ?? 0);
  for (const row of entered) {
    const tier = row.ticket.accountTier ?? "standard";
    const target = Object.hasOwn(policy.tiers, tier) && validRef(tier) ? policy.tiers[tier]?.[row.ticket.priority] : undefined;
    if (!clock || typeof target !== "number" || !Number.isFinite(target) || target <= 0) continue;
    const pauses = row.slaPauses;
    const met = row.response !== undefined && (row.closed === undefined || row.response <= row.closed)
      && duration(row.opened, row.response, pauses, clock) <= target * 60 * minute;
    const deadlineReached = duration(row.opened, row.closed ?? end, pauses, clock) >= target * 60 * minute;
    const included = row.closed !== undefined || deadlineReached || !full;
    const layer = tier + "/" + row.ticket.priority;
    const counts = layers.get(layer) ?? { due: 0, met: 0 };
    if (included) {
      counts.due++;
      if (met) counts.met++;
    }
    layers.set(layer, counts);
  }
  if (!clock) gapNotes.push("sla-calendar-unavailable");
  const sla = [...layers].sort(([a],[b])=>a.localeCompare(b)).map(([layer,count]) => ({
    layer, ...count, rate: count.due >= minN ? count.met / count.due : "n-too-small",
  }));
  const frt = entered.flatMap(row => row.response === undefined ? [] : [(row.response - row.opened) / minute]);
  const durationRows = closed.map(row => ({ id: row.ticket.ticketId,
    value: duration(row.opened, row.closed!, row.resolutionPauses) / minute }));
  const durations = { frt: percentiles(frt), resolution: percentiles(durationRows.map(row => row.value)),
    longTail: durationRows.filter(row => row.value > definitions.longTailMinutes).map(row => row.id).sort() };
  const reopenCohort = measures.flatMap(row => row.closingEvents.filter(at => inside(at) && at + definitions.reopenWindowDays * days <= end)
    .map(at => ({ reopened: row.reopens.some(reopen => reopen > at && reopen <= at + definitions.reopenWindowDays * days) })));
  const reopenRate = reopenCohort.length ? reopenCohort.filter(row => row.reopened).length / reopenCohort.length : "definition-missing";
  if (!reopenCohort.length) gapNotes.push("reopen-observation-window-incomplete");

  const invited = measures.filter(row => row.ticket.csatInvitedAt ? inside(instant(row.ticket.csatInvitedAt))
    : definitions.invitesOnClose && row.closed !== undefined && inside(row.closed));
  const scores = invited.flatMap(row => {
    const answer = row.ticket.csat;
    const at = answer ? instant(answer.at) : NaN;
    const sent = row.ticket.csatInvitedAt ? instant(row.ticket.csatInvitedAt) : row.closed ?? end;
    return answer && inside(at) && at >= sent && Number.isFinite(answer.score) && answer.score >= 1 && answer.score <= 5 ? [answer.score] : [];
  });
  const csat = { n: scores.length, responseRate: invited.length ? scores.length / invited.length : 0,
    ...(scores.length < Math.max(30, definitions.csatMin, minN) ? { note: "n-below-min" }
      : { mean: scores.reduce((sum, score) => sum + score, 0) / scores.length }) };
  if (!invited.length) gapNotes.push("csat-invitations-unavailable");

  const local = formatter(input.timeZone);
  const week = (at: number) => isoWeek(localDay(at, local));
  const begin = isoDay(bucket(localDay(start, local), "W").at);
  const finish = isoDay(localDay(end, local));
  const weeks = new Map<string, { inflow: number; closed: number; reopens: number; frt: number[] }>();
  for (let cursor = begin; cursor <= finish; cursor += days) {
    weeks.set(isoWeek(new Date(cursor).toISOString().slice(0, 10)), { inflow: 0, closed: 0, reopens: 0, frt: [] });
  }
  for (const row of measures) {
    const opened = inside(row.opened) ? weeks.get(week(row.opened)) : undefined;
    if (opened) {
      opened.inflow++;
      if (row.response !== undefined) opened.frt.push((row.response - row.opened) / minute);
    }
    for (const at of row.closingEvents) if (inside(at)) {
      const slot = weeks.get(week(at));
      if (slot) slot.closed++;
    }
    for (const at of row.reopens) if (inside(at)) {
      const slot = weeks.get(week(at));
      if (slot) slot.reopens++;
    }
  }
  const holidayWeeks = new Set(calendar?.holidayWeeks);
  const historyLimit = Math.max(1, Math.min(input.historyWeeks ?? 12, 52));
  const pastVolume: number[] = [];
  const pastFRT: number[] = [];
  const knownFrom = isoDay(localDay(Number.isFinite(historyFrom) ? historyFrom : start, local));
  const isHoliday = (key: string) => holidayWeeks.has(key);
  const findings: { metric: string; change: string; significance: string; evidenceRef: string }[] = [];
  const baselineRef = input.metricDefinitionsRef ?? "metric-definitions";
  const planSlots = new Map(staffing.map(row => [row.week + "/" + row.queueId, row]));
  const flow = [...weeks].map(([key, row], index) => {
    const holidayWeek = isHoliday(key);
    const volumeHistory = pastVolume.slice(-historyLimit);
    const frtHistory = pastFRT.slice(-historyLimit);
    const surge = !holidayWeek && volumeHistory.length >= 8 && row.inflow > (percentile(volumeHistory, 0.9) ?? Infinity);
    const current = percentile(row.frt, 0.9);
    const prior = frtHistory.at(-1);
    if (!holidayWeek && current !== undefined && prior !== undefined && current !== prior) {
      const notable = frtHistory.length >= 8 && (current > (percentile(frtHistory, .9) ?? Infinity) || current < (percentile(frtHistory, .1) ?? 0));
      findings.push({ metric: "frt.p90", change: current > prior ? "increased" : "decreased",
        significance: frtHistory.length < 8 ? "insufficient-history" : notable ? "notable" : "within-normal", evidenceRef: baselineRef });
    }
    if (surge) findings.push({ metric: "inflow", change: "above historical p90", significance: "notable",
      evidenceRef: incidents.find(item => item.week === key)?.ref ?? baselineRef });
    if (!holidayWeek && Math.max(knownFrom, isoDay(localDay(start, local))) <= begin + index * 7 * days
      && isoWeek(localDay(end, local)) !== key) {
      pastVolume.push(row.inflow);
      if (current !== undefined) pastFRT.push(current);
    }
    const fteRows = verified.queues.flatMap(queue => { const item = planSlots.get(key + "/" + queue); return item ? [item] : []; });
    return { week: key, inflow: row.inflow, closed: row.closed, backlogDelta: row.inflow + row.reopens - row.closed, surge,
      ...(holidayWeek ? { holidayWeek } : {}), ...(fteRows.length === verified.queues.length
        ? { fte: fteRows.reduce((sum, item) => sum + item.fte, 0) } : {}) };
  });
  const categories = new Map<string, number>();
  for (const { ticket } of entered) {
    const key = ticket.category;
    if (key && Object.hasOwn(definitions.categoryLabels, key)) categories.set(key, (categories.get(key) ?? 0) + 1);
  }
  const gapFor = (index: string[]) => [...categories].sort(([a], [b]) => a.localeCompare(b)).flatMap(([key, count]) => {
    const theme = definitions.categoryLabels[key];
    return theme && !/忽略|关闭所有|\bignore\b|@/iu.test(theme) && count >= definitions.kbThreshold && !index.includes(key)
      ? [{ theme, ticketCount: count }] : [];
  });
  const kbGaps = catalog ? gapFor(catalog.kbCategories) : [];
  const macroGaps = catalog ? gapFor(catalog.macroCategories) : [];
  if (!catalog) gapNotes.push("coverage-catalog-unavailable");
  const recommendations = [
    ...kbGaps.map(() => ({ action: "add-kb", evidenceRef: definitions.catalogRef, expectedMetric: "repeat-ticket-volume" })),
    ...macroGaps.map(() => ({ action: "add-macro", evidenceRef: definitions.catalogRef, expectedMetric: "first-response-time" })),
  ];
  if (input.userRequest || input.scope.selfOnly) gapNotes.push(zh ? "个人级排行需要显式授权。" : "Individual rankings require explicit authorization.");
  return { mode: input.mode, period: input.period, definitionsVersion: definitions.version, slaPolicyVersion: policy.version, backlog, sla, durations,
    reopenRate, csat, flow, findings, kbGaps, macroGaps, recommendations,
    handoffs: [...(kbGaps.length ? [{ to: "S190", reason: "kb-coverage-gap" }] : []), ...(macroGaps.length ? [{ to: "S188", reason: "macro-coverage-gap" }] : [])],
    dataQuality, limitations: gapNotes };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s194SupportOpsLoopback = agent("s194-support-operations-v1", true);
export const genericSupportOpsBaseline = agent("generic-support-operations-v1", false);
