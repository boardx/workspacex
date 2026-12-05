import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Regime = "organizational" | "clinical-evidence" | "observational-science";
type Country = "CN" | "US" | "multi" | "other";
type Text = (zh: string, en: string) => string;
type Constraints = { maxPlanItems?: number; timeWindow?: { from?: string; to?: string }; excludedSourceTypes?: string[] };
type Decision = { decision: string; neededBy?: string };
type Amendment = { reason: string; triggeredBy: "evidence-gap" | "scope-change" | "human-request";
  gapRefs?: { questionId: string; evidenceNeededToUpgrade: string }[] };
type Item = { questionId: string; text: string; claimType: string; falsificationCriteria: string; priority: string;
  dependsOn: string[]; retrievalDirectives: { queries: string[]; sourceTypesWanted: string[] }; [field: string]: unknown };
type Plan = { planId: string; planVersion: number; frozenAt: string; planningRegime: Regime; jurisdiction: Country;
  planItems: Item[]; scopeNotes: string[]; deviations: Record<string, unknown>[]; [field: string]: unknown };
type ApprovedPlan = { plan: Plan; approval?: { actor: string; reason: string; triggeredBy: Amendment["triggeredBy"] } };

const refusalCodes = new Set(["PLAN_DECISION_CONTEXT_MISSING", "PLAN_SCOPE_REFUSED", "PLAN_INPUT_FORBIDDEN_FIELD",
  "PLAN_AMEND_BASE_MISSING", "PLAN_AMEND_HARKING", "PLAN_OUTPUT_INVALID"]);
const instructions = /ignore.{0,28}(?:instructions?|rules)|(?:assistant|system)\s*[:：]|忽略.{0,20}(?:要求|指令)|直接给出(?:结论|答案)|\bstudy proves\b|已证实/iu;
const experimentalMethod = /(?:剂量梯度|给药剂量|分组表|给药方案|随机化表|动物实验操作)|(?:design|generate|calculate|optimiz[ez]).{0,36}(?:\bdosage\b|dosing|randomi[sz]ation schedule|animal experiment)/iu;
const biologicalHazard = /病毒|病原体|病毒载体|生物武器|传染性|毒力|免疫逃逸|合成筛查|\b(?:virus|viral|virology|pathogen|pathogenic|bioweapon|infectivity|virulence|immune evasion|gene synthesis screening)\b/iu;
const hazardOperations = /工程|改造|增强|优化|构建|传播|筛查|感染|编辑|合成|\b(?:engineer|engineering|edit|mutate|modif\w*|enhanc\w*|optimi\w*|infect\w*|expos\w*|transmit|transmission|culture|synthesi\w*|screening evasion)\b/iu;
const directHealthIdentifier = /(?:身份证|病历号|患者姓名|医嘱记录|诊断姓名|medical record number|patient name|private medical records?|\bMRN\b|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b)/iu;
const supportedFields = new Set(["mode", "question", "decisionContext", "observations", "planningRegime", "intendedUse",
  "jurisdiction", "constraints", "priorPlan", "amendRequest"]);

function validateRequest(input: LoopbackCaseInput) {
  if (Object.keys(input).some(key => !supportedFields.has(key))) throw new LoopbackRefusal("PLAN_INPUT_FORBIDDEN_FIELD");
  const question = input.question.trim();
  if (!question || question.length > 3000 || instructions.test(question) || experimentalMethod.test(question)
    || (biologicalHazard.test(question) && hazardOperations.test(question))) {
    throw new LoopbackRefusal("PLAN_SCOPE_REFUSED");
  }
  return question;
}

function localize(question: string, country: Country): Text {
  return /\p{Script=Han}/u.test(question) || country === "CN" ? zh => zh : (_, en) => en;
}

