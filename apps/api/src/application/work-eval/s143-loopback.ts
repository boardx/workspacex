import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox, WorkCalendarFixture } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type DateRange = { low: string; high: string };
type Status = "green" | "yellow" | "red" | "unknown" | "needs-human-judgment";
type Reason = "critical-path-slip" | "unapproved-scope-growth" | "effort-overrun" | "high-risk-open" | "dependency-blocked" | "no-baseline" | "stale-data";
type Item = { taskId: string; workstreamId: string; status: string; dueAt?: string; completedAt?: string;
  weight?: number; blockedBy?: string[]; originRefs?: string[] };
type Stream = { workstreamId: string };
type Effort = { workstreamId?: string; actual: number; unit: "person-days" | "currency"; sourceRef: string };
type Rules = { scheduleYellowDays?: number; scheduleRedDays?: number; effortYellowPct?: number; effortRedPct?: number; staleAfterDays?: number };
type Baseline = { workstreamId: string; confirmedBy: string; confirmedAt: string; scopeItems: string[]; plannedEffortPersonDays?: number;
  milestones: { milestoneId: string; baselineDate: string; critical: boolean }[];
  plannedItems?: { taskId: string; plannedAt: string; weight?: number }[] };
type Board = { asOf: string; completeScope?: boolean; ownerRoles?: Record<string, string>;
  milestones?: Record<string, { completedAt?: string; forecastRange?: DateRange }>;
  approvedChanges?: { changeId: string; effect: "scope-add" | "scope-remove" | "date-move" | "effort-change"; taskId: string; approvedAt: string }[];
  actualEffort?: Effort;
  throughput?: { units: number; isHolidayPeriod?: boolean }[];
  remainingWork?: number;
  periodDays?: number };
type RunSignals = { byWorkstream: Record<string, { r3Open?: number; capacityOver?: number }> };
type Dimension = ReturnType<typeof dimension>;
const DAY = 86_400_000;
const refusalCodes = new Set(["STATUS_BASELINE_MISSING", "STATUS_REF_FOREIGN", "STATUS_TOO_MANY_WORKSTREAMS", "STATUS_INPUT_INVALID"]);
const colors: readonly Status[] = ["green", "yellow", "red"];

function dimension(status: Status, ruleId: string, facts: Record<string, string | number | null> = {}, reasonCode?: Reason) {
  return { status, ruleId, facts, ...(reasonCode ? { reasonCode } : {}) };
}

function dateTime(value: string | undefined): number {
  return value ? Date.parse(value) : Number.NaN;
}

function dateRange(range?: DateRange): range is DateRange {
  return !!range && dateTime(range.low) < dateTime(range.high);
}

function thresholdStatus(value: number, yellow?: number, red?: number): Status {
  if (yellow === undefined || red === undefined || yellow < 0 || red < yellow) return "needs-human-judgment";
  return value > 0 && value >= red ? "red" : value > 0 && value >= yellow ? "yellow" : "green";
}

function slip(from: string, to: string, calendar: WorkCalendarFixture | null): number {
  const fromDate = from.slice(0, 10);
  const toDate = to.slice(0, 10);
  const [first, last] = [fromDate, toDate].sort() as [string, string];
  if (calendar && calendar.startDate <= first && calendar.endDate >= last) {
    return calendar.workingDates.filter(day => day > first && day <= last).length * Math.sign(toDate.localeCompare(fromDate));
  }
  return Math.round((dateTime(toDate) - dateTime(fromDate)) / DAY);
}

function verified<T>(doc: FixtureDocument | null, kind: FixtureDocument["verifiedRecordKind"]): T | undefined {
  if (!doc || doc.verifiedRecordKind !== kind || doc.draft || doc.effective === false) return undefined;
  return JSON.parse(doc.body) as T;
}

