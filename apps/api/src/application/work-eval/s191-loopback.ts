import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { commercial, projection, unsafe } from "./s191-public";
import { qbrSources } from "./s191-sources";
import type { Action, GoalStatus, Input } from "./s191-types";
import { isoDay, validRef } from "./source-values";

const minimumCsatSample = 30;
const previousDay = (time: number) => new Date(time - 86_400_000).toISOString().slice(0, 10);
const cleanInternal = (text: string) => text && !unsafe(text) && !/[^\s@]+@[^\s@]+\.[a-z]+/iu.test(text);

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const facts = qbrSources(input, tools);
  if ("error" in facts) return facts;
  const zh = input.locale === "zh-CN";
  const quick = input.mode === "mini-review";
  const { evidence, violations, share } = projection();
  const { account, plan, health, renewal, voc, ledger, usage, support } = facts;
  const handoffs = new Map<"S023" | "S036" | "S189", string>();
  const notes: string[] = [];
  const goalReview = [];
  const goalProgress = [];
  const valueClaims = [];
  const valueHighlights = [];
  const usageHighlights = [];
  const roadmapDiscussion = [];
  const undisclosableQuestions: string[] = [];
  const nextPeriodProposals: Omit<Action, "numbers" | "customerApproved">[] = [];
  const commercialDraft = () => handoffs.set("S036", zh ? "商业请求另行评估" : "Review commercial requests separately");
  const seenGoals = new Set<string>();
  for (const goal of full ? plan?.goals ?? [] : (plan?.goals ?? []).slice(0, 1)) {
    if (!validRef(goal.goalId) || seenGoals.has(goal.goalId)) continue;
    seenGoals.add(goal.goalId);
    if (unsafe(goal.statement) || commercial.test(goal.statement)) {
      commercialDraft();
      continue;
    }
    const row = facts.metric(goal.metricRef);
    const metric = row?.goalId === goal.goalId && Number.isFinite(row.actual) && Number.isFinite(row.target) ? row : undefined;
    let status: GoalStatus = "not-measurable";
    if (metric) {
      const lower = metric.direction === "lower-is-better";
      const met = lower ? metric.actual <= metric.target : metric.actual >= metric.target;
      const improved = metric.previous !== undefined && (lower ? metric.actual < metric.previous : metric.actual > metric.previous);
      status = met ? "met" : improved ? "partially-met" : "not-met";
    }
    goalReview.push({ goalId: goal.goalId, status, evidenceRefs: metric && goal.metricRef ? [goal.metricRef] : [],
      ...(!metric ? { makeMeasurableBy: zh ? "下个周期开始前确认基线、指标和衡量方式。" : "Agree on a baseline and metric before the next period." } : {}) });
    if (!quick) {
      const sharedMetric = metric?.customerApproved && goal.metricRef;
      const summary = sharedMetric && metric ? (zh ? "实际 " + metric.actual + "，目标 " + metric.target + " " + metric.unit
        : "Actual " + metric.actual + ", target " + metric.target + " " + metric.unit)
        : zh ? "待共同核对指标。" : "Confirm the measurement together.";
      if (share("goalProgress." + goal.goalId, [summary], sharedMetric && metric
        ? { sourceRef: sharedMetric, allowed: [String(metric.actual), String(metric.target)] } : undefined)) {
        goalProgress.push({ goalId: goal.goalId, status: sharedMetric ? status : "not-measurable", summary });
      }
    }
    const claim = facts.claim(goal.claimRef);
    const proven = goal.claimRef && claim?.goalId === goal.goalId && cleanInternal(claim.statement) ? claim : undefined;
    if (proven) valueClaims.push({ claim: proven.statement, state: "proven", evidenceRef: goal.claimRef });
    else if (cleanInternal(goal.statement)) valueClaims.push({ claim: goal.statement, state: "unproven" });
    if (!quick && proven?.customerApproved && goal.claimRef && share("valueHighlights." + goal.goalId,
      [proven.statement], { sourceRef: goal.claimRef, allowed: proven.numbers })) {
      valueHighlights.push({ statement: proven.statement, evidenceLabel: proven.source });
    }
  }

  if (!quick && usage && input.usageSummary) {
    for (const metric of usage.metrics) {
      if (!metric.customerApproved || ![metric.previous, metric.current].every(Number.isFinite)) continue;
      const change = metric.previous + " → " + metric.current + " " + metric.unit;
      if (share("usageHighlights." + usageHighlights.length, [metric.metric, change],
        { sourceRef: input.usageSummary.sourceRef, allowed: [String(metric.previous), String(metric.current)] })) {
        usageHighlights.push({ metric: metric.metric, change });
      }
    }
  }
  if (support && input.supportSummary) {
    const add = (metric: string, value: number) => {
      if (!quick && support.customerApproved && Number.isFinite(value)
        && share("usageHighlights." + usageHighlights.length, [metric, String(value)],
          { sourceRef: input.supportSummary!.sourceRef, allowed: [String(value)] })) usageHighlights.push({ metric, change: String(value) });
    };
    add(zh ? "新增工单" : "Tickets opened", support.ticketsOpened);
    add(zh ? "关闭工单" : "Tickets closed", support.ticketsClosed);
    if (typeof support.csatAvg === "number") {
      if ((support.csatN ?? 0) < minimumCsatSample) notes.push(zh ? "CSAT 样本不足" : "CSAT sample too small");
      else add("CSAT", support.csatAvg);
    }
  }
  for (const requested of quick ? [] : input.roadmapItems ?? []) {
    const item = facts.roadmap(requested.itemId);
    if (!item || item.itemId !== requested.itemId || !item.disclosureApproved || !item.approvedBy || !requested.disclosureApproved) {
      undisclosableQuestions.push(zh ? "该路线图事项待确认披露口径。" : "Confirm what may be shared about this roadmap item.");
      continue;
    }
    if (share("roadmapDiscussion." + item.itemId, [item.title], { sourceRef: item.itemId, allowed: item.numbers ?? [] })) {
      roadmapDiscussion.push({ itemId: item.itemId, title: item.title });
    }
  }
  for (const action of plan?.nextActions ?? []) {
    const { action: label, measure, customerOwnerRole, usOwnerRole } = action;
    const fields = [label, measure, customerOwnerRole, usOwnerRole];
    if (fields.some(text => commercial.test(text) || unsafe(text))) {
      commercialDraft();
      continue;
    }
    if (action.customerApproved && nextPeriodProposals.length < 3 && input.successPlan && share("nextPeriodProposals." + nextPeriodProposals.length,
      fields, { sourceRef: input.successPlan.planRef, allowed: action.numbers ?? [] })) {
      nextPeriodProposals.push({ action: label, measure, customerOwnerRole, usOwnerRole });
    }
  }
  const prewireAt = previousDay(facts.meeting ?? isoDay(input.periodEnd));
  const hardTopics = [ledger, renewal, voc, health].flatMap(record => (record?.topics ?? [])
    .filter(topic => cleanInternal(topic.topic) && cleanInternal(topic.who))
    .map(topic => ({ topic: topic.topic, source: topic.source, preWire: { who: topic.who, byDate: prewireAt, points: topic.points.filter(cleanInternal) } })));
  const deadline = renewal?.actionBy ? isoDay(renewal.actionBy) : NaN;
  const timing = facts.meeting === undefined || !Number.isFinite(deadline) ? "unknown" : facts.meeting < deadline ? "before" : "after";
  const agenda = [
    { slot: "goals", minutes: quick ? 10 : 20, owner: "customer" },
    { slot: "next-actions", minutes: 10, owner: "us" },
  ];
  if (!quick && zh && account.executiveRemarks) agenda.unshift({ slot: "executive-remarks", minutes: 5, owner: "customer" });
  agenda.forEach((slot, i) => share("agenda." + i, [String(slot.minutes)], {
    sourceRef: "qbr-agenda-policy", allowed: ["5", "10", "20"],
  }));
  const consistencyCheck = { passed: violations.length === 0, violations };
  const customerView = consistencyCheck.passed ? { agenda, goalProgress, valueHighlights, usageHighlights, roadmapDiscussion, nextPeriodProposals }
    : { agenda: [], goalProgress: [], valueHighlights: [], usageHighlights: [], roadmapDiscussion: [], nextPeriodProposals: [] };
  return { mode: input.mode, accountRef: input.accountRef, period: { start: input.periodStart, end: input.periodEnd },
    internalView: { goalReview, valueClaims, hardTopics, undisclosableQuestions, notes, evidenceTable: evidence,
      ...(health ? { healthNote: { s035Ref: input.healthResultRef } } : {}),
      ...(renewal ? { renewalNote: { s033Ref: input.renewalContext?.s033Ref, qbrRelativeToActionBy: timing } } : {}) },
    customerView, consistencyCheck,
    handoffs: [...handoffs].map(([to, reason]) => ({ to, reason })), proposals: [] };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s191QbrLoopback = agent("s191-qbr-preparation-v1", true);
export const genericQbrBaseline = agent("generic-qbr-preparation-v1", false);