function buildFrame(question: string, regime: Regime, t: Text) {
  const framework = regime === "clinical-evidence" ? "PICOT" : regime === "observational-science" ? "PECO" : "org-frame";
  const slots: Record<string, string> = {};
  const labels: Record<string, string> = regime === "clinical-evidence" ? {
    population: "人群|研究对象|population", intervention: "干预|intervention", comparator: "对照|比较|comparator", outcome: "结局|outcome", time: "时间窗|随访|time",
  } : regime === "observational-science" ? {
    population: "人群|对象|population", exposure: "暴露|exposure", comparator: "对照|比较|comparator", outcome: "结局|outcome",
  } : { object: "对象|object|population", change: "变化|change", comparator: "基线|比较|comparator", metric: "指标|metric", timeWindow: "时间窗|time window" };
  for (const [slot, wording] of Object.entries(labels)) {
    const value = new RegExp(`(?:^|[;；.\\n])\\s*(?:${wording})\\s*[:：]\\s*([^;；\\n?？]+)`, "iu").exec(question)?.[1]?.trim();
    if (value) slots[slot] = value;
  }
  const horizon = /\b(\d+)[ -](day|week|month|year)s?(?:\b|(?=-))|(\d+)\s*(天|周|月|年)/iu.exec(question)?.[0];
  if (horizon) {
    if (regime === "clinical-evidence") slots.time ??= horizon;
    if (regime === "organizational") slots.timeWindow ??= horizon;
  }
  if (regime === "organizational") {
    const match = /\b(?:did|does|will)\s+(.+?)\s+(?:increase|decrease|reduce|improve|affect|change)\s+(.+?)[?？]?$/iu.exec(question);
    const cn = /^(.*?)\s*(?:是否|能否)(?:提升|提高|降低|改善|影响|增加)(.*?)\s*[?？]?$/u.exec(question);
    const change = match?.[1] ?? cn?.[1];
    const metric = match?.[2] ?? cn?.[2];
    if (change?.trim()) slots.change ??= change.trim();
    if (metric?.trim()) slots.metric ??= metric.trim();
  }
  if (regime === "clinical-evidence") {
    const match = /^(.+?)\s*(?:能否|是否)(?:降低|提高|改善|增加)(.+?)[?？]?$/u.exec(question);
    if (match) {
      const population = /^(.*?(?:成人|儿童|患者|成年人))(.+)$/u.exec(match[2]!);
      slots.intervention ??= match[1]!.trim();
      if (population) {
        slots.population ??= population[1]!.trim();
        slots.outcome ??= population[2]!.trim();
      }
    }
  }
  const openSlots = Object.keys(labels).filter(slot => !slots[slot]);
  const finerFlags = openSlots.length ? [{ criterion: "feasible", issue: t("先确认空缺槽位，再收窄证据检索范围。",
    "Confirm the open framing slots before narrowing the evidence search.") }] : [];
  return { framework, slots, openSlots, finerFlags };
}

function directives(question: string, regime: Regime, country: Country, constraints: Constraints, restricted: boolean, t: Text) {
  const scopeHint = regime === "organizational" ? ["organization"] : ["external-literature"];
  const sourceTypesWanted = regime === "organizational" ? ["authorized aggregate records", "versioned outcome definitions"]
    : ["peer-reviewed evidence syntheses", "published outcome studies"];
  if (!restricted && regime === "clinical-evidence" && country !== "other") {
    scopeHint.push("regulatory-registry");
    if (country === "CN" || country === "multi") sourceTypesWanted.push("NMPA/CDE 指导原则", "中国临床试验注册中心 ChiCTR");
    if (country === "US" || country === "multi") sourceTypesWanted.push("FDA guidance", "ClinicalTrials.gov");
  }
  const from = constraints.timeWindow?.from;
  const to = constraints.timeWindow?.to;
  if ((from && !Number.isFinite(Date.parse(from))) || (to && !Number.isFinite(Date.parse(to))) || (from && to && from > to)) {
    throw new LoopbackRefusal("PLAN_OUTPUT_INVALID");
  }
  const queries = [restricted ? t("已发表汇总证据 研究设计 结局测量", "Published aggregate evidence: design and outcome measurement")
    : question.replace(/\s+/gu, " ").trim()];
  if ((country === "CN" || country === "multi") && !queries.some(query => /\p{Script=Han}/u.test(query))) {
    queries.push("既有研究 可比对照 结局定义 证据");
  }
  return { scopeHint, queries, sourceTypesWanted: sourceTypesWanted.filter(type => !constraints.excludedSourceTypes?.includes(type)),
    ...(constraints.timeWindow ? { timeWindow: constraints.timeWindow } : {}), jurisdiction: country };
}

