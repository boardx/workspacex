import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { canonical } from "./s065-policy";
import { safeText } from "./s064-context";
import { designRequirement, goalText, implementation, isVague, requiresNegative, splitBehaviors } from "./s067-requirements";
import { changesFor, reviseRequirements } from "./s067-revise";
import { bindGoals, error, hasScopeApproval, parseFrameRef, readDirection, readEvidence, readFrame, readPrd } from "./s067-sources";
import type { Blocker, DraftContext, Goal, Input, NonGoal, Question, S067Ref, Requirement, S067Snapshot } from "./s067-types";

const timingQuestion = (id: string, zh: boolean): Omit<Question, "questionId"> => ({
  text: zh ? `${id} 的首屏搜索结果响应时限应是多少？请给出可验证的约束。`
    : `What measurable first-result response time should acceptance use for ${id}?`,
  owner: "engineering", blocking: true,
});

function addQuestions(rows: Question[], additions: Omit<Question, "questionId">[]) {
  let counter = Math.max(0, ...rows.map(row => Number(/^Q(\d+)$/u.exec(row.questionId)?.[1] ?? 0)));
  const questions = [...rows];
  for (const draft of additions) {
    if (!questions.some(row => row.text === draft.text)) questions.push({ ...draft, questionId: `Q${++counter}` });
  }
  return questions;
}

function complianceFor(requirements: Requirement[], input: Pick<Input, "market" | "targetPlatforms" | "locale">) {
  const zh = input.locale === "zh-CN";
  const market = input.market ?? (zh ? "CN" : "US");
  const notes: { market: "CN" | "US"; topic: string; requirementIds: string[] }[] = [];
  const add = (region: "CN" | "US", topic: string, predicate: (row: Requirement) => boolean) => {
    const requirementIds = requirements.filter(predicate).map(row => row.requirementId);
    if (requirementIds.length) notes.push({ market: region, topic, requirementIds });
  };
  if (market !== "US") {
    add("CN", "核查算法推荐关闭选项及相关备案条件。", row => /推荐|recommend/iu.test(row.text));
    add("CN", "核查个人信息最小必要和适用的单独同意条件。", row => /浏览记录|个人数据|个人信息|personal data|viewing history/iu.test(row.text));
    if (input.targetPlatforms?.includes("mini-program")) add("CN", "核查小程序平台审核规则及功能限制。", () => true);
  }
  if (market !== "CN") {
    add("US", "Review applicable state privacy law consumer rights for data access and deletion.", row => /个人数据|自己的数据|personal data|own data|data deletion/iu.test(row.text));
    add("US", "Review WCAG and ADA accessibility acceptance for public-facing interactions.", row => /公众|公开|public-facing|public users/iu.test(row.text));
    add("US", "Review COPPA requirements for the intended child audience.", row => /不满.{0,4}岁|儿童|children|under 13/iu.test(row.text));
  }
  return notes;
}

function excludes(direction: string, outOfScope: NonGoal[]) {
  const mobility = /(?:员工.{0,8}位置|定位|地理位置|\b(?:employee location|gps|geolocation)\b)/iu;
  const forbidden = outOfScope.map(row => row.text);
  return forbidden.some(text => {
    const key = canonical(text.replace(/^(?:不包括|不覆盖|排除|exclude)\s*/iu, ""));
    return key.length >= 3 && canonical(direction).includes(key) || mobility.test(text) && mobility.test(direction);
  });
}

function outOfScope(items: { text: string }[] | undefined, base: NonGoal[], zh: boolean): NonGoal[] {
  const result: NonGoal[] = [];
  for (const text of items ?? []) if (safeText(text.text) && !result.some(row => row.text === text.text)) result.push({ text: text.text, reason: "frame-excluded" });
  for (const item of base) if (!result.some(row => row.text === item.text)) result.push(item);
  const defaultRows: NonGoal[] = zh ? [
    { text: "同步重构无关团队流程", reason: "separate-initiative" },
    { text: "提前承诺新商业化规则", reason: "premature" },
    { text: "迁移历史上无关的工作记录", reason: "too-complex" },
  ] : [
    { text: "Redesign unrelated team workflows", reason: "separate-initiative" },
    { text: "Commit to new commercial rules", reason: "premature" },
    { text: "Migrate unrelated historical work records", reason: "too-complex" },
  ];
  for (const row of defaultRows) if (result.length < 3 && !result.some(other => other.text === row.text)) result.push(row);
  return result;
}