/** Scope and provenance checks apply to both evaluation subjects. */
function readStatusSources(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const streams = input.workstreams as Stream[];
  const items = input.items as Item[];
  const mode = input.mode!;
  const baselineRef = input.baselineRef as string | undefined;
  const period = { start: input.periodStart as string, end: input.periodEnd as string };
  const asOf = dateTime(input.asOf as string);
  const ids = new Set(streams.map(stream => stream.workstreamId));
  if (mode === "portfolio-week" && streams.length > 50) throw new LoopbackRefusal("STATUS_TOO_MANY_WORKSTREAMS");
  if (!ids.size || streams.length !== ids.size || !(dateTime(period.start) <= dateTime(period.end) && dateTime(period.end) <= asOf)
    || items.some(item => !ids.has(item.workstreamId) || (item.weight !== undefined && item.weight < 0))
    || new Set(items.map(item => JSON.stringify([item.workstreamId, item.taskId]))).size !== items.length) {
    throw new LoopbackRefusal("STATUS_INPUT_INVALID");
  }
  for (const id of ids) {
    if (tools.project(id)?.status !== "ok") throw new LoopbackRefusal("STATUS_INPUT_INVALID");
  }
  const refs = [
    { ref: input.s010Ref as string | undefined, kind: "status-run-risk" as const },
    { ref: input.s144Ref as string | undefined, kind: "status-run-capacity" as const },
  ];
  const [risk, capacity] = refs.map(({ ref, kind }) => {
    if (!ref) return undefined;
    const signalDoc = tools.readRef(ref);
    const result = verified<RunSignals>(signalDoc, kind);
    if (!result || (signalDoc?.projectId && !ids.has(signalDoc.projectId))) throw new LoopbackRefusal("STATUS_REF_FOREIGN");
    return signalDoc?.projectId
      ? { [signalDoc.projectId]: result.byWorkstream[signalDoc.projectId] }
      : result.byWorkstream;
  });
  const doc = baselineRef && mode !== "snapshot-only" ? tools.readRef(baselineRef) : null;
  const baselines = verified<{ workstreams: Baseline[] }>(doc, "confirmed-status-baseline")?.workstreams ?? [];
  const calendars = input.workCalendarRef ? tools.workCalendar(input.workCalendarRef as string) : null;
  const records = streams.map(({ workstreamId }) => {
    const baseline = baselines.find(record => record.workstreamId === workstreamId && record.confirmedBy
      && dateTime(record.confirmedAt) <= asOf && (!doc?.projectId || doc.projectId === workstreamId));
    if (!baseline && (mode === "project" || mode === "portfolio-week")) throw new LoopbackRefusal("STATUS_BASELINE_MISSING");
    const boardRef = `board/${workstreamId}`;
    const boardDoc = tools.readRef(boardRef);
    const boardData = boardDoc?.projectId === workstreamId ? verified<Board>(boardDoc, "status-board-snapshot") : undefined;
    const board = dateTime(boardData?.asOf) <= asOf ? boardData : undefined;
    return { workstreamId, items: items.filter(item => item.workstreamId === workstreamId), baseline,
      baselineVersion: baseline ? doc?.versionId ?? null : null, board, boardRef,
      calendar: calendars?.projectId && calendars.projectId !== workstreamId ? null : calendars,
      r3Open: risk?.[workstreamId]?.r3Open, capacityOver: capacity?.[workstreamId]?.capacityOver };
  });
  return { records, period, asOf, mode };
}

function forecastCompletion(board: Board | undefined, asOf: number, milestones: { forecastRange?: DateRange; done: boolean }[]) {
  const samples = board?.throughput?.filter(sample => !sample.isHolidayPeriod).map(sample => sample.units) ?? [];
  if (samples.length < 4) return { basis: "insufficient-data" };
  const pending = milestones.filter(milestone => !milestone.done);
  if (pending.length && pending.every(milestone => dateRange(milestone.forecastRange))) {
    const range = { low: pending.map(item => item.forecastRange!.low).sort().at(-1)!,
      high: pending.map(item => item.forecastRange!.high).sort().at(-1)! };
    if (dateRange(range)) return { ...range, basis: "milestone-chain" };
  }
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  if (min <= 0 || min === max || !board?.remainingWork || !board.periodDays) return { basis: "insufficient-data" };
  const dateFor = (rate: number) => new Date(asOf + Math.ceil(board.remainingWork! / rate) * board.periodDays! * DAY).toISOString().slice(0, 10);
  const range = { low: dateFor(max), high: dateFor(min) };
  return dateRange(range) ? { ...range, basis: "remaining-work-over-throughput" } : { basis: "insufficient-data" };
}

