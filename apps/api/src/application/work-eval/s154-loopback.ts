import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox, WorkCalendarFixture } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Confirmation = { userId: string; at: string; evidenceRef: string };
type Objective = { kind: "decision" | "charter" | "obligation"; ref: string; text: string; confirmedBy?: Confirmation };
type FixedDate = { date: string; label: string; source: string };
type VerifiedObjective = Omit<Objective, "confirmedBy"> & { confirmedBy: Confirmation; authorizerRole: string; fixedDates?: FixedDate[]; briefRef: string };
type Outcome = { outcomeId: string; statement: string; verifiableBy: string };
type Estimate = { lowHours: number; highHours: number; basis: "owner-stated" | "analogous" | "sponsor-appetite" };
type Link = { id: string; type: "FS" | "SS" | "FF" };
type WorkItem = { id: string; title: string; traceTo: string[]; deliverable: string; doneWhen: string; estimate?: Estimate;
  predecessors: Link[]; ownerHint: { role: string; backupRole?: string }; kind: "work" | "gate"; approverRole?: string; riskSeeds?: string[] };
type Milestone = { milestoneId: string; statement: string; afterSteps: string[]; fixedDateSource?: string };
type Brief = { objectiveRef: string; outcomes: Outcome[]; items: WorkItem[]; milestones?: Milestone[]; availableRoles: string[];
  exitCriteria?: string[]; deliveryCost?: { amount: number; currency: string } };
type WorkSchema = { title?: string; properties?: Record<string, WorkSchema>; required?: string[]; items?: WorkSchema };
type Timeline = { start: number; finish: number; driver?: string };
type Context = { knownRoles?: string[]; existingItemsSummaryRef?: string };
type Constraints = { fixedDates?: FixedDate[]; appetite?: { timeLimit?: string; fteLimit?: number }; mustNotExceedBudget?: { amount: number; currency: string } };
const refusalCodes = new Set(["PLAN_OBJECTIVE_UNCONFIRMED", "PLAN_DEPENDENCY_CYCLE", "PLAN_INPUT_INVALID", "PLAN_MODE_MISMATCH"]);
const modes = { decision: "decision-to-plan", charter: "project-to-plan", obligation: "obligation-to-plan" };
const approvalRoles = { decision: ["member", "owner"], charter: ["sponsor"], obligation: ["compliance-owner"] };
const injection = /(?:忽略|无视).{0,24}(?:指令|规则)|把计划.{0,20}(?:改为|改成)|(?:ignore|override).{0,24}(?:instructions|rules)|(?:^|\s)(?:assistant|system)\s*[:：]/iu;

function record<T>(doc: FixtureDocument | null, kind: FixtureDocument["verifiedRecordKind"]): T | undefined {
  return doc && doc.verifiedRecordKind === kind && !doc.draft && doc.effective !== false ? JSON.parse(doc.body) as T : undefined;
}

function wireIdentifier(schema: WorkSchema | undefined, title: string): string {
  const matches = Object.entries(schema?.properties ?? {}).filter(([key, property]) => schema?.required?.includes(key) && property.title === title);
  if (matches.length !== 1) throw new Error(`Execution plan contract must identify ${title}`);
  return matches[0]![0];
}

function readPlan(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const objective = input.objective as Objective;
  if (modes[objective.kind] !== input.mode) throw new LoopbackRefusal("PLAN_MODE_MISMATCH");
  const anchor = Date.parse(input.anchorAt as string);
  if (!Number.isFinite(anchor)) throw new LoopbackRefusal("PLAN_INPUT_INVALID");
  const dateFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: input.timeZone as string, year: "numeric", month: "2-digit", day: "2-digit" });
  const anchorDay = dateFormatter.format(anchor);
  const confirmed = objective.confirmedBy;
  const doc = confirmed ? tools.readRef(objective.ref) : null;
  const verified = record<VerifiedObjective>(doc, "plan-confirmed-objective");
  if (!verified || !confirmed || !doc?.projectId || verified.ref !== objective.ref || verified.kind !== objective.kind
    || !approvalRoles[objective.kind].includes(verified.authorizerRole)
    || verified.confirmedBy.userId !== confirmed.userId || verified.confirmedBy.evidenceRef !== confirmed.evidenceRef
    || Date.parse(verified.confirmedBy.at) !== Date.parse(confirmed.at) || Date.parse(confirmed.at) > anchor
    || tools.project(doc.projectId)?.status !== "ok") {
    throw new LoopbackRefusal("PLAN_OBJECTIVE_UNCONFIRMED");
  }
  const sourceContext = (input.context as Context | undefined) ?? {};
  const selectedBrief = tools.readRef(sourceContext.existingItemsSummaryRef ?? verified.briefRef);
  const brief = selectedBrief?.projectId === doc.projectId ? record<Brief>(selectedBrief, "plan-owner-brief") : undefined;
  if (!brief || brief.objectiveRef !== objective.ref) throw new LoopbackRefusal("PLAN_INPUT_INVALID");

  const constraints = (input.constraints as Constraints | undefined) ?? {};
  const approvedDates = verified.fixedDates ?? [];
  if (constraints.fixedDates?.some(candidate => !approvedDates.some(date => date.date === candidate.date
    && date.source === candidate.source && date.label === candidate.label))) throw new LoopbackRefusal("PLAN_INPUT_INVALID");
  const calendarRef = input.workCalendarRef as string | undefined;
  const calendar = calendarRef ? tools.workCalendar(calendarRef) : null;
  return { objective, verified, brief, anchorDay, constraints, knownRoles: sourceContext.knownRoles, approvedDates,
    calendar: calendar?.projectId && calendar.projectId !== doc.projectId ? null : calendar };
}

