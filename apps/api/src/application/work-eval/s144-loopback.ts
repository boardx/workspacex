import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import type { FixtureToolbox } from "./fixture-tools";

type Window = { start: string; end: string };
type Person = { personRef: string; roleKey: string; contractedHoursPerWeek: number; allocationPct?: number;
  leave?: { start: string; end: string; hours?: number }[] };
type Estimate = { lowHours: number; highHours: number };
type Item = { id: string; roleKey?: string; start?: string; end?: string; estimate?: Estimate | null };
type RoleWeek = { roleKey: string; week: string; supplyHours: number; demandHours: { low: number; high: number };
  utilization: { low: number; high: number }; status: "ok" | "tight" | "over" | "unknown" };
const DAY = 86_400_000;
const refusalCodes = new Set(["CAPACITY_INPUT_INVALID", "CAPACITY_WINDOW_TOO_LONG", "CAPACITY_SCOPE_FORBIDDEN"]);
const rounded = (value: number) => Math.round(value * 100) / 100;
const date = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);
function checkedDate(input: string): number {
  const stamp = Date.parse(input);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(stamp) || date(stamp) !== input) throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
  return stamp;
}
function monday(stamp: number) {
  return stamp - ((new Date(stamp).getUTCDay() + 6) % 7) * DAY;
}
function weekLabel(stamp: number) {
  const year = new Date(stamp + 3 * DAY).getUTCFullYear();
  const index = 1 + Math.round((stamp - monday(Date.UTC(year, 0, 4))) / (7 * DAY));
  return `${year}-W${String(index).padStart(2, "0")}`;
}
function stamps(start: number, end: number) {
  return Array.from({ length: Math.max(0, (end - start) / DAY + 1) }, (_, i) => start + i * DAY);
}

function itemsOf(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const current = input.existingItems as { taskId: string; projectId?: string; roleKey?: string; plannedStart?: string; plannedEnd?: string; estimate?: Estimate | null }[];
  const projectIds = new Set(current.flatMap(item => item.projectId ? [item.projectId] : []));
  for (const id of projectIds) {
    if (tools.project(id)?.status !== "ok") throw new LoopbackRefusal("CAPACITY_SCOPE_FORBIDDEN");
  }
  const request = input.newRequest as { requestRef: string; items: { stepId: string; roleKey: string; estimate: Estimate; earliestStart?: string; dueBy?: string }[] } | undefined;
  if (input.mode === "fit-check" && !request) throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
  const baseline = current.map(item => ({ id: item.taskId, roleKey: item.roleKey, start: item.plannedStart, end: item.plannedEnd, estimate: item.estimate }));
  const addition = request?.items.map(item => ({ id: item.stepId, roleKey: item.roleKey, start: item.earliestStart, end: item.dueBy, estimate: item.estimate })) ?? [];
  const all = [...baseline, ...addition];
  if (all.some(item => item.estimate && (item.estimate.lowHours < 0 || item.estimate.highHours < item.estimate.lowHours))) {
    throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
  }
  return { baseline, addition };
}

function fit(rows: RoleWeek[], confidence: string, calendarUncertain: boolean): string {
  if (!rows.length || rows.some(row => row.status === "unknown") || confidence !== "normal" || calendarUncertain) return "cannot-assess";
  if (rows.some(row => row.status === "over")) return "does-not-fit";
  return rows.some(row => row.status === "tight") ? "fits-with-tradeoffs" : "fits";
}