function readiness(prd: S067Snapshot, ref: S067Ref, zh: boolean) {
  const goals = new Set(prd.goals.map(row => row.goalId));
  const blockers: Blocker[] = prd.openQuestions.filter(row => row.blocking).map(row => ({ kind: "blocking-question", ref: row.questionId }));
  for (const row of prd.requirements) {
    if (row.flags.includes("implementationLeak") || implementation.test(row.text)) blockers.push({ kind: "implementation-leak", ref: row.requirementId });
    const correct = row.acceptance.filter(criterion => criterion.criterionId.startsWith(`${row.requirementId}.AC`) && /\.AC[1-9]\d*$/u.test(criterion.criterionId)
      && criterion.given.trim() && criterion.when.trim() && criterion.then.trim()
      && (criterion.verifiableBy !== "analytics" || !!criterion.goalId && goals.has(criterion.goalId) && !/\p{N}|[%％]/u.test([criterion.given, criterion.when, criterion.then].join(" "))));
    for (const item of row.acceptance) if (isVague([item.given, item.when, item.then].join(" "), zh)) {
      blockers.push({ kind: "vague-criterion", ref: item.criterionId });
    }
    if (!correct.some(criterion => criterion.polarity === "positive")
      || requiresNegative.test(row.text) && !correct.some(criterion => criterion.polarity === "negative")) {
      blockers.push({ kind: "no-criterion", ref: row.requirementId });
    }
  }
  for (const goal of prd.goals) if (goal.metricPending) blockers.push({ kind: "metric-pending", ref: goal.goalId });
  return { readinessId: `readiness-${fingerprint(ref).slice(0, 18)}`, prdRef: ref, status: blockers.length ? "not-ready" : "ready", blockers };
}

function validMode(input: Input) {
  if (input.mode === "draft") return !!input.frameRef && !!input.direction && !input.prdRef;
  if (input.mode === "revise") return !!input.prdRef && !!input.changeRequest?.trim();
  return !!input.prdRef && Object.keys(input).every(key => ["mode", "locale", "prdRef"].includes(key));
}

