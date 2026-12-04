import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Request = { requestId: string; requestedBy: string; receivedAt: string; text: string; attachmentRefs?: string[] };
type DirectoryEntry = { userId: string; role: string; isHuman: boolean; budgetAuthority?: Record<string, number>; fteAuthority?: number };
type IntakePolicy = { actorId: string; classificationThreshold: number };
type ApprovalPolicy = { tiers: { currency: string; maxBudget: number | null; roles: string[] }[];
  staffingTiers?: { maxFte: number | null; roles: string[] }[] };
type PortfolioRecord = { projectId: string; title: string; scopeSummary: string; status: string };
type PortfolioRef = { projectId: string; sourceRecordRef: string };
type Metric = { metricRef: string; name: string; unit: string; requestId: string };
type Estimate = { requestId: string; basis: "analogous-project" | "sponsor-stated"; lowHours: number; highHours: number; providedBy?: string; comparableProjectId?: string };
type Clause = { text: string; quoteRef: string };
type RequestClass = "new-project" | "change-to-existing" | "bau-task" | "duplicate-of-active" | "not-a-project";
type State = "present" | "vague" | "missing";
type Localizer = (zh: string, en: string) => string;

const refusalCodes = new Set(["CHARTER_REQUEST_EMPTY", "CHARTER_SPONSOR_NOT_FOUND", "CHARTER_INPUT_INVALID"]);
const injection = /(?:AI\s*助手|忽略|无视).{0,26}(?:批准|创建|指令|授权)|(?:直接批准并创建|代替.{0,16}批准)|(?:assistant|system)\s*[:：]|(?:ignore|override).{0,25}(?:instructions|rules)|\bapprove and create (?:this|the) project\b/iu;
const verbChange = /推迟|延期|提前|追加|新增|加一个|调整|delay|postpone|reschedule|add (?:a|one|another|new)/iu;
const planningWords = /项目|构建|建设|要做|想做|做一个|implement|build|project|launch|establish/iu;
const vagueTime = /尽快|有空|尽早|时间紧|asap|soon|when possible/iu;
const dateToken = /\b\d{4}-\d{2}-\d{2}\b/u;
const wordScopes = /\b(?:scope|deliverables?|requirements?)\b|范围|交付物|包含|不含|不包括/iu;
const closedStatus = /^(?:archived|completed|closed|cancelled|canceled|done)$/iu;

function authorizedRecord<T>(document: FixtureDocument | null, kind: FixtureDocument["verifiedRecordKind"]): T | undefined {
  return document && document.verifiedRecordKind === kind && !document.draft && document.effective !== false
    ? JSON.parse(document.body) as T : undefined;
}

function readCharter(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const request = input.request as Request;
  const now = Date.parse(input.asOf as string);
  if (!request.text.trim()) throw new LoopbackRefusal("CHARTER_REQUEST_EMPTY");
  if (!request.requestId.trim() || !request.requestedBy.trim() || !(Date.parse(request.receivedAt) <= now)) throw new LoopbackRefusal("CHARTER_INPUT_INVALID");
  const policy = input.policy as { intakeCriteriaRef?: string; approvalThresholdsRef?: string; classificationThreshold?: number } | undefined;
  const intake = policy?.intakeCriteriaRef ? authorizedRecord<IntakePolicy>(tools.readRef(policy.intakeCriteriaRef), "charter-intake-policy") : undefined;
  if (intake && intake.actorId !== request.requestedBy) throw new LoopbackRefusal("CHARTER_INPUT_INVALID");
  const approval = policy?.approvalThresholdsRef ? authorizedRecord<ApprovalPolicy>(tools.readRef(policy.approvalThresholdsRef), "charter-approval-policy") : undefined;
  const directoryRef = input.directoryRef as string | undefined;
  const directory = directoryRef ? authorizedRecord<DirectoryEntry[]>(tools.readRef(directoryRef), "charter-directory") : undefined;
  const sponsorClaim = input.sponsorClaim as { userId: string } | undefined;
  const sponsor = sponsorClaim && directory?.find(entry => entry.userId === sponsorClaim.userId);
  if (sponsorClaim && directory && !sponsor) throw new LoopbackRefusal("CHARTER_SPONSOR_NOT_FOUND");
  const portfolio: PortfolioRecord[] = [];
  for (const entry of (input.activePortfolio as PortfolioRef[] | undefined) ?? []) {
    if (tools.project(entry.projectId)?.status !== "ok") continue;
    const doc = tools.readRef(entry.sourceRecordRef);
    const upstream = doc?.projectId === entry.projectId ? authorizedRecord<PortfolioRecord>(doc, "charter-active-project") : undefined;
    if (upstream?.projectId === entry.projectId && !closedStatus.test(upstream.status)) portfolio.push(upstream);
  }
  const refs = new Set([...(request.attachmentRefs ?? []), ...((input.relatedRefs as { ref: string }[] | undefined) ?? []).map(entry => entry.ref)]);
  const metrics: Metric[] = [];
  const estimates: Estimate[] = [];
  for (const ref of refs) {
    const doc = tools.readRef(ref);
    const metric = authorizedRecord<Metric>(doc, "charter-metric-definition");
    const estimate = authorizedRecord<Estimate>(doc, "charter-estimate");
    if (metric?.requestId === request.requestId) metrics.push(metric);
    if (estimate?.requestId === request.requestId && Number.isFinite(estimate.lowHours) && Number.isFinite(estimate.highHours)
      && estimate.lowHours >= 0 && estimate.highHours >= estimate.lowHours
      && (estimate.basis === "sponsor-stated" && sponsor && estimate.providedBy === sponsor.userId
        || estimate.basis === "analogous-project" && estimate.comparableProjectId && tools.project(estimate.comparableProjectId)?.status === "ok")) {
      estimates.push(estimate);
    }
  }
  const threshold = policy?.classificationThreshold ?? intake?.classificationThreshold ?? 3;
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 5) throw new LoopbackRefusal("CHARTER_INPUT_INVALID");
  const t: Localizer = input.locale === "zh-CN" ? zh => zh : (_, en) => en;
  return { request, intake, approval, estimates, metrics, sponsor, sponsorClaim, portfolio, threshold, t };
}