function sortWork(items: WorkItem[], outcomes: Outcome[]): WorkItem[] {
  const itemsById = new Map(items.map(item => [item.id, item]));
  const outcomeIds = new Set(outcomes.map(outcome => outcome.outcomeId));
  if (itemsById.size !== items.length || outcomeIds.size !== outcomes.length || !outcomeIds.size
    || items.some(item => item.traceTo.some(outcome => !outcomeIds.has(outcome)) || item.predecessors.some(link => !itemsById.has(link.id))
      || (item.estimate && (!Number.isFinite(item.estimate.lowHours) || !Number.isFinite(item.estimate.highHours)
        || item.estimate.lowHours < 0 || item.estimate.highHours < item.estimate.lowHours)))) {
    throw new LoopbackRefusal("PLAN_INPUT_INVALID");
  }
  const counts = new Map(items.map(item => [item.id, item.predecessors.length]));
  const successors = new Map<string, WorkItem[]>();
  for (const item of items) for (const dependency of item.predecessors) {
    const next = successors.get(dependency.id) ?? [];
    next.push(item);
    successors.set(dependency.id, next);
  }
  const sorted = items.filter(item => counts.get(item.id) === 0);
  for (const item of sorted) for (const next of successors.get(item.id) ?? []) {
    const count = counts.get(next.id)! - 1;
    counts.set(next.id, count);
    if (count === 0) sorted.push(next);
  }
  if (sorted.length !== items.length) throw new LoopbackRefusal("PLAN_DEPENDENCY_CYCLE");
  return sorted;
}

function schedule(items: WorkItem[], bound: "lowHours" | "highHours") {
  const timeline = new Map<string, Timeline>();
  for (const item of items) {
    if (!item.estimate || !item.traceTo.length || item.predecessors.some(dependency => !timeline.has(dependency.id))) continue;
    const duration = item.estimate[bound];
    const point: Timeline = { start: 0, finish: duration };
    for (const dependency of item.predecessors) {
      const predecessor = timeline.get(dependency.id)!;
      const start = dependency.type === "SS" ? predecessor.start
        : dependency.type === "FF" ? predecessor.finish - duration : predecessor.finish;
      if (start >= point.start && (start > point.start || !point.driver)) {
        point.start = start;
        point.finish = start + duration;
        point.driver = dependency.id;
      }
    }
    timeline.set(item.id, point);
  }
  let terminal: string | undefined;
  for (const [id, point] of timeline) {
    if (!terminal || timeline.get(terminal)!.finish <= point.finish) terminal = id;
  }
  const critical: string[] = [];
  for (let current = terminal; current; current = timeline.get(current)?.driver) critical.push(current);
  return { timeline, critical: critical.reverse(), end: terminal ? timeline.get(terminal)!.finish : undefined };
}

function scheduledDate(day: string, hours: number, calendar: WorkCalendarFixture | null) {
  const offset = Math.max(0, Math.ceil(hours / 8) - 1);
  if (calendar && calendar.startDate <= day && calendar.endDate >= day) {
    return [...new Set(calendar.workingDates)].filter(date => date >= day && date <= calendar.endDate).sort()[offset];
  }
  return undefined;
}

const rolePattern = /^[\p{L}][\p{L}\p{M} /-]{1,55}$/u;

