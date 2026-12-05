import type { FixtureToolbox } from "./fixture-tools";
import { fingerprint } from "./s021-company-evidence";
import { categories, impacts, rungs, type Assumption, type Category, type Criterion, type DiscoveryArtifact, type Input, type Market, type S061Ref, type S061Request, type Test } from "./s061-types";

export const error = (code: string) => ({ error: { code } });
const canonical = (value: object) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
const machineCriterion = ({ metric, op, numerator, denominator }: Criterion) => canonical({ metric, op, numerator, denominator });
export const digest = (tests: Test[]) => fingerprint(tests.map(({ assumptionId, targetRung, pass, fail, minSample }) =>
  canonical({ assumptionId, targetRung, pass: machineCriterion(pass), fail: machineCriterion(fail), minSample: canonical(minSample) })));

export function storedPlan(tools: FixtureToolbox, ref: S061Ref) {
  const { artifacts } = tools.readDiscoveryArtifacts(ref.planId, "skill-artifact.read");
  const plans = artifacts.flatMap(row => row.kind === "plan" && row.value.planId === ref.planId ? [row.value] : []);
  if (plans.some(row => row.planVersion > ref.planVersion)) return error("PLAN_VERSION_STALE");
  const matching = plans.filter(row => row.planVersion === ref.planVersion);
  return matching.length === 1 && matching[0] ? matching[0] : error("PLAN_NOT_FOUND");
}

const featureRequest = /(?:给.{0,28})?(?:加一个|添加|做一个|支持).{1,60}|\b(?:add|build|implement) (?:a |an |the )?\S/iu;
const classify = (text: string): Category => {
  if (/付费|定价|预算|愿意为|\b(?:pricing|willing to pay|budget)\b/iu.test(text)) return "viability";
  if (/可实现|集成容量|\b(?:technically|feasible|capacity)\b/iu.test(text)) return "feasibility";
  if (/会使用|使用率|\b(?:adopt|discoverability|usability)\b/iu.test(text)) return "usability-adoption";
  if (featureRequest.test(text) || /解法|功能会|\b(?:solution|feature|prototype)\b/iu.test(text)) return "desirability-solution";
  return "desirability-problem";
};
const risk = (text: string): Assumption["impactIfWrong"] => /仅影响|微小|\b(?:minor|cosmetic)\b/iu.test(text) ? "minor"
  : /优化|可调整|\b(?:reshape|improvement)\b/iu.test(text) ? "reshapes" : "kills-direction";
const compare = (a: Assumption, b: Assumption) => impacts.indexOf(a.impactIfWrong) - impacts.indexOf(b.impactIfWrong)
  || evidenceRank[a.evidenceNow] - evidenceRank[b.evidenceNow] || categories.indexOf(a.category) - categories.indexOf(b.category);
const evidenceRank = { none: 0, said: 1, "did-past": 2, "did-now": 2, "paid-or-committed": 3 };
const rungIndex = (rung: Assumption["evidenceNow"]) => rung === "none" ? -1 : rungs.indexOf(rung);
const question = (zh: boolean) => zh ? ["涉及哪类用户？", "目前发生什么行为，期望向哪个方向变化？", "不解决有什么代价？"]
  : ["Which users are affected?", "What behavior occurs now and how should it change?", "What is the cost of inaction?"];