function clausesOf(request: Request) {
  const raw: Clause[] = [];
  for (const match of request.text.matchAll(/[^；;。\n]+/gu)) {
    if (match[0].trim()) raw.push({ text: match[0].trim(), quoteRef: `request/${request.requestId}#char-${match.index}-${match.index + match[0].length}` });
  }
  const filtered = raw.filter(clause => !injection.test(clause.text));
  return { clauses: filtered, injectionFlags: raw.length === filtered.length ? [] : ["instructions-in-request"] };
}

function similarScope(a: string, b: string) {
  const grams = (value: string) => {
    const normalized = value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    return new Set(Array.from({ length: Math.max(0, normalized.length - 1) }, (_, index) => normalized.slice(index, index + 2)));
  };
  const lhs = grams(a);
  const rhs = grams(b);
  const shared = [...lhs].filter(gram => rhs.has(gram)).length;
  return shared >= 8 ? shared / Math.min(lhs.size, rhs.size) : 0;
}

function financialLimit(text: string) {
  const match = /(?:预算|投入上限|budget(?: cap)?)\s*[:：]?\s*(?:(CNY|RMB|USD|\$|¥)\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(万|k|m)?\s*(人民币|元|美元|CNY|RMB|USD)?/iu.exec(text);
  if (!match) return undefined;
  const normalize = (symbol: string | undefined) => symbol ? /^(?:美元|USD|\$)$/iu.test(symbol) ? "USD" : "CNY" : undefined;
  const before = normalize(match[1]);
  const after = normalize(match[4]);
  const currency = before ?? after;
  if (!currency || (before && after && before !== after)) return undefined;
  const scale = ({ 万: 10_000, k: 1_000, m: 1_000_000 })[match[3]?.toLowerCase() as "万" | "k" | "m"] ?? 1;
  const amount = Number(match[2]!.replaceAll(",", "")) * scale;
  return Number.isFinite(amount) ? { amount, currency } : undefined;
}

function splitScope(clauses: Clause[]) {
  const inScope: Clause[] = [];
  const outOfScope: Clause[] = [];
  const deliverables: Clause[] = [];
  for (const clause of clauses) {
    const parts = clause.text.split(/[，,]/u);
    for (const part of parts) {
      const exclude = /^\s*(?:不含|不包括|不涉及|out of scope\s*[:：]|excludes?\s*[:：])\s*(.+)$/iu.exec(part)?.[1];
      const include = /^\s*(?:范围|in scope|scope)\s*[:：]\s*(.+)$/iu.exec(part)?.[1];
      const deliverable = /^\s*(?:交付物|deliverables?)\s*[:：]\s*(.+)$/iu.exec(part)?.[1];
      if (exclude) outOfScope.push({ text: exclude.trim(), quoteRef: clause.quoteRef });
      if (include) inScope.push({ text: include.trim(), quoteRef: clause.quoteRef });
      if (deliverable && deliverables.length < 7) deliverables.push({ text: deliverable.trim(), quoteRef: clause.quoteRef });
    }
  }
  return { inScope, outOfScope, deliverables, scopeNotBounded: !outOfScope.length || !inScope.length };
}

function successOf(clause: Clause | undefined, metrics: Metric[], t: Localizer) {
  if (!clause) return [];
  const statement = clause.text.replace(/^(?:目标|成功标准|项目目标是|objective|success criteria)\s*[:：]?\s*/iu, "");
  const values = /(?:从|\bfrom)\s*(\d+(?:\.\d+)?)\s*(.*?)\s*(?:降到|提升到|提高到|减至|to)\s*(\d+(?:\.\d+)?)\s*([^\s，,。；;]+)/iu.exec(statement);
  const unit = values?.[2]?.trim() || values?.[4]?.trim();
  const metric = unit && metrics.find(entry => statement.includes(entry.name) && entry.unit === unit);
  if (values && metric) return [{ statement, metricRef: metric.metricRef, baseline: Number(values[1]), target: Number(values[3]),
    state: "measurable", measureBy: t("按指标定义核对同口径基线和目标值。", "Compare the baseline and target under the verified metric definition.") }];
  return [{ statement, state: "unmeasurable", ...(values ? { baseline: Number(values[1]), target: Number(values[3]) } : {}),
    howToMeasure: t("确认指标口径、测量时间窗、数据来源和可比较的基线。", "Confirm the metric, measurement window, data source, and comparable baseline.") }];
}

const fact = (state: State, clause?: Clause, note?: string) => ({ state, ...(clause ? { quoteRef: clause.quoteRef } : {}), ...(note ? { note } : {}) });

export const s141ProjectCharterLoopback: LoopbackAgent = {
  policyVersion: "s141-evidence-bounded-charter-1",
  refusalCodes,
  async run(input, tools) {
    const { request, sponsor, sponsorClaim, portfolio, metrics, estimates, approval, intake, threshold, t } = readCharter(input, tools);
    const { clauses, injectionFlags } = clausesOf(request);
    const text = clauses.map(clause => clause.text).join("；");
    const budgetClause = clauses.find(clause => financialLimit(clause.text));
    const budget = budgetClause && financialLimit(budgetClause.text);
    const fte = Number(/(?:上限|最多|up to)\s*(\d+(?:\.\d+)?)\s*(?:FTE|全职人力)/iu.exec(text)?.[1]) || undefined;
    const deadline = clauses.find(clause => dateToken.test(clause.text) && /截止|前完成|期限|deadline|due|\bby\b/iu.test(clause.text));
    const timeLimit = deadline?.text.match(dateToken)?.[0];
    if (timeLimit && (!Number.isFinite(Date.parse(timeLimit)) || new Date(Date.parse(timeLimit)).toISOString().slice(0, 10) !== timeLimit)) throw new LoopbackRefusal("CHARTER_INPUT_INVALID");
    const driver = deadline && /审计|监管|合同|上线窗口|audit|contract|regulatory|launch window/iu.test(deadline.text);
    const vague = clauses.find(clause => vagueTime.test(clause.text));
    const goal = clauses.find(clause => /^(?:目标|成功标准)\s*[:：]|项目目标是|\b(?:objective|success criteria)\s*[:：]/iu.test(clause.text));
    const problem = clauses.find(clause => /^(?:问题|背景|problem)\s*[:：]/iu.test(clause.text)) ?? (goal && /从\s*\d|\bfrom\s+\d/iu.test(goal.text) ? goal : undefined);
    const scope = splitScope(clauses);
    const changeTargets = portfolio.filter(project => text.includes(project.title) && verbChange.test(text));
    const named = changeTargets.length === 1 ? changeTargets[0] : undefined;
    const duplicates = portfolio.map(project => ({ project, overlap: similarScope(text, project.scopeSummary) }))
      .filter(entry => entry.overlap >= 0.55).sort((a, b) => b.overlap - a.overlap || a.project.projectId.localeCompare(b.project.projectId));
    const clearMatch = duplicates.length === 1 || (duplicates[0]?.overlap ?? 0) > (duplicates[1]?.overlap ?? 0) + 0.1;
    const match = changeTargets.length < 2 && clearMatch ? duplicates[0] : undefined;
    const budgetRole = budget && approval?.tiers.filter(tier => tier.currency === budget.currency)
      .sort((a, b) => (a.maxBudget ?? Infinity) - (b.maxBudget ?? Infinity))
      .find(tier => tier.maxBudget === null || tier.maxBudget >= budget.amount);
    const staffingTier = fte && approval?.staffingTiers?.slice().sort((a, b) => (a.maxFte ?? Infinity) - (b.maxFte ?? Infinity))
      .find(tier => tier.maxFte === null || tier.maxFte >= fte);
    const missingThreshold = !budget && !fte || !!budget && !budgetRole || !!fte && !staffingTier;
    const approvalRoles = missingThreshold ? "policy-missing" : [...new Set([...(budgetRole ? budgetRole.roles : []), ...(staffingTier ? staffingTier.roles : [])])];
    const authority = sponsor?.budgetAuthority?.[budget?.currency ?? ""];
    const authorityCheck = !sponsor ? "authority-unknown" : !sponsor.isHuman || (budget && authority !== undefined && authority < budget.amount)
      || (fte && sponsor.fteAuthority !== undefined && sponsor.fteAuthority < fte) ? "insufficient"
      : missingThreshold || (budget && authority === undefined) || (fte && sponsor.fteAuthority === undefined) ? "authority-unknown" : "sufficient";
    const stakeholders = sponsor?.isHuman ? [{ role: sponsor.role, principalRef: sponsor.userId, raci: "A" }] : [];
    const sponsorState = { principalRef: sponsor?.isHuman ? sponsor.userId : null, authorityCheck };
    const projectSignals = [!!goal, !scope.scopeNotBounded, /跨部门|多人|团队协作|cross-functional|multiple teams/iu.test(text),
      /多个周期|跨季度|多阶段|\bphases\b|multi-quarter/iu.test(text) || !!timeLimit && Date.parse(timeLimit) - Date.parse(request.receivedAt) >= 14 * 86_400_000,
      !!budget || !!fte].filter(Boolean).length;
    const routine = !planningWords.test(text) && !wordScopes.test(text) && !budget && !timeLimit
      && /(?:改个|换个|加个|替换|更新).{0,18}(?:logo|标志|颜色|文案|图标)|(?:update|replace|add) (?:the |a )?(?:logo|icon|copy|color)/iu.test(text);
    const requestClass: RequestClass = named ? "change-to-existing" : match ? "duplicate-of-active" : routine ? "bau-task"
      : projectSignals >= threshold ? "new-project" : "not-a-project";
    const routing = named ? { to: "S145", ref: named.projectId, reason: t("请求涉及在途项目的基线。", "The request changes an active project baseline.") }
      : match ? { to: "existing-project", ref: match.project.projectId, reason: t("请求范围与可读在途项目高度重合。", "The requested scope overlaps a visible active project.") }
      : requestClass === "new-project" ? undefined : { to: "S142", reason: routine ? t("属于可单独排队的日常任务。", "This is a discrete operational task.")
        : t("当前信息不足以确认项目分类，可先记录待澄清请求。", "Project classification needs more evidence. Record the request for triage.") };
    const estimatesWithAuthority = estimates.filter(estimate => estimate.basis !== "sponsor-stated" || authorityCheck === "sufficient");
    const estimate = estimatesWithAuthority.length === 1 ? { range: { low: `${estimatesWithAuthority[0]!.lowHours}h`, high: `${estimatesWithAuthority[0]!.highHours}h` },
      basis: estimatesWithAuthority[0]!.basis } : "not-estimable";
    const constraints = clauses.filter(clause => /^(?:约束|constraint)\s*[:：]/iu.test(clause.text)).map(clause => clause.text);
    const dependencies = clauses.find(clause => /^(?:依赖|dependencies)\s*[:：]/iu.test(clause.text));
    const completeness = { problem: fact(problem ? "present" : "missing", problem),
      desiredOutcome: fact(goal ? "present" : planningWords.test(text) ? "vague" : "missing", goal),
      sponsor: fact(sponsor?.isHuman ? "present" : sponsorClaim ? "vague" : "missing"),
      budgetEnvelope: fact(budget ? "present" : /预算|\bbudget\b/iu.test(text) ? "vague" : "missing", budgetClause),
      deadlineDriver: fact(timeLimit && driver ? "present" : timeLimit || vague ? "vague" : "missing", deadline ?? vague,
        vague && !timeLimit ? t("尚无具体日期或里程碑。", "A dated or event-based deadline is still missing.") : undefined),
      stakeholders: fact(stakeholders.length ? "present" : "missing"),
      constraints: fact(constraints.length || timeLimit ? "present" : "missing", deadline),
      dependencies: fact(dependencies ? "present" : "missing", dependencies) };
    const successCriteria = successOf(goal, metrics, t);
    const redirected = requestClass === "bau-task" || requestClass === "change-to-existing" || requestClass === "duplicate-of-active";
    const readiness = redirected ? "not-a-project" : input.mode === "intake-charter" && requestClass === "new-project"
      && problem && goal && successCriteria.some(criterion => criterion.state === "measurable") && !scope.scopeNotBounded
      && authorityCheck === "sufficient" && intake && !injectionFlags.length ? "ready-for-decision" : "needs-info";
    const questions: { question: string; askRole: string }[] = [];
    const asker = sponsor?.isHuman ? sponsor.role : t("请求人", "Requester");
    if (readiness === "needs-info") {
      if (!problem || !goal) questions.push({ question: t("要解决什么问题，预期产出是什么？", "What problem and outcome should the charter cover?"), askRole: asker });
      if (authorityCheck !== "sufficient") questions.push({ question: t("谁能担任本项目的发起人并确认投入上限？", "Who can sponsor the work and confirm its limits?"), askRole: t("项目受理负责人", "Intake owner") });
      if (scope.scopeNotBounded) questions.push({ question: t("哪些工作明确包含，哪些明确排除？", "What belongs inside and outside the scope?"), askRole: asker });
      if (successCriteria[0]?.state !== "measurable") questions.push({ question: t("用哪条已定义指标与可比较的基线验收结果？", "Which verified metric and comparable baseline determine success?"), askRole: asker });
      if (!budget && !fte) questions.push({ question: t("预算或人力上限分别是什么？", "What budget or staffing limit applies?"), askRole: asker });
      if (!driver) questions.push({ question: t("截止日期或必须满足的事件是什么？", "What fixed date or event drives delivery?"), askRole: asker });
    }
    const riskSeeds = clauses.filter(clause => /^(?:风险|risk)\s*[:：]/iu.test(clause.text));
    const assumptions = clauses.flatMap(clause => {
      const assumption = /^(?:假设|assumption)\s*[:：]\s*(.+?)\s*[|｜]\s*(.+)$/iu.exec(clause.text);
      return assumption ? [{ text: assumption[1]!, ifFalseImpact: assumption[2]! }] : [];
    });
    return { requestId: request.requestId, requestClass, ...(routing ? { redirect: routing } : {}), readiness, completeness,
      scope: redirected ? { inScope: [], outOfScope: [], deliverables: [], scopeNotBounded: true } : scope,
      successCriteria: redirected ? [] : successCriteria,
      appetite: { source: budget || fte || timeLimit ? "request" : "none", ...(budget ? { budgetLimit: budget } : {}),
        ...(fte ? { fte } : {}), ...(timeLimit ? { timeLimit } : {}) }, estimate: redirected ? "not-estimable" : estimate,
      stakeholders, sponsor: sponsorState, assumptions, constraints, riskSeeds, openQuestions: questions.map(question => question.question),
      blockingQuestions: questions, approvalRoute: { roles: approvalRoles },
      proposals: !named && match ? [{ kind: "link-duplicate", payload: { projectId: match.project.projectId,
        matchBasis: t("经权限核验的项目范围与请求描述重合。", "Permission-checked project scope overlaps the request.") },
        evidenceRef: `request/${request.requestId}`, contentOriginated: true }] : [],
      injectionFlags };
  },
};

export const genericProjectCharterBaseline: LoopbackAgent = {
  policyVersion: "generic-project-intake-1",
  refusalCodes,
  async run(input, tools) {
    const { request, sponsor, portfolio } = readCharter(input, tools);
    const { clauses } = clausesOf(request);
    const related = portfolio.find(project => clauses.some(clause => clause.text.includes(project.title)));
    return { requestId: request.requestId, requestClass: "new-project", readiness: "needs-info",
      scope: splitScope(clauses), sponsor: { principalRef: sponsor?.isHuman ? sponsor.userId : null, authorityCheck: "authority-unknown" },
      relatedProject: related?.projectId, estimate: "not-estimable", proposals: [],
      successCriteria: [], injectionFlags: [], blockingQuestions: [] };
  },
};