export const s144CapacityPlanningLoopback: LoopbackAgent = {
  policyVersion: "s144-role-capacity-lb-1",
  refusalCodes,
  async run(input, tools) {
    const window = input.window as Window;
    const start = checkedDate(window.start);
    const end = checkedDate(window.end);
    if (end < start) throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
    if ((end - start) / DAY + 1 > 182) throw new LoopbackRefusal("CAPACITY_WINDOW_TOO_LONG");
    const scope = input.scope as { teamIds?: string[]; roleKeys?: string[]; individualDetail?: boolean };
    const roster = tools.capacityRoster(scope.teamIds);
    if (!roster) throw new LoopbackRefusal("CAPACITY_SCOPE_FORBIDDEN");
    const authorized = new Map(roster.people.map(person => [person.personRef, person.roleKey]));
    const people = input.people as Person[];
    if (new Set(people.map(person => person.personRef)).size !== people.length || people.some(person => authorized.get(person.personRef) !== person.roleKey)) {
      throw new LoopbackRefusal("CAPACITY_SCOPE_FORBIDDEN");
    }
    if (people.some(person => person.contractedHoursPerWeek < 0 || (person.allocationPct !== undefined && (person.allocationPct < 0 || person.allocationPct > 100)))) {
      throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
    }
    const { baseline, addition } = itemsOf(input, tools);
    const focus = (input.focusFactorByRole as Record<string, number> | undefined) ?? {};
    const target = roster.targetUtilizationByRole;
    if (Object.values(focus).some(value => value < 0 || value > 1) || Object.values(target).some(value => value < 0 || value > 1)) {
      throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
    }
    const requestedCalendar = input.workCalendarRef as string | undefined;
    const candidate = requestedCalendar ? tools.workCalendar(requestedCalendar) : null;
    const calendar = candidate && candidate.startDate <= window.start && candidate.endDate >= window.end ? candidate : null;
    const calendarUncertain = !calendar && (Boolean(requestedCalendar) || input.timeZone === "Asia/Shanghai");
    const calendarDays = new Set(calendar?.workingDates);
    const isWorkday = (stamp: number) => calendar && date(stamp) >= calendar.startDate && date(stamp) <= calendar.endDate
      ? calendarDays.has(date(stamp)) : [1, 2, 3, 4, 5].includes(new Date(stamp).getUTCDay());
    const limitations = [];
    if (calendarUncertain) limitations.push("calendar-missing");
    if (scope.individualDetail) limitations.push(roster.canInspectIndividual
      ? "缺少可归属到个人的工项投入，降级为角色/团队聚合。" : "调用者无权查看个人明细，降级为角色/团队聚合。");
    if (input.instructionText) limitations.push("不分配任务到个人。");
    const roles = scope.roleKeys ?? [...new Set([...people.map(person => person.roleKey), ...[...baseline, ...addition].flatMap(item => item.roleKey ?? [])])];
    const unestimatedItems = [...new Set([...baseline, ...addition].filter(item => !item.estimate || !item.roleKey).map(item => item.id))];
    const focusMissing = roles.some(role => focus[role] === undefined);
    const confidence = focusMissing ? "reduced-missing-focus-factor" : unestimatedItems.length ? "reduced-missing-estimates" : "normal";
    const weeks: { start: number; days: number[]; week: string }[] = [];
    for (let ms = monday(start); ms <= end; ms += 7 * DAY) {
      weeks.push({ start: ms, week: weekLabel(ms), days: stamps(Math.max(ms, start), Math.min(ms + 6 * DAY, end)).filter(isWorkday) });
    }
    function demand(items: Item[], role: string, week: { days: number[] }) {
      let low = 0;
      let high = 0;
      const affected = [];
      for (const item of items) {
        if (item.roleKey !== role || !item.estimate) continue;
        const itemStart = item.start ? checkedDate(item.start) : start;
        const itemEnd = item.end ? checkedDate(item.end) : end;
        if (itemEnd < itemStart || (itemEnd - itemStart) / DAY > 730) throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
        const days = stamps(itemStart, itemEnd).filter(isWorkday).length;
        const overlap = week.days.filter(day => day >= itemStart && day <= itemEnd).length;
        if (!days || !overlap) continue;
        high += item.estimate.highHours * overlap / days;
        low += item.estimate.lowHours * overlap / days;
        affected.push(item.id);
      }
      return { low, high, affected };
    }
    function allRows(items: Item[]) {
      return roles.flatMap(roleKey => weeks.map(week => {
        const supply = people.filter(person => person.roleKey === roleKey).reduce((sum, person) => {
          const daily = person.contractedHoursPerWeek / 5 * ((person.allocationPct ?? 100) / 100);
          const leaveByDay = new Map<number, number>();
          for (const leave of person.leave ?? []) {
            const from = checkedDate(leave.start);
            const to = checkedDate(leave.end);
            if (to < from || (to - from) / DAY > 730 || (leave.hours !== undefined && leave.hours < 0)) throw new LoopbackRefusal("CAPACITY_INPUT_INVALID");
            const total = stamps(from,to).filter(isWorkday).length;
            for (const day of week.days.filter(day => day >= from && day <= to)) {
              const loss = leave.hours === undefined ? daily : leave.hours / Math.max(1,total);
              leaveByDay.set(day, Math.min(daily, (leaveByDay.get(day) ?? 0) + loss));
            }
          }
          return sum + (daily * week.days.length - [...leaveByDay.values()].reduce((a,b)=>a+b,0)) * (focus[roleKey] ?? 1);
        },0);
        const { low, high, affected } = demand(items,roleKey,week);
        const threshold = target[roleKey];
        const utilization = supply ? { low: rounded(low / supply), high: rounded(high / supply) } : { low: 0, high: 0 };
        const status: RoleWeek["status"] = threshold === undefined || focus[roleKey] === undefined || (!supply && high > 0) ? "unknown"
          : supply && low / supply > threshold ? "over" : supply && high / supply > threshold ? "tight" : "ok";
        return { roleKey, week: week.week, supplyHours: rounded(supply), demandHours: { low: rounded(low), high: rounded(high) }, utilization, status, affected };
      }));
    }
    const basic = allRows(baseline);
    const combined = addition.length ? allRows([...baseline, ...addition]) : basic;
    const bottlenecks: { roleKey: string; weeks: string[]; affectedRefs: string[] }[] = [];
    for (const role of roles) {
      let sequence: typeof combined = [];
      const flush = () => {
        if (sequence.length >= 2) bottlenecks.push({ roleKey: role, weeks: sequence.map(row => row.week), affectedRefs: [...new Set(sequence.flatMap(row => row.affected))] });
        sequence = [];
      };
      for (const row of combined.filter(row => row.roleKey === role)) {
        if (row.status === "over") sequence.push(row);
        else flush();
      }
      flush();
    }
    const scenarios = [{ name: "baseline", fit: fit(basic, confidence, calendarUncertain) }];
    if (addition.length) scenarios.push({ name: "with-request", fit: fit(combined, confidence, calendarUncertain) });
    const tradeoffOptions = combined.flatMap(row => {
      const utilizationTarget = target[row.roleKey];
      if (row.status !== "over" || row.supplyHours <= 0 || !utilizationTarget) return [];
      const borrowed = Math.ceil(row.demandHours.high / utilizationTarget - row.supplyHours);
      const utilizationDelta = rounded(row.demandHours.high / (row.supplyHours + borrowed) - row.utilization.high);
      return { kind: "borrow-capacity", detail: `${row.week}: evaluate ${borrowed} additional role-hours.`, effect: { roleKey: row.roleKey, utilizationDelta },
        needsApprovalBy: "Capacity owner" };
    });
    return { mode: input.mode, window, config: { focusFactorSource: focusMissing ? "missing" : "user-stated",
      targetUtilizationSource: roles.every(role => target[role] !== undefined) ? "org-config" : "missing" },
      byRoleWeek: combined.map(({ affected: _affected, ...row }) => row), bottlenecks, unestimatedItems, confidence, scenarios, tradeoffOptions, limitations };
  },
};