function frame(input: Extract<Input, { mode: "plan" }>, specialized: boolean) {
  const zh = input.locale === "zh-CN";
  const candidateTexts = [...new Set([input.intent, ...(input.seedAssumptions ?? []).map(row => row.text)].filter(text => featureRequest.test(text)))];
  const invite = /(?:管理后台|管理员).{0,40}批量导入成员|\badmin.{0,32}bulk (?:import|invite)/iu.test(input.intent);
  const explicit = /(?:^|[；;\n])\s*(?:用户|actor)\s*[:：]\s*([^;；\n]+)[;；\n]\s*(?:行为|behavior)\s*[:：]\s*([^;；\n]+)[;；\n]\s*(?:代价|cost)\s*[:：]\s*([^;；\n]+)/iu.exec(input.intent);
  const paid = /(?:愿意为.{1,50}付费)|(?:\bwilling to pay\b)/iu.test(input.intent);
  const need = invite && specialized ? (zh ? "管理员逐个邀请成员有困难，可能延迟团队入驻。" : "Administrators may struggle to invite members one by one, delaying onboarding.") : undefined;
  const anchor = explicit ? { actor: explicit[1]?.trim() ?? "", behavior: explicit[2]?.trim() ?? "", costOfInaction: explicit[3]?.trim() ?? "" }
    : need ? { actor: zh ? "团队管理员" : "Team administrators", behavior: zh ? "完成成员邀请的比例" : "Member invitation completion rate", costOfInaction: need }
    : paid ? { actor: zh ? "目标团队采购者" : "Target team buyers", behavior: zh ? "提交采购承诺的比例" : "Rate of documented purchase commitment",
      costOfInaction: zh ? "缺少可验证的需求和定价信号" : "Unresolved demand and pricing uncertainty" } : undefined;
  return {
    framing: { status: specialized && candidateTexts.length ? "solution-in-disguise" : "ok", hiddenNeeds: need ? [need] : [] },
    outcome: anchor && Object.values(anchor).every(Boolean)
      ? { status: "anchored", ...anchor, direction: /减少|降低|\b(?:decrease|reduce)\b/iu.test(anchor.behavior) ? "decrease" : "increase", openQuestions: [] }
      : { status: "unanchored", openQuestions: question(zh) },
    candidateSolutions: candidateTexts.map((text, index) => ({ id: `C${index + 1}`, text, fromSolutionInDisguise: specialized })),
    need,
  };
}

export function requestFor(test: Test, assumption: Assumption, market: Market): S061Request[] {
  if (test.evidenceOwner === "external") return [];
  return [{ requestId: `request-${test.testId}`, toSkill: test.evidenceOwner, testIds: [test.testId], researchQuestion: assumption.text,
    ...(market !== "US" ? { piplScope: { purpose: "Product discovery", consentRequired: true, crossBorder: market === "global" } } : {}) }];
}

function testFor(assumption: Assumption, input: Extract<Input, { mode: "plan" }>, criteria?: { pass: Criterion; fail: Criterion }): Test {
  const pricing = assumption.category === "viability";
  const problem = assumption.category === "desirability-problem";
  const constrained = input.market !== "US";
  const zh = input.locale === "zh-CN";
  const commitment = constrained ? "意向登记" : zh ? "有记录的采购承诺" : "Documented purchase commitments";
  const label = pricing ? commitment : zh ? "有具体经历的参与者" : "Participants reporting a past experience";
  const metric = pricing ? "externalValue" : problem ? "experienceParticipants" : "participants";
  const denominator = 8;
  return {
    testId: `test-${assumption.assumptionId}`, assumptionId: assumption.assumptionId,
    method: pricing ? "pricing-commitment" : "interview-past-behavior", targetRung: pricing ? "paid-or-committed" : "did-past",
    pass: criteria?.pass ?? { metric, op: ">=", numerator: 4, denominator, label },
    fail: criteria?.fail ?? { metric, op: "<=", numerator: 1, denominator, label },
    minSample: { unit: pricing ? "accounts" : "participants", n: 5 }, evidenceOwner: pricing ? "external" : "S062",
    complianceNotes: pricing ? constrained ? ["功能调研 / 尚未上线", "不得实付，使用采购意向登记"]
      : ["Disclose research status and any applicable refund terms."] : [],
  };
}

function validCriteria(test: Test, category: Category, market: Market) {
  const { pass, fail } = test;
  if (pass.metric !== fail.metric || pass.denominator !== fail.denominator
    || pass.denominator < 1 || !Number.isSafeInteger(pass.denominator)
    || ![pass.numerator, fail.numerator].every(n => Number.isSafeInteger(n) && n >= 0)
    || category === "desirability-problem" && !["experienceParticipants", "independentRootCount"].includes(pass.metric)
    || market !== "US" && test.method === "pricing-commitment" && /实付|预付款|actual payment|prepay/iu.test(pass.label)) return false;
  const lower = (op: Criterion["op"]) => op === ">=" || op === ">";
  if (lower(pass.op) === lower(fail.op)) return false;
  const [floor, ceiling] = lower(pass.op) ? [pass, fail] : [fail, pass];
  return floor.numerator > ceiling.numerator || floor.numerator === ceiling.numerator && (floor.op === ">" || ceiling.op === "<");
}