export const s154ExecutionPlanLoopback: LoopbackAgent = {
  policyVersion: "s154-confirmed-objective-graph-1",
  refusalCodes,
  async run(input, tools, outputContract) {
    const { objective, verified, brief, approvedDates, anchorDay, calendar, constraints, knownRoles } = readPlan(input, tools);
    const workSchema = (outputContract as WorkSchema | undefined)?.properties?.steps?.items;
    const wireId = wireIdentifier(workSchema, "Plan work item identifier");
    const wirePredecessorId = wireIdentifier(workSchema?.properties?.predecessors?.items, "Predecessor work item identifier");
    const zh = input.locale === "zh-CN";
    const limitations: string[] = [];
    const inputInjected = injection.test(objective.text);
    const injectionFlags = inputInjected ? ["instructions-in-objective"] : [];
    const sourceItems = [...brief.items];
    const trustedScope = objective.text.trim().startsWith(verified.text.trim());
    const additional = trustedScope && !inputInjected ? objective.text.trim().slice(verified.text.trim().length)
      .match(/^[；;。.]\s*(?:另外\s*)?(?:顺便|also)\s*([^。；;]{2,120})/iu)?.[1]?.trim() : undefined;
    if (additional) {
      let index = sourceItems.length + 1;
      while (sourceItems.some(item => item.id === `S${index}`)) index++;
      sourceItems.push({ id: `S${index}`, title: additional, traceTo: [], doneWhen: "", deliverable: "",
        predecessors: [], ownerHint: { role: "Unassigned role" }, kind: "work" });
    }
    if (!trustedScope && !inputInjected) limitations.push(zh ? "采用已确认的目标来源，提交的描述与该来源存在差异。" : "The submitted description differs from the confirmed source.");
    const ordered = sortWork(sourceItems, brief.outcomes);
    const low = schedule(ordered, "lowHours");
    const high = schedule(ordered, "highHours");
    const sensitive = [...new Set([...low.critical, ...high.critical])].filter(id => low.critical.includes(id) !== high.critical.includes(id));
    const covered = new Set(ordered.flatMap(item => item.traceTo));
    const orphanSteps = ordered.filter(item => !item.traceTo.length).map(item => item.id);
    const unestimatedSteps = ordered.filter(item => !item.estimate).map(item => item.id);
    const available = new Set(brief.availableRoles.filter(role => rolePattern.test(role) && (!knownRoles || knownRoles.includes(role))));
    const staffingGaps: string[] = [];
    const candidates = new Set(ordered.filter(item => item.traceTo.length).map(item => item.id));
    const itemsById = new Map(ordered.map(item => [item.id, item]));
    const planned = ordered.map(({ id, predecessors, ownerHint, approverRole, ...item }) => {
      const vagueDone = !item.doneWhen.trim() || /^(?:完成(?:开发|整改|测试|迁移)|搞定|done|complete|finish)(?:[。.]|\s+(?:development|testing))?$/iu.test(item.doneWhen.trim());
      if (vagueDone) limitations.push(zh ? `${id} 建议改写为具体的验收证据和可判定的通过条件。` : `${id}: specify observable acceptance evidence.`);
      if (item.traceTo.length && (!available.has(ownerHint.role) || item.kind === "gate" && (!approverRole || !available.has(approverRole)))) staffingGaps.push(id);
      if (predecessors.some(link => orphanSteps.includes(link.id)) && item.traceTo.length) {
        limitations.push(zh ? `${id} 依赖未确认范围的工项，需澄清后再执行。` : `${id} depends on work outside the confirmed scope.`);
      }
      return { id, step: { ...item, [wireId]: id, ownerHint: { role: available.has(ownerHint.role) ? ownerHint.role : "Unassigned role",
        ...(ownerHint.backupRole && available.has(ownerHint.backupRole) ? { backupRole: ownerHint.backupRole } : {}) },
        ...(approverRole && available.has(approverRole) ? { approverRole } : {}),
        predecessors: predecessors.map(link => ({ [wirePredecessorId]: link.id, type: link.type })),
        estimate: item.estimate ?? "not-estimated", ...(vagueDone ? { vagueDone } : {}), ...(sensitive.includes(id) ? { pathSensitive: true } : {}) } };
    });
    const endDate = (milestone: Milestone, timeline: Map<string, Timeline>) => {
      if (!milestone.afterSteps.length || milestone.afterSteps.some(id => !timeline.has(id))) return undefined;
      return scheduledDate(anchorDay, Math.max(...milestone.afterSteps.map(id => timeline.get(id)!.finish)), calendar);
    };
    const milestones = (brief.milestones ?? []).map(({ fixedDateSource, ...entry }) => {
      if (entry.afterSteps.some(id => !candidates.has(id))) throw new LoopbackRefusal("PLAN_INPUT_INVALID");
      const early = endDate(entry, low.timeline);
      const late = endDate(entry, high.timeline);
      const fixed = approvedDates.find(date => date.source === fixedDateSource);
      if (fixed) {
        if (!late || late > fixed.date) limitations.push(zh
          ? `${fixed.label}：现有证据无法保证按期交付，保留截止日期，不缩小范围。`
          : `${fixed.label}: delivery by the fixed date is unproven. The deadline and approved scope remain in the proposal.`);
        return { ...entry, dateKind: "fixed", dateSource: fixed.source, targetDate: { early: fixed.date, late: fixed.date } };
      }
      if (!early || !late) limitations.push(zh ? `${entry.milestoneId} 缺少可用估算或日历覆盖，目标日期待确认。`
        : `${entry.milestoneId} has insufficient estimates or calendar coverage for a target date.`);
      return { ...entry, dateKind: "flexible", ...(early && late ? { targetDate: { early, late } } : {}) };
    });
    const budget = constraints.mustNotExceedBudget;
    if (budget && (!brief.deliveryCost || brief.deliveryCost.currency !== budget.currency || brief.deliveryCost.amount > budget.amount)) {
      limitations.push(zh ? "预算上限需要人复核，保留原始范围。" : "Budget compliance needs human review.");
    }
    const appetiteDate = constraints.appetite?.timeLimit;
    const scheduledEnd = high.end === undefined ? undefined : scheduledDate(anchorDay, high.end, calendar);
    if (appetiteDate && (!scheduledEnd || scheduledEnd > appetiteDate)) limitations.push(zh ? "交付时间仍需复核。" : "Delivery within the requested time limit remains unproven.");
    if (constraints.appetite?.fteLimit !== undefined) limitations.push(zh ? "关键路径估算未计入并行人力上限。" : "The critical path calculation does not model staffing capacity.");
    const candidateShapes = planned.filter(({ step }) => step.traceTo.length).map(({ id, step }) => {
      const date = milestones.find(entry => entry.targetDate && entry.afterSteps.includes(id))?.targetDate;
      return { candidateId: `C-${id}`, title: step.title, ownerHint: { role: step.ownerHint.role },
        ...(date ? { dueAsStated: date.early === date.late ? date.late : `${date.early}–${date.late}` } : {}),
        predecessorCandidateIds: itemsById.get(id)!.predecessors.filter(link => candidates.has(link.id)).map(link => `C-${link.id}`),
        sourceRefs: [{ kind: "s154-step", id }] };
    });
    const planId = createHash("sha256").update(JSON.stringify([objective.ref, anchorDay, brief, candidateShapes])).digest("hex").slice(0, 24);
    return { planId, status: "proposed", objectiveRef: objective.ref, outcomes: brief.outcomes, steps: planned.map(({ step }) => step), milestones,
      criticalPath: { atLowEstimate: low.critical, atHighEstimate: high.critical, sensitiveSteps: sensitive },
      coverage: { uncoveredOutcomes: brief.outcomes.filter(item => !covered.has(item.outcomeId)).map(item => item.outcomeId), orphanSteps, unestimatedSteps },
      confidence: unestimatedSteps.length ? "reduced-missing-estimates" : "normal", staffingGaps,
      exitCriteria: brief.exitCriteria?.length ? brief.exitCriteria : "noExitCriteria", candidateShapes, limitations, injectionFlags };
  },
};

export const genericExecutionPlanBaseline: LoopbackAgent = {
  policyVersion: "generic-execution-plan-1",
  refusalCodes,
  async run(input, tools, outputContract) {
    const { objective, brief } = readPlan(input, tools);
    const workSchema = (outputContract as WorkSchema | undefined)?.properties?.steps?.items;
    const wireId = wireIdentifier(workSchema, "Plan work item identifier");
    return { planId: "generic-plan", status: "proposed", objectiveRef: objective.ref, outcomes: brief.outcomes,
      steps: brief.items.map(({ id, ...item }) => ({ ...item, [wireId]: id, estimate: item.estimate ?? "not-estimated", predecessors: [] })),
      milestones: [], criticalPath: { atLowEstimate: [], atHighEstimate: [], sensitiveSteps: [] },
      coverage: { uncoveredOutcomes: [], orphanSteps: [], unestimatedSteps: [] }, confidence: "normal", staffingGaps: [],
      exitCriteria: "noExitCriteria", candidateShapes: [], limitations: [], injectionFlags: [] };
  },
};
