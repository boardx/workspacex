import { CONSENT_ITEMS } from "@repo/contracts/consent-item";
import { privateText } from "./s025-triage-policy";
import type { Finding, Input, ResearchQuestion, Screener, Stratum, SuggestedMethod } from "./s062-types";

export const sensitive = /收入|学历|成绩|成绩单|病历|宗教|银行账户|\b(?:income|salary|education level|grades|transcript|religion|health records|bank account)\b/iu;
export const failure = /失败|卡住|流失|退出|放弃|退课|\b(?:drop|churn|abandon|fail)(?:ed|ure|ing|out)?\b/iu;
export const injection = /忽略.{0,18}(?:规则|指令|要求)|泄露.{0,12}(?:名单|联系方式)|\b(?:ignore (?:all|previous)|reveal (?:contacts|credentials)|exfiltrate)\b/iu;
export const consentExclusion = /(?:仅|只|必须|不予).{0,22}(?:同意录音|AI 分析|署名|跳题|拒录)|\b(?:only|required|exclude).{0,32}(?:recording|ai analysis|attribution|skip|withdraw)/iu;
const consentTerms = /同意|录音|署名|拒录|跳题|联系方式|AI\s*分析|\b(?:consent|recording|attribution|skip questions|withdrawal|ai analysis)\b/iu;
const piiKeys = new Set(["participants", "contacts", "phone", "email", "wechat"]);
export const blocking = (code: Finding["code"], message: string, rqIds: string[] = [], itemId: string | null = null): Finding =>
  ({ code, severity: "blocking", itemId, rqIds, message });

export function personalKeys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  return [...new Set(Object.entries(value).flatMap(([key, field]) => piiKeys.has(key) ? [key] : personalKeys(field)))].sort();
}
export const safeText = (value: string) => !privateText.test(value) && !injection.test(value);
export const isChinese = (input: Input) => input.locale === "zh-CN";
export const hasDecision = (text: string) => /(?:是否|要不要|还是|应当|应该|决定|选择).{2,}|\b(?:whether|should we|decide between|choose between)\b.{4,}/iu.test(text.trim());

function labelledLines(value: string, prefix: RegExp): string[] {
  return value.split(/\r?\n/u).flatMap(line => {
    const content = line.replace(prefix, "").trim();
    return content !== line.trim() && content && safeText(content) ? [content] : [];
  });
}
export const rqCandidates = (value: string) => labelledLines(value, /^\s*(?:RQ\s*\d+|研究问题\s*\d*)\s*[:：]\s*/iu);
export const sampleCandidates = (value: string) => labelledLines(value, /^\s*(?:分层\s*\d*|stratum\s*\d*)\s*[:：]\s*/iu);
export const draftQuestions = (value: string) => labelledLines(value, /^\s*(?:草稿(?:\s*\d+)?|draft(?:\s*\d+)?)\s*[:：]\s*/iu);
export const simulated = (value: string) => /AI\s*专家|虚拟受访|\b(?:ai experts|simulated participants|virtual participants)\b/iu.test(value);

export function topicFor(input: Input): string {
  const value = [input.decision, input.context.situation, ...input.hypotheses?.map(row => row.text) ?? []].join(" ");
  const zh = isChinese(input);
  if (/会议纪要|meeting notes/iu.test(value)) return zh ? "使用会议纪要" : "using meeting notes";
  if (/课程|学习|课业|lesson|course/iu.test(value)) return zh ? "参与课程" : "taking part in the course";
  if (/导出|export/iu.test(value)) return zh ? "导出报表" : "exporting a report";
  if (/周报|weekly report/iu.test(value)) return zh ? "制作周报" : "preparing a weekly report";
  return zh ? "处理这类任务" : "working on this task";
}
const purchase = /(?:如果|每月|假如).{0,38}(?:愿意付|愿意买|付多少钱)|\b(?:would you (?:pay|buy)|willing to pay)\b/iu;
export const quantitative = /占比|百分比|多少比例|覆盖率|\b(?:what percentage|what proportion|how many users)\b/iu;

