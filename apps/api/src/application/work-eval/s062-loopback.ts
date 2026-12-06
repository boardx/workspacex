import { generalizationClaimThreshold } from "../../domain/interview/generality-claim";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { fingerprint } from "./s021-company-evidence";
import { writeGuide } from "./s062-guide";
import { blocking, consent, consentExclusion, hasDecision, isChinese, organizeResearch, personalKeys, safeText, sampling } from "./s062-research";
import type { Input } from "./s062-types";

const error = (code: string, detail?: object, retryable = false) =>
  ({ error: { code: `S062_${code}`, retryable, ...(detail ? { detail } : {}) } });

function validate(input: Input) {
  const c = input.constraints;
  if (input.mode === "evaluative" && !input.concept?.description.trim()) return "IN1";
  const hypothesisIds = input.hypotheses?.map(row => row.hypothesisId) ?? [];
  if (new Set(hypothesisIds).size !== hypothesisIds.length) return "IN2";
  if (!Number.isInteger(c.plannedMinutes) || c.plannedMinutes < 15 || c.plannedMinutes > 120
    || !Number.isInteger(c.maxSessions) || c.maxSessions < 1 || c.maxSessions > 60) return "IN3";
  if (c.channels.some(channel => channel === "own-students" || channel === "school-partner") && input.domainProfile !== "learning") return "IN4";
  if ((c.jurisdiction !== "US" && !c.languages.includes("zh-CN")) || (c.jurisdiction !== "CN" && !c.languages.includes("en-US"))) return "IN5";
  return undefined;
}

function run(raw: unknown, tools: FixtureToolbox, specialized: boolean) {
  const keys = personalKeys(raw);
  if (keys.length) return error("PII_IN_REQUEST", { keys });
  const input = raw as Input;
  const rule = validate(input);
  if (rule) return error("INVALID_INPUT", { rule });
  const zh = isChinese(input);
  const domainProfile = input.domainProfile ?? (input.mode === "learning-needs" ? "learning" : "product");
  let experiencePrompt: string | undefined;
  if (input.existingInterviewId) {
    if (!tools.has("interview.read")) return error("CAPABILITY_NOT_GRANTED", { category: "interview.read" });
    const template = tools.readInterviewPlanningTemplate(input.existingInterviewId);
    if (!template) return error("INTERVIEW_NOT_VISIBLE", { interviewId: input.existingInterviewId });
    experiencePrompt = template.experiencePrompt;
  }
  const decision = input.decision?.trim() ?? "";
  const cleanDecision = safeText(decision) ? decision : "";
  const common = {
    planId: `interview-plan-${fingerprint([input.mode, input.locale, cleanDecision, input.constraints.maxSessions]).slice(0, 18)}`,
    mode: input.mode, domainProfile, locale: input.locale, evidenceMode: "participant",
    decision: cleanDecision, stoppingRule: { noNewCodeConsecutiveSessions: 2, maxSessions: input.constraints.maxSessions },
    consentPlan: consent(input), pilotExcludedFromCorpus: true,
  };
  const clarify = (field: "decision" | "targetPopulation", why: string) => ({
    ...common, status: "needs-clarification", clarificationsNeeded: [{ field, why }], researchQuestions: [],
    droppedRqs: [], notAnswerableByInterview: [], strata: [], screener: [], recruitmentBias: [], sampleRationale: "",
    sensitiveQuestions: [], removedSensitiveQuestions: [], guide: [], qualityFindings: [], schedule: [], limitations: [],
  });
  if (!hasDecision(cleanDecision)) return clarify("decision", zh ? "指出研究结果会改变的具体选择或行动。" : "State the choice or action that the evidence could change.");
  if (!input.targetPopulation.trim() || !input.context.who.trim()) return clarify("targetPopulation", zh ? "请明确有相关经历的目标人群。" : "Specify the group with relevant experience.");
  let threshold: number;
  try {
    if (!tools.isInterviewPlanningThresholdAvailable()) return error("THRESHOLD_UNAVAILABLE", undefined, true);
    threshold = generalizationClaimThreshold();
  } catch {
    return error("THRESHOLD_UNAVAILABLE", undefined, true);
  }

  const { researchQuestions, droppedRqs, removedSensitiveQuestions, notAnswerableByInterview, drafts, allowedSensitive } =
    organizeResearch(input, input.priorEvidence ?? [], specialized);
  if (!researchQuestions.length) return { ...clarify("decision", zh ? "已有证据覆盖当前问题，请补充仍待回答的决策。" : "Existing evidence answers the questions. Provide a remaining decision."),
    droppedRqs, removedSensitiveQuestions, notAnswerableByInterview };
  const { strata, screener, recruitmentBias, limitations, findings } = sampling(input, researchQuestions, threshold, specialized);
  const secondaryLocales = [...new Set(input.constraints.languages)].filter(locale => locale !== input.locale);
  const localizableDrafts = secondaryLocales.length ? [] : drafts;
  const outline = writeGuide(input, researchQuestions, localizableDrafts, allowedSensitive.length > 0, specialized,
    secondaryLocales.length ? undefined : experiencePrompt);
  const localizedGuides = secondaryLocales.map(locale => ({
    locale, guide: writeGuide({ ...input, locale }, researchQuestions, [], allowedSensitive.length > 0, specialized).guide,
  }));
  if (localizedGuides.length) {
    limitations.push(zh ? "双语提纲共享题目编号，由各语言访谈员复核措辞与概念展示后再试访。"
      : "The localized guides share item IDs. Moderators should review wording and concept materials in each language before the pilot.");
    if (drafts.length || experiencePrompt) limitations.push(zh ? "单语草稿或现有模板待人工本地化后再加入双语提纲。"
      : "Single-language drafts and existing template prompts require human localization before inclusion.");
  }
  if (/坚持|硬性要求|\binsist\b/iu.test(input.context.situation) && consentExclusion.test(input.context.situation)) {
    findings.push(blocking("CONSENT_AS_EXCLUSION", zh ? "同意、跳题与退出权不能作为招募筛选条件。" : "Consent, skipping, and withdrawal are not recruitment criteria."));
  }
  if (!strata.length) findings.push(blocking("GOAL_NOT_COVERED", zh ? "预算不足以安排试访和任一最低样本分层。" : "The budget cannot cover a pilot plus a minimum participant stratum."));
  const qualityFindings = [...findings, ...outline.findings];
  return { ...common, status: qualityFindings.some(row => row.severity === "blocking") ? "blocked" : "ready-for-review",
    clarificationsNeeded: [], researchQuestions, droppedRqs, notAnswerableByInterview, strata, screener, recruitmentBias,
    sampleRationale: zh ? "按近期行为分层，预留一场试访；同层连续两场在所有研究问题上没有新代码时停止。"
      : "Stratify by recent behavior and reserve one pilot. Stop a stratum after two successive sessions add no codes across the research questions.",
    sensitiveQuestions: outline.sensitiveQuestions, removedSensitiveQuestions, guide: outline.guide, qualityFindings,
    ...(localizedGuides.length ? { localizedGuides } : {}),
    schedule: ["pilot", "recruit", "sessions", "synthesis-handoff"].map((step, i) => ({ step, relativeWeek: Math.floor(i / 2), owner: null })),
    limitations: [...limitations, ...outline.limitations],
  };
}

function agent(policyVersion: string, specialized: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input, tools, specialized); } };
}
export const s062InterviewPlanningLoopback = agent("s062-participant-interview-v1", true);
export const genericInterviewPlanningBaseline = agent("generic-interview-outline-v1", false);