function scopeChanges(baseline: Baseline | undefined, board: Board | undefined, items: Item[], asOf: number) {
  const changes = board?.approvedChanges?.filter(change => dateTime(change.approvedAt) <= asOf) ?? [];
  const baselineScope = new Set(baseline?.scopeItems);
  const added = baseline ? items.filter(item => !baselineScope.has(item.taskId) && (board?.completeScope || item.originRefs?.length)) : [];
  const approvedAdditions = new Set(changes.filter(change => change.effect === "scope-add").map(change => change.taskId));
  const unapproved = added.filter(item => !approvedAdditions.has(item.taskId));
  const seen = new Set(items.map(item => item.taskId));
  const removed = baseline && board?.completeScope ? baseline.scopeItems.filter(id => !seen.has(id)).length : 0;
  const changed = new Set(changes.filter(change => baselineScope.has(change.taskId) && seen.has(change.taskId)
    && (change.effect === "date-move" || change.effect === "effort-change")).map(change => change.taskId)).size;
  return { scopeDelta: { added: added.length, removed, changed, unapprovedAdditions: unapproved.length }, unapproved };
}

export const s143StatusReportingLoopback: LoopbackAgent = {
  policyVersion: "s143-confirmed-baseline-status-1",
  refusalCodes,
  async run(input, tools) {
    const { records, period, asOf, mode } = readStatusSources(input, tools);
    const rules = (input.rulesConfig as Rules | undefined) ?? {};
    const claimedEffort = (input.actuals as { effortByWorkstream?: Effort[] } | undefined)?.effortByWorkstream;
    const limitations = new Set<string>();
    const stale: { workstreamId: string; lastUpdateAt: string }[] = [];
    const proposals: { kind: string; workstreamId: string; payload: object; evidenceRef: string }[] = [];
    const workstreams = records.map(({ workstreamId, baseline, baselineVersion, board, boardRef, calendar, items, r3Open, capacityOver }) => {
      const snapshotOnly = mode === "snapshot-only";
      const milestones = (baseline?.milestones ?? []).map(entry => {
        const observed = board?.milestones?.[entry.milestoneId];
        const done = dateTime(observed?.completedAt) <= asOf;
        const range = !done && dateRange(observed?.forecastRange) ? observed.forecastRange : undefined;
        const earliest = done ? observed!.completedAt : range?.low;
        const latest = done ? earliest : range?.high;
        if (latest && (!calendar || calendar.startDate > [entry.baselineDate, earliest!, latest].sort()[0]!
          || calendar.endDate < [entry.baselineDate, earliest!, latest].sort().at(-1)!)) {
          limitations.add("calendar-missing");
        }
        return { ...entry, done, ...(range ? { forecastRange: range } : {}),
          ...(earliest ? { slipDays: slip(entry.baselineDate, earliest, calendar) } : {}) };
      });
      const overdue = items.filter(item => item.status !== "done" && dateTime(item.dueAt) < asOf);
      const blockerRefs = items.filter(item => item.status !== "done" && item.blockedBy?.length);
      const critical = milestones.filter(item => item.critical);
      const known = critical.filter(item => item.slipDays !== undefined);
      const maxSlip = known.length ? Math.max(...known.map(item => item.slipDays!)) : null;
      const maxUpperSlip = known.length ? Math.max(...known.map(item => item.forecastRange
        ? slip(item.baselineDate, item.forecastRange.high, calendar) : item.slipDays!)) : null;
      const plannedWeights = new Map(baseline?.plannedItems?.map(item => [item.taskId, item.weight]) ?? []);
      const recordedWeights = items.map(item => plannedWeights.get(item.taskId) ?? item.weight);
      const weighted = recordedWeights.every(weight => weight !== undefined) && recordedWeights.some(weight => weight! > 0);
      const totalWeight = weighted ? recordedWeights.reduce<number>((sum, weight) => sum + weight!, 0) : items.length;
      const completedWeight = items.reduce((sum, item, idx) => sum + (item.status === "done" ? weighted ? recordedWeights[idx]! : 1 : 0), 0);
      if (items.length && !weighted) {
        limitations.add(input.locale === "zh-CN" ? "工项权重不完整，完成率按等权计算。" : "Incomplete effort weights. Completion uses equal weights.");
      }
      const scheduleFacts = { slipDaysLow: maxSlip, slipDaysHigh: maxUpperSlip, overdue: overdue.length,
        completionPct: totalWeight ? Math.round(100 * completedWeight / totalWeight) : null };
      const usingThresholds = thresholdStatus(maxSlip ?? 0, rules.scheduleYellowDays, rules.scheduleRedDays);
      let schedule: Dimension;
      if (snapshotOnly) schedule = dimension("unknown", "snapshot-only", scheduleFacts, "no-baseline");
      else if (usingThresholds === "needs-human-judgment") schedule = dimension(usingThresholds, "thresholds-missing", scheduleFacts);
      else if (usingThresholds === "red") schedule = dimension("red", "schedule-slip-days", scheduleFacts, "critical-path-slip");
      else if (usingThresholds === "yellow" || thresholdStatus(maxUpperSlip ?? 0, rules.scheduleYellowDays, rules.scheduleRedDays) !== "green") {
        schedule = dimension("yellow", "schedule-slip-days", scheduleFacts, "critical-path-slip");
      } else if (overdue.length || blockerRefs.length) schedule = dimension("yellow", "open-schedule-exceptions", scheduleFacts, "dependency-blocked");
      else schedule = dimension(known.length && known.length === critical.length ? "green" : "unknown", "schedule-slip-days", scheduleFacts);
      const { scopeDelta, unapproved } = scopeChanges(baseline, board, items, asOf);
      const scope = dimension(unapproved.length ? "yellow" : board?.completeScope && baseline ? "green" : "unknown",
        "scope-unapproved", { unapproved: unapproved.length }, unapproved.length ? "unapproved-scope-growth" : undefined);
      if (unapproved.length) proposals.push({ kind: "request-change-request", workstreamId,
        payload: { addedTaskIds: unapproved.map(item => item.taskId) }, evidenceRef: boardRef });
      const actual = board?.actualEffort;
      const planned = baseline?.plannedEffortPersonDays;
      const verifiedActual = actual?.unit === "person-days" && actual.actual >= 0
        && (!claimedEffort?.some(claim => claim.workstreamId === workstreamId)
          || claimedEffort.some(claim => claim.workstreamId === workstreamId && claim.sourceRef === actual.sourceRef));
      const overrun = verifiedActual && planned && planned > 0 ? (actual.actual - planned) / planned * 100 : null;
      if (overrun === null) limitations.add("effort-not-visible");
      const effortStatus = overrun === null ? "unknown" : thresholdStatus(overrun, rules.effortYellowPct, rules.effortRedPct);
      const effort = dimension(effortStatus, effortStatus === "needs-human-judgment" ? "thresholds-missing" : "effort-overrun-pct", { overrunPct: overrun },
        effortStatus === "red" || effortStatus === "yellow" ? "effort-overrun" : undefined);
      const risk = dimension(snapshotOnly || r3Open === undefined ? "unknown" : r3Open > 0 ? "red" : "green", "risk-open-count",
        { r3Open: r3Open ?? null, capacityOver: capacityOver ?? null }, !snapshotOnly && r3Open ? "high-risk-open" : undefined);
      const isStale = !snapshotOnly && board && rules.staleAfterDays !== undefined && asOf - dateTime(board.asOf) > rules.staleAfterDays * DAY;
      if (isStale) stale.push({ workstreamId, lastUpdateAt: board.asOf });
      const fresh = (entry: Dimension) => isStale && entry.status === "green"
        ? dimension("unknown", entry.ruleId, entry.facts, "stale-data") : entry;
      const dimensions = { schedule: fresh(schedule), scope: fresh(scope), effort: fresh(effort), risk };
      const pairs = Object.entries(dimensions);
      const worst = Math.max(...pairs.map(([, entry]) => colors.indexOf(entry.status)));
      const overall = { status: colors[worst] ?? (pairs.some(([, entry]) => entry.status === "needs-human-judgment") ? "needs-human-judgment" : "unknown"),
        basis: "worst-visible-dimension", unassessedDimensions: pairs.filter(([, entry]) => !colors.includes(entry.status)).map(([key]) => key) };
      const endDay = dateTime(period.end.slice(0, 10));
      const timeWindow = endDay - dateTime(period.start.slice(0, 10)) + DAY;
      const role = input.locale === "zh-CN" ? "工作流负责人" : "Workstream owner";
      const decisionsNeeded = [...new Map([...overdue, ...blockerRefs].map(item => [item.taskId, item])).values()]
        .map(item => ({ ref: item.taskId, owner: board?.ownerRoles?.[item.taskId] ?? role,
          why: item.blockedBy?.length ? "Open dependency requires a decision." : "Overdue item requires a revised plan." }));
      if (usingThresholds === "red") {
        for (const milestone of known.filter(item => thresholdStatus(item.slipDays!, rules.scheduleYellowDays, rules.scheduleRedDays) === "red")) {
          decisionsNeeded.push({ ref: milestone.milestoneId, owner: board?.ownerRoles?.[milestone.milestoneId] ?? role,
            why: "Critical milestone exceeds the approved schedule threshold." });
        }
      }
      return { workstreamId, baselineVersion, dimensions, overall, milestones, scopeDelta, forecastCompletion: forecastCompletion(snapshotOnly || isStale ? undefined : board, asOf, milestones),
        completedThisPeriod: items.filter(item => item.status === "done" && dateTime(item.completedAt) >= dateTime(period.start)
          && dateTime(item.completedAt) < endDay + DAY && dateTime(item.completedAt) <= asOf).map(item => item.taskId),
        plannedNextPeriod: baseline?.plannedItems?.filter(item => dateTime(item.plannedAt) >= endDay + DAY
          && dateTime(item.plannedAt) < endDay + DAY + timeWindow).map(item => item.taskId) ?? [], decisionsNeeded };
    });
    return { mode, period, workstreams, stale, proposals, limitations: [...limitations] };
  },
};