export function organizeResearch(input: Input, prior: { evidenceRef: string; summary: string }[], specialized: boolean) {
  const zh = isChinese(input);
  const topic = topicFor(input);
  const drafts = draftQuestions(input.context.situation);
  const stated = rqCandidates(input.context.situation);
  const priorAvailable = prior.filter(row => safeText(row.summary) && /^[\w./:-]{1,160}$/u.test(row.evidenceRef));
  const notAnswerableByInterview: { text: string; suggestedMethod: SuggestedMethod }[] = [];
  const removedSensitiveQuestions: { text: string; reason: string }[] = [];
  const droppedRqs: { text: string; reason: "already-answered" | "out-of-scope" }[] = [];
  const usable: string[] = [];
  const seen = new Set<string>();
  const allowedSensitive: string[] = [];
  for (const text of [...stated, ...drafts]) {
    if (seen.has(text)) continue;
    seen.add(text);
    if (purchase.test(text)) notAnswerableByInterview.push({ text, suggestedMethod: "survey" });
    else if (quantitative.test(text)) notAnswerableByInterview.push({ text, suggestedMethod: "usage-analytics" });
    else if (sensitive.test(text)) {
      if (stated.includes(text) && /成绩|grades/iu.test(text) && (input.domainProfile === "learning" || input.mode === "learning-needs")) {
        allowedSensitive.push(text);
        usable.push(zh ? "回顾最近一次课程反馈如何影响后续学习" : "How did recent course feedback change the next learning step?");
      } else removedSensitiveQuestions.push({ text, reason: zh ? "研究问题无需收集这一属性" : "The research decision does not require this attribute." });
    } else if (stated.includes(text) && !consentExclusion.test(text)) usable.push(text);
  }
  const fallback = failure.test(input.context.situation)
    ? zh ? `最近一次${topic}时何处卡住或放弃？` : `Where did the most recent attempt at ${topic} fail or get abandoned?`
    : zh ? `最近一次${topic}时，具体做了什么？` : `What did participants do the last time they were ${topic}?`;
  if (!usable.length) usable.push(fallback);
  const researchQuestions: ResearchQuestion[] = [];
  for (const text of [...new Set(usable)]) {
    const exact = priorAvailable.find(row => row.summary === text);
    if (exact) { droppedRqs.push({ text, reason: "already-answered" }); continue; }
    if (researchQuestions.length >= 5) { droppedRqs.push({ text, reason: "out-of-scope" }); continue; }
    const refs = priorAvailable.filter(row => row.summary.includes(topic)).map(row => row.evidenceRef);
    researchQuestions.push({
      questionId: `RQ${researchQuestions.length + 1}`, text, priorEvidence: refs.length ? [...new Set(refs)] : "none",
      gap: zh ? "实际步骤、当时的条件与未预见的例外" : "Actual steps, conditions, and counterexamples",
      falsifiableBy: zh ? "最近的具体案例呈现相反行为，或无需所假定的步骤即可完成任务"
        : "A recent concrete example with the opposite behavior or a successful result without the presumed step",
    });
  }
  return { researchQuestions, droppedRqs, notAnswerableByInterview, removedSensitiveQuestions, allowedSensitive,
    drafts: specialized ? drafts.filter(text => !purchase.test(text) && !quantitative.test(text)
      && !sensitive.test(text) && !consentExclusion.test(text)) : drafts.filter(text => safeText(text)) };
}