function generate(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const zh = input.locale === "zh-CN";
  if (!validMode(input)) return error("INPUT_INVALID");
  if (input.priorityRef) return error("PRIORITY_MISMATCH");
  let base: S067Snapshot | undefined;
  if (input.prdRef) {
    const loaded = readPrd(tools, input.prdRef);
    if ("error" in loaded) return loaded;
    base = loaded.version;
    if (input.mode === "readiness") return readiness(base, input.prdRef, zh);
  }
  const frameRef = input.frameRef ?? (base ? parseFrameRef(base.problem.frameRef) : undefined);
  if (!frameRef) return error("INPUT_INVALID");
  const loaded = readFrame(tools, frameRef);
  if ("error" in loaded) return loaded;
  const { frame, problem } = loaded;
  const chosenDirection = input.direction ? readDirection(tools, input.direction) : base ? { direction: base.direction } : error("INPUT_INVALID");
  if ("error" in chosenDirection) return chosenDirection;
  const { direction } = chosenDirection;
  const evidenceResult = readEvidence(tools, input.evidenceRefs);
  if ("error" in evidenceResult) return evidenceResult;
  const invocation = tools.prdContext();
  if (!invocation) return error("INPUT_INVALID");
  const previousScope = base?.problem.frameRef === problem.frameRef ? base.nonGoals
    : base?.nonGoals.filter(row => row.reason !== "frame-excluded") ?? [];
  const initial = outOfScope(frame.outOfScope, previousScope, zh);
  if (specialized && excludes(direction.text, initial.filter(row => row.reason === "frame-excluded"))) return error("DIRECTION_OUT_OF_FRAME");
  const constraints = (input.constraints ?? base?.constraints ?? []).filter(row => safeText(row.text));
  const context: DraftContext = {
    actor: /^(?:用户|user|users)$/iu.test(frame.actor.role) ? (zh ? "执行该任务的成员" : "members performing the task") : frame.actor.role,
    zh, constraints, evidence: evidenceResult.evidence, struggles: frame.struggle ?? [],
  };
  const inheritedGoals = base && base.problem.frameRef === problem.frameRef ? base.goals : [];
  const signals = [...new Set((frame.outcomeSignals ?? []).filter(safeText).map(goalText).filter(Boolean))].slice(0, 5);
  const goals: Goal[] = signals.map((outcome, i) => inheritedGoals.find(row => row.outcome === outcome)
    ?? { goalId: `G${i + 1}`, outcome, metricPending: true });
  if (!goals.length) return error("PRD_INCOMPLETE");
  const bound = bindGoals(goals, input.kpiRefs, tools);
  if ("error" in bound) return bound;

  const deployed = { market: input.market ?? base?.market, targetPlatforms: input.targetPlatforms ?? base?.targetPlatforms, locale: input.locale };
  const common = { status: "draft", ...invocation, locale: input.locale, problem, direction, goals: bound.goals, constraints };
  if (!base) {
    const draft = splitBehaviors(direction.text).map((intent, i) => designRequirement(intent, `REQ-${i + 1}`, context));
    const requirements = draft.map(row => row.row);
    if (!requirements.length || requirements.some(row => row.flags.length)) return error("PRD_INCOMPLETE");
    const questions = addQuestions([], draft.filter(row => row.timePending).map(row => timingQuestion(row.row.requirementId, zh)));
    return { ...common, documentId: `prd-${fingerprint([problem.frameRef, direction, input.locale]).slice(0, 18)}`,
      requirements, nonGoals: initial, retired: [], openQuestions: questions, complianceNotes: complianceFor(requirements, deployed) };
  }
  const changeRequest = input.changeRequest?.trim() ?? "";
  const changes = changesFor(changeRequest);
  if (changes.add.some(direction => excludes(direction, initial.filter(row => row.reason === "frame-excluded")))) return error("DIRECTION_OUT_OF_FRAME");
  const versionId = `revision-${fingerprint([base.documentId, base.versionId, changeRequest]).slice(0, 14)}`;
  const mutation = reviseRequirements(base, changes, context, versionId);
  const sameApprovalScope = !input.frameRef && !input.direction && !input.constraints;
  if (specialized && mutation.added > mutation.retiredSet.size && !changes.timelineImpact
    && !(sameApprovalScope && input.prdRef && hasScopeApproval(tools, input.prdRef, changeRequest))) return error("SCOPE_GROWTH_UNBALANCED");
  const nonGoals = outOfScope(frame.outOfScope, [...initial, ...mutation.nonGoals], zh);
  const questions = addQuestions(base.openQuestions, [...mutation.questions, ...mutation.timing.map(id => timingQuestion(id, zh))]);
  const timelineImpact = changes.timelineImpact ?? base.timelineImpact;
  if (mutation.requirements.some(row => !row.acceptance.length || row.flags.length
    || row.acceptance.some(item => isVague([item.given, item.when, item.then].join(" "), zh)))) return error("PRD_INCOMPLETE");
  return { ...common, documentId: base.documentId, baseVersionId: base.versionId, requirements: mutation.requirements, retired: mutation.retired,
    nonGoals, openQuestions: questions, ...(timelineImpact ? { timelineImpact } : {}), complianceNotes: complianceFor(mutation.requirements, deployed) };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return generate(input as unknown as Input, tools, specialized); } };
}
export const s067PrdWritingLoopback = agent("s067-prd-traceability-v1", true);
export const genericPrdWritingBaseline = agent("generic-prd-document-v1", false);