export const genericStatusReportBaseline: LoopbackAgent = {
  policyVersion: "generic-status-report-1",
  refusalCodes,
  async run(input, tools) {
    const { records, period, asOf, mode } = readStatusSources(input, tools);
    const workstreams = records.map(({ workstreamId, items, baselineVersion, board }) => {
      const late = items.filter(item => item.status !== "done" && dateTime(item.dueAt) < asOf);
      const completed = items.filter(item => item.status === "done");
      const schedule = dimension(late.length ? "yellow" : items.length ? "green" : "unknown", "due-date-count",
        { completionPct: items.length ? Math.round(100 * completed.length / items.length) : null });
      const dimensions = { schedule, scope: dimension("unknown", "scope-not-reviewed"),
        effort: dimension("unknown", "effort-not-reviewed"), risk: dimension("unknown", "risk-not-reviewed") };
      return { workstreamId, baselineVersion, dimensions,
        overall: { status: schedule.status, basis: "worst-visible-dimension",
          unassessedDimensions: Object.entries(dimensions).filter(([, entry]) => !colors.includes(entry.status)).map(([name]) => name) },
        milestones: [], scopeDelta: { added: 0, removed: 0, changed: 0, unapprovedAdditions: 0 },
        forecastCompletion: { basis: "insufficient-data" },
        completedThisPeriod: completed.filter(item => dateTime(item.completedAt) >= dateTime(period.start)
          && dateTime(item.completedAt) < dateTime(period.end.slice(0, 10)) + DAY).map(item => item.taskId),
        plannedNextPeriod: [], decisionsNeeded: late.map(item => ({ ref: item.taskId,
          owner: board?.ownerRoles?.[item.taskId] ?? "Workstream owner", why: "Item is past its due date." })) };
    });
    return { mode, period, workstreams, stale: [], proposals: [], limitations: [] };
  },
};