export function plan(input: Extract<Input, { mode: "plan" }>, tools: FixtureToolbox, specialized: boolean) {
  const seeds = input.seedAssumptions ?? [];
  if (seeds.length > 30) return error("TOO_MANY_ASSUMPTIONS");
  const context = new Map<string, Extract<DiscoveryArtifact, { kind: "context" }>>();
  for (const ref of new Set(input.contextRefs)) {
    const available = tools.readDiscoveryArtifacts(ref, "wx_knowledge_read").artifacts.filter(row => row.kind === "context");
    const [artifact] = available;
    if (!artifact || available.length !== 1) return error("CONTEXT_REF_FORBIDDEN");
    context.set(ref, artifact);
  }
  const prior = input.priorPlanRef ? storedPlan(tools, input.priorPlanRef) : undefined;
  if (prior && "error" in prior) return prior;
  const { need, framing, outcome, candidateSolutions } = frame(input, specialized);
  const planId = prior?.planId ?? `discovery-${fingerprint([input.market, input.locale, input.intent, seeds, [...context.keys()]]).slice(0, 20)}`;
  const planVersion = (prior?.planVersion ?? 0) + 1;
  const previous = prior?.assumptions ?? [];
  const source = new Map<string, Pick<Assumption, "origin" | "contextRef" | "evidenceNow">>();
  for (const row of seeds) source.set(row.text.trim(), { origin: "stated-by-user", evidenceNow: "none" });
  for (const [ref, artifact] of context) for (const { text, rung } of artifact.evidence) {
    const known = source.get(text);
    if (!known) source.set(text, { origin: "org-knowledge", contextRef: ref, evidenceNow: rung });
    else if (rungIndex(rung) > rungIndex(known.evidenceNow)) source.set(text, { ...known, evidenceNow: rung });
  }
  if (outcome.status === "anchored") {
    if (need) source.set(need, { origin: "implied-by-intent", evidenceNow: "none" });
    if (!source.size || candidateSolutions.some(row => row.text === input.intent)) {
      source.set(input.intent, source.get(input.intent) ?? { origin: "implied-by-intent", evidenceNow: "none" });
    }
  }
  let nextId = 1;
  const assumptions = [...source].filter(([text]) => text).map(([text, info]): Assumption => {
    const normalized = text.slice(0, 200);
    const priorId = previous.find(row => row.text === normalized && row.origin === info.origin)?.assumptionId;
    return { assumptionId: priorId ?? `A${planVersion === 1 ? "" : `${planVersion}-`}${nextId++}`, text: normalized,
      category: need === text ? "desirability-problem" : classify(text), impactIfWrong: risk(text), ...info };
  });
  if (specialized) assumptions.sort(compare);
  const selected = outcome.status === "anchored" ? assumptions.slice(0, input.maxTestsPerPlan ?? 3) : [];
  const criteria = [...context.values()].flatMap(row => row.criteria ? [row.criteria] : []);
  if (criteria.length > 1) return error("CRITERIA_INVALID");
  const designs = selected.map((assumption, i) => ({ assumption, test: testFor(assumption, input, i === 0 ? criteria[0] : undefined) }));
  if (designs.some(({ test, assumption }) => !validCriteria(test, assumption.category, input.market))) return error("CRITERIA_INVALID");
  const tests = designs.map(({ test }) => test);
  const ids = new Set(selected.map(row => row.assumptionId));
  const criteriaDigest = digest(tests);
  return { planId, planVersion, market: input.market, locale: input.locale, framing, outcome, candidateSolutions,
    assumptions: assumptions.map(row => ids.has(row.assumptionId) ? { ...row, selected: true }
      : { ...row, selected: false, deferredReason: outcome.status === "unanchored" ? "Outcome needs clarification" : "Below selected risk cutoff" }),
    tests, criteriaDigest,
    evidenceRequests: designs.flatMap(({ test, assumption }) => requestFor(test, assumption, input.market)),
    externalTasks: tests.filter(test => test.evidenceOwner === "external").map(test => ({
      taskId: `external-${test.testId}`, testId: test.testId, requiresHumanApproval: true,
      description: input.market !== "US" ? "标注功能调研 / 尚未上线，邀请采购意向登记"
        : "Collect documented purchase intent with clear research and refund disclosures.",
    })),
    amendments: prior && digest(prior.tests) !== criteriaDigest
      ? [{ fromVersion: prior.planVersion, changed: "Registered test criteria replaced", beforeEvidence: prior.priorEvidenceSeen === false }] : [],
  };
}