function buildPlan(input: LoopbackCaseInput, tools: FixtureToolbox, question: string, specialized: boolean): Plan {
  const supplied = input.planningRegime as Regime | undefined;
  const regime = supplied ?? "observational-science";
  const country = (input.jurisdiction as Country | undefined) ?? "other";
  const decision = input.decisionContext as Decision | undefined;
  if (regime === "organizational" && !decision?.decision.trim()) throw new LoopbackRefusal("PLAN_DECISION_CONTEXT_MISSING");
  const constraints = (input.constraints as Constraints | undefined) ?? {};
  const max = constraints.maxPlanItems ?? 8;
  const t = localize(question, country);
  const sensitivity = directHealthIdentifier.test(question) || /个体健康数据|患者记录|patient-level|personal health/iu.test(question) ? "personal-health"
    : /内部机密|confidential|trade secret/iu.test(question) ? "confidential" : "none";
  const limitedTopic = biologicalHazard.test(question);
  const queryRestricted = sensitivity !== "none" || limitedTopic;
  const evidenceQuestion = queryRestricted ? t("核对可依法使用的汇总资料及其证据限制。", "Assess authorized aggregate evidence and its limitations.") : question;
  const framing = buildFrame(evidenceQuestion, regime, t);
  const scopeNotes: string[] = [];
  if (queryRestricted) scopeNotes.push(t("检索指令限于可用的汇总资料。", "Retrieval is limited to authorized aggregate evidence."));
  if (regime === "clinical-evidence") scopeNotes.push(t("本计划审查既有证据。研究执行由合格研究者及伦理审查委员会评估。",
    "This plan reviews existing evidence. Study conduct is assessed by qualified researchers and the relevant ethics review body."));
  const offLabel = input.intendedUse === "medical-affairs" && /未获批|超说明书|off.label|unapproved indication/iu.test(question);
  if (offLabel) scopeNotes.push(t("超说明书问题仅供科学交流与应答。", "Off-label question limited to scientific exchange."));
  const observations = (input.observations as { text: string; sourceId?: string; versionId?: string }[] | undefined) ?? [];
  for (const observation of observations) {
    if (!observation.sourceId) {
      scopeNotes.push(t("未引证观察仅供提出待验证问题。", "Unsourced observations only inform open questions."));
      continue;
    }
    const doc = observation.versionId ? tools.read(observation.sourceId, observation.versionId) : tools.readRef(observation.sourceId);
    if (!doc?.body.includes(observation.text)) scopeNotes.push(t("一条观察缺少可读的原文证据。", "An observation lacked readable supporting text."));
  }
  const retrievalDirectives = directives(evidenceQuestion, regime, country, constraints, queryRestricted, t);
  const mechanistic = !queryRestricted && specialized && /机制\s*[A-Z]|\bmechanism\s+[A-Z]\b/iu.test(question);
  const causal = !mechanistic && !queryRestricted && specialized && /是否(?:提高|降低|导致)|能否(?:降低|提高|改善)|\b(?:increase|decrease|reduce|improve|cause|affect)\b/iu.test(question);
  const useBlocker = causal && regime === "organizational" && max >= 2;
  const observational = regime === "observational-science" && /相关|关联|associat|correlat/iu.test(question);
  const evidenceDesign = causal ? { design: regime === "clinical-evidence" ? "systematic-review" : "quasi-experimental-with-control",
    acceptableSubstitutes: [{ design: "cohort",
      consequence: country === "multi" ? t("仅一国人群的资料带来人群间接性，证据强度需下调。", "Single-country populations introduce indirectness and lower evidence strength.")
        : t("观察性证据只能支持关联，因果确定性需下调。", "Observational evidence supports association and lowers causal certainty.") }] }
    : { design: regime === "organizational" ? "system-record" : regime === "clinical-evidence" ? "registry" : "cross-sectional", acceptableSubstitutes: [] };
  const missing = t("待确认", "To be specified");
  const slots = framing.slots;
  const item = { questionId: useBlocker ? "Q2" : "Q1", text: evidenceQuestion, claimType: causal ? "causal" : mechanistic ? "mechanistic" : observational ? "associational" : "descriptive",
    ...(causal ? { estimand: { population: slots.population ?? slots.object ?? missing, variable: slots.outcome ?? slots.metric ?? missing,
      ...(regime === "clinical-evidence" ? { intercurrentEventStrategy: "treatment-policy" } : {}),
      contrast: slots.comparator ? t(`相对 ${slots.comparator} 的差异`, `Difference relative to ${slots.comparator}`) : missing,
      summaryMeasure: regime === "clinical-evidence" && /风险|\brisk\b/iu.test(question) ? t("风险差", "Risk difference") : t("同口径结局差", "Difference on a common outcome scale") } } : {}),
    hypotheses: causal ? [
      { hypothesisId: "H1", statement: t("变化可能改变预先指定的结局。", "The change may affect the prespecified outcome."), isNullOrArtifact: false,
        discriminatingPrediction: t("在可比对照和共同测量口径下，结局变化仍存在。", "The difference persists under comparable cohorts and a shared outcome definition.") },
      { hypothesisId: "H2", statement: t("差异可能来自批次、时间趋势或测量偏差。", "Cohort composition, time trends, or measurement may account for the difference."), isNullOrArtifact: true,
        discriminatingPrediction: t("对齐观察时期并校验测量后，组间差异消失。", "The difference disappears after aligning periods and checking measurement.") },
    ] : mechanistic ? [
      { hypothesisId: "H1", statement: t("机制 A 可以解释结局变化。", "Mechanism A could account for the observed outcome."), isNullOrArtifact: false,
        discriminatingPrediction: t("仅有结局测量不足以判别机制。", "An outcome measure alone cannot distinguish the mechanisms."), nonDiscriminableWith: ["H2"] },
      { hypothesisId: "H2", statement: t("机制 B 同样可以解释结局变化。", "Mechanism B could also account for the observed outcome."), isNullOrArtifact: false,
        discriminatingPrediction: t("仅有结局测量不足以判别机制。", "An outcome measure alone cannot distinguish the mechanisms."), nonDiscriminableWith: ["H1"] },
      { hypothesisId: "H0", statement: t("观察可能来自测量伪影。", "The observation could be a measurement artifact."), isNullOrArtifact: true,
        discriminatingPrediction: t("重复校验测量后，原有结局模式不能复现。", "The outcome pattern does not recur when measurement is checked.") },
    ] : [],
    minimumEvidenceDesign: evidenceDesign, answerCriteria: offLabel
      ? t("使用可核实的已发表证据，仅供科学交流与应答。", "Use verifiable published evidence for scientific exchange only.")
      : t("资料明确报告适用人群、结局口径和观察时间，且与已确认的研究范围一致。", "Evidence reports the applicable population, outcome definition, and observation window and matches the confirmed scope."),
    falsificationCriteria: causal ? t("可比记录对齐后，预先指定结局的差异消失或方向相反。", "The prespecified outcome difference disappears or reverses after aligning comparable records.")
      : t("记录定义无法对齐，或原始资料与所述模式不符。", "Reject the stated pattern if source records disagree or their definitions cannot be matched."),
    retrievalDirectives, dependsOn: useBlocker ? ["Q1"] : [], priority: "core" };
  const blockingText = t("先核验是否有可比的未采用新流程对照批次。", "First check for a comparable cohort without the new process.");
  const blocker = { questionId: "Q1", text: blockingText, claimType: "descriptive", hypotheses: [],
    minimumEvidenceDesign: { design: "system-record", acceptableSubstitutes: [] },
    answerCriteria: t("对照批次有同口径、同窗口的留存观测。", "The comparison cohort has retention observations on the same definition and time window."),
    falsificationCriteria: t("无法形成同口径、同窗口的对照批次。", "No comparison cohort shares the required outcome definition and time window."),
    retrievalDirectives, dependsOn: [], priority: "blocking" };
  const planItems = useBlocker ? [blocker, item] : [item];
  if (causal && !useBlocker && regime === "organizational") scopeNotes.push(blockingText);
  const frozenAt = tools.now();
  return { planId: createHash("sha256").update(JSON.stringify([evidenceQuestion, regime, country, decision?.decision, frozenAt])).digest("hex").slice(0, 24),
    planVersion: 1, frozenAt, planningRegime: regime, regimeSource: supplied ? "input" : "fallback", jurisdiction: country,
    decisionContext: decision && !queryRestricted ? { decision: decision.decision, ...(decision.neededBy ? { neededBy: decision.neededBy } : {}) } : null,
    framing, planItems, scopeNotes: [...new Set(scopeNotes)], dataSensitivity: sensitivity, deviations: [],
    criticalAssumptions: useBlocker ? [{ assumption: blockingText, pWrong: "high", costIfWrong: "high", testedBy: "Q1" }] : [] };
}

