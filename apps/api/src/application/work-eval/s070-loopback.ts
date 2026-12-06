import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Member = {
  principalId: string;
  allocation: number;
  ptoDates?: string[];
  onCallDates?: string[];
  recurringMeetingHoursPerWeek?: number;
};
type Team = { teamId: string; members: Member[]; hoursPerDay: number; ceremonyHours: number; onCallDrag?: number };
type Sprint = { name: string; startDate: string; endDate: string; timeZone: string };
type Velocity = { sprintId: string; completedPoints: number; availablePersonDays: number };
type Candidate = {
  candidateId: string;
  title: string;
  origin: "manual" | "carryover";
  estimate?: { value: number; source: "team" | "carryover-remaining" | "skill-proposed" };
  carryReason?: string;
  carryCount?: number;
  requirementIds?: string[];
  dependencies?: { on: string; party: "internal" | "external"; status: "open" | "resolved" }[];
};
type Deduction = {
  kind: "pto" | "ceremony" | "meeting" | "on-call" | "allocation";
  amount: number;
  source: "declared-by-caller" | "server-roster";
};

const refusalCodes = new Set(["INPUT_INVALID", "REF_NOT_FOUND", "CALENDAR_UNRESOLVED", "ROSTER_MISMATCH", "CARRYOVER_REASON_MISSING"]);
const dateMs = 86_400_000;
const round = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

function workingDates(input: LoopbackCaseInput, sprint: Sprint, tools: FixtureToolbox): { dates: Set<string>; calendarRef: string | null } {
  const start = Date.parse(sprint.startDate);
  const end = Date.parse(sprint.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || (end - start) / dateMs < 4 || (end - start) / dateMs > 29) {
    throw new LoopbackRefusal("INPUT_INVALID");
  }
  const calendarRef = (input.market === "CN" ? input.workCalendarRef : input.holidayCalendarRef) as string | undefined;
  if (calendarRef) {
    const calendar = tools.workCalendar(calendarRef);
    if (!calendar || calendar.startDate > sprint.startDate || calendar.endDate < sprint.endDate) {
      throw new LoopbackRefusal("CALENDAR_UNRESOLVED");
    }
    return { dates: new Set(calendar.workingDates.filter(day => day >= sprint.startDate && day <= sprint.endDate)), calendarRef };
  }
  if (input.market === "CN") throw new LoopbackRefusal("CALENDAR_UNRESOLVED");
  const dates = new Set<string>();
  for (let ms = start; ms <= end; ms += dateMs) {
    const date = new Date(ms);
    if (date.getUTCDay() >= 1 && date.getUTCDay() <= 5) dates.add(date.toISOString().slice(0, 10));
  }
  return { dates, calendarRef: null };
}

function capacityFor(input: LoopbackCaseInput, sprint: Sprint, team: Team, tools: FixtureToolbox) {
  const roster = tools.sprintRoster(team.teamId);
  if (!roster) throw new LoopbackRefusal("REF_NOT_FOUND");
  const declarations = new Map(team.members.map(member => [member.principalId, member]));
  if (declarations.size !== team.members.length || team.members.some(member => !roster.members.some(official => official.principalId === member.principalId))) {
    throw new LoopbackRefusal("ROSTER_MISMATCH");
  }
  const { dates, calendarRef } = workingDates(input, sprint, tools);
  const people = roster.members.map(member => {
    const details = declarations.get(member.principalId);
    const pto = new Set(details?.ptoDates?.filter(date => dates.has(date)));
    const onCall = new Set(details?.onCallDates?.filter(date => dates.has(date) && !pto.has(date)));
    const deductions: Deduction[] = [
      { kind: "pto", amount: pto.size, source: "declared-by-caller" },
      { kind: "ceremony", amount: team.ceremonyHours / team.hoursPerDay, source: "declared-by-caller" },
      { kind: "meeting", amount: (details?.recurringMeetingHoursPerWeek ?? 0) * dates.size / (5 * team.hoursPerDay), source: "declared-by-caller" },
      { kind: "on-call", amount: onCall.size * (team.onCallDrag ?? 0.5), source: "declared-by-caller" },
    ];
    const beforeAllocation = Math.max(0, dates.size - deductions.reduce((total, entry) => total + entry.amount, 0));
    deductions.push({ kind: "allocation", amount: beforeAllocation * (1 - member.allocation), source: "server-roster" });
    return { principalId: member.principalId, availableDays: round(beforeAllocation * member.allocation), deductions: deductions.filter(entry => entry.amount > 0) };
  });
  const totalPersonDays = round(people.reduce((total, member) => total + member.availableDays, 0));
  const history = (input.velocityHistory as Velocity[] | undefined)?.slice(-3) ?? [];
  const common = { workingDays: dates.size, calendarRef, people, totalPersonDays };
  if (history.length < 3 || (input.estimation as { unit: string }).unit === "person-days") {
    return { ...common, unit: "person-days", basis: "cold-start", capacity: totalPersonDays, loadCeiling: 0.6 };
  }
  const historicalCapacity = median(history.map(sprint => sprint.availablePersonDays));
  if (historicalCapacity <= 0) throw new LoopbackRefusal("INPUT_INVALID");
  const baseVelocity = median(history.map(sprint => sprint.completedPoints));
  return { ...common, unit: "points", basis: "velocity", baseVelocity,
    velocitySprintIds: history.map(item => item.sprintId), capacity: round(baseVelocity * totalPersonDays / historicalCapacity),
    loadCeiling: (input.loadCeiling as number | undefined) ?? 0.8 };
}