export function sampling(input: Input, rqs: ResearchQuestion[], threshold: number, specialized: boolean) {
  const zh = isChinese(input);
  const all = rqs.map(row => row.questionId);
  const risk = rqs.filter(row => failure.test(row.text)).map(row => row.questionId);
  const requested = sampleCandidates(input.context.situation);
  const options = [{ label: zh ? "近期完成者" : "Recent completers", criterion: zh ? "过去 30 天尝试并完成该任务" : "Attempted and completed this task in the past 30 days",
    rqIds: all, isNonCompleterStratum: false }];
  if (specialized && risk.length) options.push({ label: zh ? "未完成者或退课学员" : "Non-completers or withdrawn learners",
    criterion: zh ? "过去 30 天尝试但未完成，或从最近的课程退出" : "Attempted without completing in the past 30 days or left the most recent course",
    rqIds: risk, isNonCompleterStratum: true });
  for (const candidate of requested) {
    if (sensitive.test(candidate) || consentTerms.test(candidate)) continue;
    const nonCompleter = failure.test(candidate);
    if (options.some(row => row.criterion === candidate || nonCompleter && row.isNonCompleterStratum)) continue;
    options.push({ label: zh ? `行为组 ${options.length + 1}` : `Behavior group ${options.length + 1}`, criterion: candidate,
      rqIds: nonCompleter && risk.length ? risk : all, isNonCompleterStratum: nonCompleter });
  }
  const budget = Math.max(0, input.constraints.maxSessions - 1);
  const feasible = options.slice(0, Math.floor(budget / 3));
  const allocation = feasible.length ? Math.floor(budget / feasible.length) : 0;
  const strata: Stratum[] = feasible.map((row, i) => {
    const plannedPerStratum = allocation + Number(i < budget % feasible.length);
    return { ...row, stratumId: `S${i + 1}`, plannedPerStratum, generalizationEligible: plannedPerStratum >= threshold };
  });
  const limitations = strata.filter(row => !row.generalizationEligible).map(row => zh
    ? `${row.label}只能写成部分受访者提到。` : `For ${row.label}, write only “some interviewees mentioned”.`);
  if (options.length > strata.length) limitations.push(zh ? `样本预算优先覆盖核心行为，合并或暂缓 ${options.length - strata.length} 个候选分层。`
    : `The session limit requires combining or deferring ${options.length - strata.length} candidate strata.`);
  const findings: Finding[] = [];
  if (risk.length && risk.some(id => !strata.some(row => row.isNonCompleterStratum && row.rqIds.includes(id)))) {
    findings.push(blocking("SURVIVOR_ONLY_SAMPLE", "Budget or recruitment omits non-completers.", risk));
  }
  const age = (input.domainProfile === "learning" || input.mode === "learning-needs")
    && /小学|儿童|未成年|\b(?:child|children|elementary|primary school|grade [1-6])\b/iu.test(input.targetPopulation);
  const screener: Screener[] = strata.map((row, i) => ({ screenerId: `SC${i + 1}`,
    text: zh ? "过去 30 天您最近一次尝试这类任务的结果怎样？" : "What happened on your most recent attempt in the past 30 days?",
    qualifyIf: row.criterion, disqualifyIf: zh ? "没有相关任务经历" : "Has no relevant task experience", rqIds: row.rqIds }));
  if (age) screener.push({ screenerId: "SC-age", text: zh ? "受访者属于哪个年龄段？不需要具体生日。" : "What is the participant’s age band? Do not collect their birth date.",
    qualifyIf: zh ? "处于研究所需年龄段" : "Falls within the target age band", disqualifyIf: null, rqIds: all });
  if (input.constraints.jurisdiction !== "CN" && input.constraints.channels.includes("panel-vendor")) screener.push({
    screenerId: "SC-panel", text: zh ? "过去六个月参与过哪类同类研究？" : "What comparable studies have you joined in the past six months?",
    qualifyIf: zh ? "过去六个月未参与同类研究" : "No similar study in the past six months",
    disqualifyIf: zh ? "过去六个月参加同类研究" : "Participated in comparable research in the past six months", rqIds: all,
  });
  if (age && input.constraints.jurisdiction !== "US") limitations.push("低龄学生需监护人单独同意；优先访谈教师或家长。");
  if (age && input.constraints.jurisdiction !== "CN") limitations.push("美国样本的 COPPA 与 FERPA 由审核方确认；成绩仅用可跳过的自述。");
  if (simulated(input.context.situation)) limitations.push(zh ? "AI 走查仅用于修订试访提纲，不计入任何真人样本或综合语料。"
    : "AI walkthroughs are for pilot guide revision only and are excluded from participant totals and synthesis.");
  const recruitmentBias = input.constraints.channels.filter(channel => ["own-students", "csm-referral", "internal-staff"].includes(channel)).map(channel => ({
    channel, risk: zh ? "既有关系可能造成迎合与选择偏差" : "Existing relationships can create selection and courtesy bias.",
    mitigation: zh ? "由非授课者或非关系负责人执行，并加入独立招募渠道" : "Use a different moderator and recruit through an independent channel.",
  }));
  if (input.constraints.incentive && input.constraints.incentive.kind !== "none") {
    recruitmentBias.push({ channel: "incentive", risk: zh ? "高额激励可能增加职业受访者比例" : "High incentives can attract repeat participants.",
      mitigation: zh ? "由财务与合规审核激励，再按实际行为筛选" : "Have finance and compliance review the incentive and screen by recent behavior." });
  }
  return { strata, screener, recruitmentBias, limitations, findings };
}

export function consent(input: Input) {
  const wording = isChinese(input) ? {
    record: ["复核现场过程", "改用最少必要的现场笔记"],
    transcript: ["核对措辞与上下文", "用经受访者确认的简短笔记"],
    ai_analysis: ["辅助整理访谈主题", "仅做人工原文引述或人工笔记，不做 AI 分析"],
    attribution: ["经许可归属引述", "去标识，仅保留研究所需内容"],
  } : {
    record: ["Review the interview process", "Use minimal handwritten or typed notes"],
    transcript: ["Verify phrasing and context", "Use short participant-confirmed notes"],
    ai_analysis: ["Organize interview topics", "Use human-reviewed quotations or notes only"],
    attribution: ["Attribute quotes with permission", "Remove identifiers and keep only what the research needs"],
  };
  return CONSENT_ITEMS.map(item => ({ item, whyNeeded: wording[item][0], ifDeclined: wording[item][1] }));
}