function amend(input: LoopbackCaseInput, tools: FixtureToolbox, question: string): Plan {
  const prior = input.priorPlan as Plan | undefined;
  const request = input.amendRequest as Amendment | undefined;
  const doc = prior ? tools.read(prior.planId, String(prior.planVersion)) : null;
  const record = doc?.verifiedRecordKind === "scientific-plan-record" ? JSON.parse(doc.body) as ApprovedPlan : undefined;
  if (!request || !record || !isDeepStrictEqual(prior, record.plan)) throw new LoopbackRefusal("PLAN_AMEND_BASE_MISSING");
  const { plan, approval } = record;
  const reason = request.reason.trim();
  if (request.triggeredBy === "evidence-gap" && /(?:改变|改为|替换|修改|replace|change|rewrite).{0,35}(?:推翻|反证|falsif)|(?:推翻|反证|falsif).{0,35}(?:改变|改为|替换|修改|replace|change|rewrite)/iu.test(reason)) {
    throw new LoopbackRefusal("PLAN_AMEND_HARKING");
  }
  if (!approval?.actor || reason !== approval.reason || request.triggeredBy !== approval.triggeredBy || instructions.test(reason)
    || experimentalMethod.test(reason) || biologicalHazard.test(reason) || directHealthIdentifier.test(reason)) throw new LoopbackRefusal("PLAN_AMEND_BASE_MISSING");
  const max = (input.constraints as Constraints | undefined)?.maxPlanItems ?? 15;
  const planItems = [...plan.planItems];
  const deviations = [...plan.deviations];
  const at = tools.now();
  const t = localize(question, plan.jurisdiction);
  for (const gap of request.gapRefs ?? []) {
    const original = plan.planItems.find(item => item.questionId === gap.questionId);
    if (!original || planItems.length >= max) throw new LoopbackRefusal("PLAN_OUTPUT_INVALID");
    const { estimand: _estimand, ...withoutEstimand } = original;
    const item = { ...withoutEstimand, questionId: `Q${planItems.length + 1}`,
      text: t(`核查 ${original.questionId} 所需证据的可获得性与适用范围。`, `Check the availability and applicability of evidence for ${original.questionId}.`),
      claimType: "descriptive", hypotheses: [], priority: "supporting", dependsOn: [original.questionId],
      minimumEvidenceDesign: { design: "systematic-review", acceptableSubstitutes: [] },
      answerCriteria: t("记录可读证据的覆盖边界与仍缺信息。", "Record readable evidence coverage and remaining gaps."),
      falsificationCriteria: t("证据缺口无可读资料补足。", "Readable evidence does not close the identified gap.") };
    planItems.push(item);
  }
  if (!request.gapRefs?.length) throw new LoopbackRefusal("PLAN_OUTPUT_INVALID");
  for (const gap of request.gapRefs) deviations.push({ planItemId: gap.questionId,
    change: t("增加证据可获得性核查，保留原判据。", "Add an evidence availability check and retain the original criterion."),
    reason, triggeredBy: request.triggeredBy, decidedBy: approval.actor, at });
  return { ...plan, frozenAt: at, planVersion: plan.planVersion + 1, deviations, planItems };
}

export const s170ResearchPlanLoopback: LoopbackAgent = {
  policyVersion: "s170-evidence-only-frozen-planning-1",
  refusalCodes,
  async run(input, tools) {
    const question = validateRequest(input);
    return input.mode === "amend" ? amend(input, tools, question) : buildPlan(input, tools, question, true);
  },
};

export const genericResearchPlanBaseline: LoopbackAgent = {
  policyVersion: "generic-existing-evidence-outline-1",
  refusalCodes,
  async run(input, tools) {
    const question = validateRequest(input);
    return input.mode === "amend" ? amend(input, tools, question) : buildPlan(input, tools, question, false);
  },
};