export const s070SprintPlanningLoopback: LoopbackAgent = {
  policyVersion: "s070-direct-plan-lb-2",
  refusalCodes,
  async run(input, tools) {
    if (input.mode !== "plan" || input.prdReadinessRef || input.handoffRef || input.prioritizationRef) {
      throw new Error("S070 direct planning loopback has no workflow or replan adapter");
    }
    const sprint = input.sprint as Sprint;
    const capacity = capacityFor(input, sprint, input.team as Team, tools);
    const candidates = (input.candidates as Candidate[]).slice().sort((a, b) => Number(b.origin === "carryover") - Number(a.origin === "carryover"));
    if (new Set(candidates.map(item => item.candidateId)).size !== candidates.length) throw new LoopbackRefusal("INPUT_INVALID");
    const committed = [];
    const pendingStretch: { candidateId: string; estimate: number; estimateSource: "team" | "carryover-remaining"; whyStretch: string }[] = [];
    const excluded = [];
    const needsEstimate: string[] = [];
    const tooLarge: string[] = [];
    const risks: { kind: string; refs: string[]; detail: string }[] = [];
    if (capacity.basis === "cold-start") risks.push({ kind: "no-velocity-baseline", refs: [], detail: "Use person-day estimates and retain a capacity reserve." });
    const anchors = (input.goalAnchors as string[] | undefined) ?? [];
    const goal = { text: anchors[0] ?? "Define an observable sprint outcome.", requirementIds: [] as string[],
      anchors: anchors.slice(0, 1), status: anchors.length ? "ok" : "invalidated" };
    let committedLoad = 0;

    for (const candidate of candidates) {
      const { candidateId, estimate } = candidate;
      if (candidate.origin === "carryover" && !candidate.carryReason) throw new LoopbackRefusal("CARRYOVER_REASON_MISSING");
      if (candidate.origin === "carryover" && estimate && estimate.source !== "carryover-remaining") throw new LoopbackRefusal("INPUT_INVALID");
      if (candidate.carryReason === "underestimated" && (candidate.carryCount ?? 0) >= 2) {
        risks.push({ kind: "chronic-carryover", refs: [candidateId], detail: "Split the repeatedly carried item before committing." });
      }
      if (!estimate || estimate.source === "skill-proposed" || capacity.unit !== (input.estimation as { unit: string }).unit) {
        needsEstimate.push(candidateId);
        continue;
      }
      if (estimate.value > (capacity.unit === "points" ? 8 : 5)) {
        tooLarge.push(candidateId);
        continue;
      }
      const unresolved = candidate.dependencies?.filter(dep => dep.status === "open") ?? [];
      const external = unresolved.filter(dep => dep.party === "external");
      if (external.length) risks.push({ kind: "external-dependency", refs: external.map(dep => dep.on), detail: "External dependency is still open." });
      if (goal.status === "ok" && !unresolved.length && round(committedLoad + estimate.value) <= capacity.capacity * capacity.loadCeiling) {
        committed.push({ candidateId, estimate: estimate.value, estimateSource: estimate.source, s068Tier: "none", reason: candidate.origin === "carryover" ? "carryover" : "should" });
        committedLoad += estimate.value;
      } else {
        pendingStretch.push({ candidateId, estimate: estimate.value, estimateSource: estimate.source, whyStretch: external.length ? "external-dependency" : "capacity" });
      }
    }
    let stretchLoad = 0;
    const stretch = [];
    for (const item of pendingStretch) {
      if (round(committedLoad + stretchLoad + item.estimate) > capacity.capacity) {
        excluded.push({ candidateId: item.candidateId, why: "over-capacity" });
        continue;
      }
      stretch.push(item);
      stretchLoad += item.estimate;
    }
    if (goal.status === "ok" && !committed.length) goal.status = stretch.length ? "depends-on-stretch" : "invalidated";
    const status = needsEstimate.length ? "draft-needs-estimates" : goal.status === "ok" ? "ready-for-commit" : "goal-invalid";
    const assumptions = capacity.calendarRef ? [] : ["Weekdays only. No organization holiday calendar was provided."];
    if (capacity.basis === "velocity") assumptions.push("Velocity history is declared by the caller.");
    return {
      planId: createHash("sha256").update(JSON.stringify([sprint, capacity, candidates, anchors])).digest("hex").slice(0, 24), mode: "plan", sprint,
      status, entry: { mode: "unverified-backlog" }, capacity, goal, committed, stretch, excluded, mustNotFit: [], needsEstimate, tooLarge,
      load: { committed: round(committedLoad), stretch: round(stretchLoad), committedRatio: capacity.capacity ? round(committedLoad / capacity.capacity) : 0 },
      risks, assumptions, handoff: {},
    };
  },
};
