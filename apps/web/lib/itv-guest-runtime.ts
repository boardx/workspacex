import { interview, interviewMarkdown } from "@repo/contracts";
import {
  InterviewCustomExpert,
  InterviewCustomExpertList,
  type InterviewExpertFields,
} from "@repo/contracts/interview-expert-library";
import type { z } from "zod";
import { ApiError, getStoredSessionToken } from "./api-client";
import * as liveItvApi from "./interview-api";
import * as liveExpertLibApi from "./interview-expert-library-api";
import * as liveMdApi from "./interview-markdown-api";
import type {
  CreateDigitalInterviewDraftInput,
  DigitalExpertCatalog,
  DigitalExpertCatalogRow,
  DigitalInterviewHistoryRow,
  DigitalInterviewWorkflowView,
  QuickDigitalInterview,
} from "./interview-api";
import type {
  InterviewMarkdownDocument,
  InterviewMarkdownEnvelope,
} from "./interview-markdown-api";
import {
  GUEST_INTERVIEWS_STORAGE_KEY,
  GUEST_LOCAL_OFFLINE_TOKEN,
  isGuestFallbackError,
  isGuestWorkspaceSession,
} from "./guest-workspace-store";
import {
  findMockDigitalExpert,
  MOCK_DIGITAL_EXPERTS,
} from "./mock/digital-expert-personas";
import { INTERVIEW_PERSONAS, personaAnchorId } from "./interview-personas/persona-library";

export * from "./interview-api";
export * from "./interview-markdown-api";
export * from "./interview-expert-library-api";

export const GUEST_ITV_WORKFLOWS_STORAGE_KEY =
  "wsx.guestWorkspace.itvWorkflows.v1";
export const GUEST_ITV_MARKDOWN_STORAGE_KEY =
  "wsx.guestWorkspace.itvMarkdown.v1";
export const GUEST_ITV_QUICK_STORAGE_KEY =
  "wsx.guestWorkspace.itvQuick.v1";
export const GUEST_ITV_CUSTOM_EXPERTS_STORAGE_KEY =
  "wsx.guestWorkspace.itvCustomExperts.v1";

type MarkdownStep = InterviewMarkdownDocument["step"];
type MarkdownVersions = z.infer<typeof interviewMarkdown.GenerateInterviewMarkdown>;

export function isLocalOrGuestInterviewId(interviewId: string): boolean {
  return (
    interviewId.startsWith("guest-itv-") ||
    interviewId.startsWith("ditv-") ||
    interviewId.startsWith("guest-qitv-") ||
    interviewId.startsWith("qitv-")
  );
}

function isGuestOnlyInterviewId(interviewId: string): boolean {
  return (
    interviewId.startsWith("guest-itv-") ||
    interviewId.startsWith("guest-qitv-")
  );
}

function shouldFallbackToGuestInterview(
  error: unknown,
  interviewId?: string,
): boolean {
  if (interviewId && isLocalOrGuestInterviewId(interviewId)) {
    if (error instanceof ApiError && error.status === 404) return true;
    if (isGuestFallbackError(error)) return true;
  }
  if (!isGuestWorkspaceSession(getStoredSessionToken())) return false;
  if (isGuestFallbackError(error)) return true;
  if (error instanceof ApiError && error.status === 404) return true;
  return false;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Deterministic 64-char lowercase hex digest for synchronous local document hashing. */
function hashHex64(input: string): string {
  const seeds = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    for (let j = 0; j < seeds.length; j++) {
      seeds[j] = Math.imul((seeds[j]! ^ code) + j * 131, 0x01000193) >>> 0;
    }
  }
  return seeds.map((v) => v.toString(16).padStart(8, "0")).join("");
}

function readJsonMap<T>(key: string): Record<string, T> {
  const store = getStorage();
  if (!store) return {};
  try {
    const raw = store.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(key: string, map: Record<string, T>): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors.
  }
}

function readHistoryRows(): DigitalInterviewHistoryRow[] {
  const store = getStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(GUEST_INTERVIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as DigitalInterviewHistoryRow[]) : [];
  } catch {
    return [];
  }
}

function writeHistoryRows(rows: readonly DigitalInterviewHistoryRow[]): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(GUEST_INTERVIEWS_STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // Ignore storage quota errors.
  }
}

function upsertHistoryRow(row: DigitalInterviewHistoryRow): void {
  const existing = readHistoryRows();
  const found = existing.some((item) => item.interviewId === row.interviewId);
  const next = found
    ? existing.map((item) => (item.interviewId === row.interviewId ? row : item))
    : [row, ...existing];
  writeHistoryRows(next);
}

function sanitizeCanonicalExpertId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/gu, "-");
}

function canonicalGuestExperts(domain?: string): DigitalExpertCatalogRow[] {
  const filtered = domain
    ? MOCK_DIGITAL_EXPERTS.filter((e) => e.domains.includes(domain))
    : MOCK_DIGITAL_EXPERTS;
  return filtered.map((expert) => {
    const cleanId = sanitizeCanonicalExpertId(expert.expertId);
    return cleanId === expert.expertId
      ? expert
      : {
          ...expert,
          expertId: cleanId,
          agentDefinitionId: sanitizeCanonicalExpertId(
            expert.agentDefinitionId,
          ),
        };
  });
}

function buildWorkflowView(input: {
  interviewId: string;
  name: string;
  tags: readonly string[];
  topic: string | null;
  scope?: DigitalInterviewWorkflowView["scope"];
  sourceQuickInterviewId?: string | null;
}): DigitalInterviewWorkflowView {
  return {
    interviewId: input.interviewId,
    name: input.name,
    tags: [...input.tags],
    topic: input.topic,
    status: "draft",
    sourceQuickInterviewId: input.sourceQuickInterviewId ?? null,
    selectedExpertIds: [],
    reportId: null,
    version: 1,
    scope: input.scope ?? {
      kind: "none",
      projectId: null,
      researchProjectId: null,
    },
    currentStep: "topic",
    revisionId: `rev-${input.interviewId}-1`,
    topicVersionId: null,
    expertSnapshotVersionId: null,
    questionVersionId: null,
    expertCandidates: canonicalGuestExperts(),
    questions: [],
    questionCandidates: [],
    expertRuns: [],
    report: null,
    reportGeneration: null,
    studyEvidenceMode: "simulated",
    reportEvidenceEligibility: {
      eligibility: "blocked_missing_participant_evidence",
      message: "当前访谈基于数字专家推演证据，补充真人受访者证据后可提交正式审批。",
      action: "补充真人受访者样本",
    },
    skillThreadId: `sth-${input.interviewId}`,
    skillMessages: [],
    skillProposals: [],
    researchBrief: null,
    moderatorPolicy: null,
    quality: {
      previewStatus: "unavailable",
      briefIssues: [],
      expertCoverage: [],
      questionFindings: [],
      readiness: null,
      readinessDecision: null,
      evidenceCoverage: [],
    },
    reportReview: null,
    artifacts: [],
  };
}

function makeMarkdownDocument(
  interviewId: string,
  step: MarkdownStep,
  version: number,
  markdown: string,
  references: InterviewMarkdownDocument["references"] = [],
): InterviewMarkdownDocument {
  return interviewMarkdown.InterviewMarkdownDocument.parse({
    documentId: `doc-${interviewId}-${step}-v${version}`,
    step,
    version,
    markdown,
    contentHash: hashHex64(`${step}:${version}:${markdown}`),
    evidenceMode: "simulated",
    references,
  });
}

function deriveTopicFromIntake(markdown: string, fallbackName = "专项用户访谈"): string {
  const cleaned = markdown
    .replace(/^#+\s*/gmu, "")
    .split(/[\r\n。！？!?；;]/u)
    .map((line) => line.trim())
    .find((line) => line.length >= 2);
  return (cleaned || fallbackName).slice(0, 80);
}

function buildAnalysisMarkdown(intakeMarkdown: string, fallbackName?: string): string {
  const topic = deriveTopicFromIntake(intakeMarkdown, fallbackName);
  return [
    `# ${topic} — 访谈研究分析`,
    "",
    "## 研究目标",
    `围绕「${topic}」识别核心决策场景、真实行为约束与高优先级改进切入点，明确用户在现有流程中的关键阻力与采纳条件。`,
    "",
    "## 访谈对象与专家类型",
    "优先覆盖一线业务实践专家、系统架构/产品负责人及风险合规评估角色，以对冲单一视角的乐观偏差。",
    "",
    "## 研究范围",
    `聚焦「${topic}」的端到端工作流体验、关键功能取舍、验收标准与常见失败回退路径，不泛化至无关外围需求。`,
    "",
    "## 成功标准",
    "每位专家均给出具体场景案例、可核验的量化/定性判断口径，以及至少一项反例或边界条件。",
    "",
    "## 研究建议",
    `- 围绕「${topic}」优先采用行为回溯式提问，要求受访专家结合最近一次真实经历拆解具体阻碍。`,
    "- 在核心追问中同步引入方案对比与投入产出权衡，区分必须立即解决的刚需与可延后的锦上添花项。",
    "- 针对每项正向主张主动追问失效场景与反面证据，避免将模拟专家推演直接等同于全量真人统计结论。",
    "",
    "## 待验证假设",
    `假设 1：用户在「${topic}」中最关注端到端闭环确定性与结果可追溯性；假设 2：降低首次上手配置摩擦能显著提升留存。`,
    "",
    "## 适用边界",
    "本阶段基于数字专家与画像库开展结构化探索推演，所得结论用于收敛假设与排定优先级，关键商业承诺仍需真人样本交叉验证。",
    "",
  ].join("\n");
}

function buildDefaultExpertsMarkdown(): string {
  const candidates = canonicalGuestExperts();
  const first = candidates[0];
  const second = candidates[1];
  const selected = [first, second].filter(
    (item): item is DigitalExpertCatalogRow => Boolean(item),
  );
  if (!selected.length) {
    return `## [研究与知识分析师](#expert-agent-d002)\n\n专业角色：深度研究与用研专家\n\n领域：用户研究、产品策略\n\n专注复杂B端与AI原生工作流的定性访谈与证据三角核验。\n\n材料边界：仅基于数字专家知识范围提供探索性推演。\n`;
  }
  return selected
    .map((expert) => {
      const safeName = expert.displayName.replace(/[\\[\]()*_`#<>]/gu, "\\$&").replace(/[\r\n]+/gu, " ");
      return `## [${safeName}](#expert-${expert.expertId})\n\n专业角色：${expert.role}\n\n领域：${expert.domains.join("、")}\n\n${expert.bio}\n\n材料边界：${expert.materialBoundary}\n`;
    })
    .join("\n\n");
}

function buildOutlineMarkdown(
  topic: string,
  expertsDoc: InterviewMarkdownDocument | undefined,
): string {
  const experts = expertsDoc
    ? interviewMarkdown.projectInterviewMarkdownExperts(expertsDoc)
    : [];
  const targetExperts =
    experts.length > 0
      ? experts
      : [{ expertId: "agent-d002", displayName: "研究与知识分析师" }];

  return (
    targetExperts
      .map(
        (expert) =>
          `## [${expert.displayName}](#expert-${expert.expertId})\n\n` +
          [
            `1. 结合您的专业视角，当前团队在推进「${topic}」时最先遇到的真实业务痛点与触发场景是什么？`,
            `2. 在评估「${topic}」的不同解决方案时，您最看重哪三项可验证指标，哪些表面功能反而容易造成干扰？`,
            `3. 您见过哪些推进「${topic}」失败或效果不及预期的反例，背后的关键边界条件与风险防线是什么？`,
          ].join("\n"),
      )
      .join("\n\n") + "\n"
  );
}

function extractQuestionsForExpert(
  outlineDoc: InterviewMarkdownDocument | undefined,
  expertId: string,
  topic: string,
): string[] {
  if (outlineDoc) {
    const blocks = interviewMarkdown.parseInterviewMarkdown(outlineDoc).blocks;
    const block = blocks.find((b) =>
      b.links.some((l) => l.url === `#expert-${expertId}`),
    );
    if (block) {
      const slice = outlineDoc.markdown.slice(block.contentStart, block.end);
      const parsed = Array.from(
        slice.matchAll(/^[ \t]*(?:\d+[.)]|[-*+])[ \t]+([^\r\n]+)/gmu),
        (m) => (m[1] ?? "").trim(),
      ).filter(Boolean);
      if (parsed.length > 0) return parsed;
    }
  }
  return [
    `围绕「${topic}」，当前最核心的现实痛点与触发场景是什么？`,
    `在评估「${topic}」落地效果时，您最关注哪些可核验指标？`,
    `推进「${topic}」过程中最值得警惕的反例或边界条件是什么？`,
  ];
}

function buildRunsMarkdown(
  topic: string,
  expertsDoc: InterviewMarkdownDocument | undefined,
  outlineDoc: InterviewMarkdownDocument | undefined,
): {
  markdown: string;
  experts: { expertId: string; displayName: string }[];
} {
  const experts = expertsDoc
    ? interviewMarkdown.projectInterviewMarkdownExperts(expertsDoc)
    : [];
  const targetExperts =
    experts.length > 0
      ? experts
      : [{ expertId: "agent-d002", displayName: "研究与知识分析师" }];

  const sections = targetExperts.map((expert, idx) => {
    const questions = extractQuestionsForExpert(
      outlineDoc,
      expert.expertId,
      topic,
    );
    const qnaBlocks = questions.map((q, qIdx) => {
      const cleanQ = q.endsWith("？") || q.endsWith("?") ? q : `${q}？`;
      if (qIdx === 0) {
        return `### ${qIdx + 1}. ${cleanQ}\n\n从${expert.displayName}的一线实践来看，「${topic}」最典型的触发痛点集中在流程断点与状态不透明：用户往往在输入目标后缺乏即时可感知的阶段反馈，一旦中间步骤出现空态或权限报错便会直接流失。优先打通「输入课题 → 确认方案 → 产出结构化可引用交付物」的连续闭环，是决定首周留存的关键。`;
      }
      if (qIdx === 1) {
        return `### ${qIdx + 1}. ${cleanQ}\n\n评估「${topic}」不能只看页面加载或功能列表数量，核心应锁定三项硬指标：（1）端到端任务一次走通率；（2）产出内容中可溯源证据与结构化结论的占比；（3）高频编辑与自动保存过程中的零丢字与零焦点跳变体验。第 ${idx + 1} 类业务场景的实测表明，基础交互稳定性直接决定了专业用户是否愿意将其纳入日常主力工作流。`;
      }
      return `### ${qIdx + 1}. ${cleanQ}\n\n最常见的反例是“重展示外壳、轻闭环状态机”：例如在离线或访客体验场景下未能妥善处理未登录态与本地持久化衔接，导致点击核心动作后卡在 0 结果或报错弹窗。因此必须明确适用边界——离线/本地模式应提供确定性的结构化合成兜底，同时显式标注模拟或本地证据属性。`;
    });

    return [
      `## [${expert.displayName}](#expert-${expert.expertId})`,
      "",
      "### 核心发现",
      `- 推进「${topic}」必须优先保障核心三步闭环的端到端走通率，消除中途死胡同与空结果卡顿。`,
      `- ${expert.displayName}指出，结果可核验性（带明确证据锚点与结构化章节）显著高于单纯长文本堆砌。`,
      "",
      "### 关键观点",
      `- 专业用户在「${topic}」场景下对输入焦点稳定性与状态反馈确定性具有极高敏感度。`,
      "",
      "### 争议点与风险",
      `- 若忽视离线/访客模式与云端模式的边界差异，极易在首次试用阶段产生 401/404 阻断风险。`,
      "",
      "### 后续追问方向",
      `- 针对不同成熟度团队，如何设定「${topic}」默认模板复杂度与高级配置折叠之间的平衡点？`,
      "",
      ...qnaBlocks,
    ].join("\n");
  });

  return {
    markdown: `${sections.join("\n\n")}\n`,
    experts: targetExperts,
  };
}

function buildReportMarkdown(
  topic: string,
  experts: readonly { expertId: string; displayName: string }[],
  intakeAnchor: string,
  runsAnchor: string,
): string {
  const expertNames = experts.map((e) => e.displayName).join("、");
  return [
    `# ${topic} — 结构化专家访谈报告`,
    "",
    "## 执行摘要与跨回答综合",
    `围绕「${topic}」的访谈目标（[研究需求](#${intakeAnchor})），本报告对 ${experts.length} 位受访专家（${expertNames}）的完整问答记录（[访谈记录](#${runsAnchor})）进行了跨受访者综合归纳。多位专家共同指向同一核心结论：用户对「${topic}」的采信度取决于端到端交互闭环的确定性、编辑过程的零干扰稳定性以及交付报告的可溯源证据深度。`,
    "",
    "## 核心发现",
    `- 全链路闭环优先于外围功能堆叠：跨专家比较显示，无论是初次体验还是深度使用，用户最需要「创建/输入 → 确认大纲 → 获得结构化洞察报告」一气呵成（[访谈记录](#${runsAnchor})）。`,
    `- 交互确定性与可核验引用是留存分水岭：多位受访专家一致强调，报告必须具备清晰章节、明确来源与边界声明，且表单连续输入在后台保存时绝不能打断焦点或丢失字符（[访谈记录](#${runsAnchor})）。`,
    "",
    "## 决策影响与优先级判断",
    `决策影响：应优先将研发与验收资源投入「${topic}」核心交互路径的端到端闭环与本地/访客兜底韧性，暂缓低频装饰性配置项，因为核心链路任何一步中断都会直接导致整场研究资产无法交付。`,
    `- P0：打通「${topic}」从需求创建、专家问答到结构化报告产出的零报错闭环，成功信号：端到端一次完成率达到 95% 以上。`,
    "- P1：固化报告的跨视角共识、分歧矩阵与可下载 Markdown 交付格式，提升团队下游复用效率。",
    "",
    "## 边界与反例",
    `边界与反例：本报告基于 ${experts.length} 位数字专家视角开展模拟探索推演（样本边界为数字专家模拟证据，尚待验证大规模真实付费客户的长期留存斜率）。反例表明，若在缺乏真实外部数据源或真人访谈核实的场景下将模拟推演直接当作定版商业承诺，可能低估组织合规审批周期。`,
    "",
    "## 下一步验证建议",
    `- 招募 8 位目标业务角色用户开展独立可用性测试与任务对比观察，测量「${topic}」端到端首次走通率与完成时长指标。`,
    "- 在实验组与对照组中监控连续输入、提纲确认与报告导出三项关键任务的错误率及采纳信号，收集反面证据以校准下一迭代假设。",
    "",
  ].join("\n");
}

function syncHistoryFromEnvelope(
  interviewId: string,
  envelope: InterviewMarkdownEnvelope,
): void {
  const workflows = readJsonMap<DigitalInterviewWorkflowView>(
    GUEST_ITV_WORKFLOWS_STORAGE_KEY,
  );
  const wf = workflows[interviewId];
  const progress = interviewMarkdown.projectInterviewMarkdownProgress(envelope);
  const intakeDoc = envelope.documents.find((d) => d.step === "intake");
  const expertsDoc = envelope.documents.find((d) => d.step === "experts");
  const selectedExperts = expertsDoc
    ? interviewMarkdown.projectInterviewMarkdownExperts(expertsDoc)
    : [];
  const completedCount =
    envelope.execution?.tasks.filter((t) => t.status === "completed").length ??
    0;
  const now = new Date().toISOString();
  const topic = intakeDoc?.markdown.trim()
    ? deriveTopicFromIntake(intakeDoc.markdown, wf?.name)
    : wf?.topic ?? null;

  const primaryActionByStep = {
    intake: "confirm_topic",
    analysis: "confirm_topic",
    experts: "confirm_experts",
    outline: "confirm_questions",
    runs:
      progress.status === "report_pending"
        ? "generate_report"
        : "continue_runs",
    report: "view_report",
  } as const;

  if (wf) {
    workflows[interviewId] = {
      ...wf,
      topic,
      version: envelope.version,
      status: progress.status === "completed" ? "completed" : wf.status,
      selectedExpertIds: selectedExperts.map((e) => e.expertId),
    };
    writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
  }

  const existingRows = readHistoryRows();
  const existingRow = existingRows.find((r) => r.interviewId === interviewId);
  const row: DigitalInterviewHistoryRow = {
    interviewId,
    kind: "batch",
    name: wf?.name ?? existingRow?.name ?? "本地专家访谈",
    tags: wf?.tags ?? existingRow?.tags ?? [],
    canManage: true,
    topic,
    status: progress.status,
    expertCount: selectedExperts.length,
    completedExpertCount: completedCount,
    primaryAction: primaryActionByStep[progress.step],
    sourceStep: progress.step,
    updatedAt: now,
  };
  upsertHistoryRow(row);
}

function loadOrCreateLocalEnvelope(
  interviewId: string,
  initializeIfEmpty = false,
): InterviewMarkdownEnvelope {
  const store = readJsonMap<InterviewMarkdownEnvelope>(
    GUEST_ITV_MARKDOWN_STORAGE_KEY,
  );
  const existing = store[interviewId];
  if (existing) {
    if (initializeIfEmpty && existing.documents.length === 0) {
      const intakeDoc = makeMarkdownDocument(interviewId, "intake", 1, "");
      const initialized = interviewMarkdown.InterviewMarkdownEnvelope.parse({
        ...existing,
        version: existing.version + 1,
        documents: [intakeDoc],
        states: [
          {
            documentId: intakeDoc.documentId,
            status: "draft",
            failure: null,
          },
        ],
      });
      store[interviewId] = initialized;
      writeJsonMap(GUEST_ITV_MARKDOWN_STORAGE_KEY, store);
      return initialized;
    }
    return interviewMarkdown.InterviewMarkdownEnvelope.parse(existing);
  }

  const workflows = readJsonMap<DigitalInterviewWorkflowView>(
    GUEST_ITV_WORKFLOWS_STORAGE_KEY,
  );
  const historyRow = readHistoryRows().find(
    (item) => item.interviewId === interviewId,
  );
  if (
    !workflows[interviewId] &&
    !historyRow &&
    !isLocalOrGuestInterviewId(interviewId)
  ) {
    throw new ApiError(404, "NO_INTERVIEW_ACCESS", null);
  }

  const initialTopic = workflows[interviewId]?.topic || historyRow?.topic || "";
  const docs =
    initializeIfEmpty || initialTopic
      ? [makeMarkdownDocument(interviewId, "intake", 1, initialTopic)]
      : [];
  const states = docs.map((doc) => ({
    documentId: doc.documentId,
    status: "draft" as const,
    failure: null,
  }));

  const created = interviewMarkdown.InterviewMarkdownEnvelope.parse({
    interviewId,
    revisionId:
      workflows[interviewId]?.revisionId ?? `rev-${interviewId}-1`,
    version: 1,
    documents: docs,
    states,
    execution: null,
    review: null,
  });
  store[interviewId] = created;
  writeJsonMap(GUEST_ITV_MARKDOWN_STORAGE_KEY, store);
  return created;
}

function saveLocalEnvelope(
  interviewId: string,
  envelope: InterviewMarkdownEnvelope,
): InterviewMarkdownEnvelope {
  const parsed = interviewMarkdown.InterviewMarkdownEnvelope.parse(envelope);
  const store = readJsonMap<InterviewMarkdownEnvelope>(
    GUEST_ITV_MARKDOWN_STORAGE_KEY,
  );
  store[interviewId] = parsed;
  writeJsonMap(GUEST_ITV_MARKDOWN_STORAGE_KEY, store);
  syncHistoryFromEnvelope(interviewId, parsed);
  return parsed;
}

function upsertStepDoc(
  current: InterviewMarkdownEnvelope,
  step: MarkdownStep,
  markdown: string,
  status: "draft" | "confirmed" | "completed",
  references: InterviewMarkdownDocument["references"] = [],
): InterviewMarkdownEnvelope {
  const prevDoc = current.documents.find((d) => d.step === step);
  const nextDocVersion = (prevDoc?.version ?? 0) + 1;
  const nextDoc = makeMarkdownDocument(
    current.interviewId,
    step,
    nextDocVersion,
    markdown,
    references,
  );
  const otherDocs = current.documents.filter((d) => d.step !== step);
  const otherStates = current.states.filter(
    (s) => s.documentId !== prevDoc?.documentId,
  );
  return saveLocalEnvelope(current.interviewId, {
    ...current,
    version: current.version + 1,
    documents: [...otherDocs, nextDoc],
    states: [
      ...otherStates,
      { documentId: nextDoc.documentId, status, failure: null },
    ],
  });
}

function resolveExpertById(expertId: string): DigitalExpertCatalogRow {
  const mock =
    findMockDigitalExpert(expertId) ??
    canonicalGuestExperts().find((e) => e.expertId === expertId);
  if (mock) {
    const cleanId = sanitizeCanonicalExpertId(mock.expertId);
    return cleanId === mock.expertId ? mock : { ...mock, expertId: cleanId };
  }
  const persona = INTERVIEW_PERSONAS.find(
    (p) => personaAnchorId(p) === expertId || p.id === expertId,
  );
  if (persona) {
    return {
      expertId: personaAnchorId(persona),
      agentDefinitionId: personaAnchorId(persona),
      agentVersion: "v1",
      initials: persona.name.slice(0, 2).toUpperCase(),
      displayName: persona.name,
      category: persona.category,
      role: persona.specialty,
      domains: [persona.category],
      bio: persona.bio,
      location: "本地工作空间",
      typicalAdvice: persona.typical_advice,
      age: 35,
      occupation: persona.specialty,
      goals: [...persona.goals],
      interests: [...persona.interests],
      painPoints: [...persona.pain_points],
      motivations: [...persona.goals],
      influences: ["WorkspaceX Persona Library"],
      personalityTraits: {
        introvertExtrovert: 6,
        analyticalCreative: 8,
        busyTimeRich: 5,
      },
      serviceValue: persona.specialty,
      materialContextPackId: null,
      materialVersion: null,
      materialBoundary: "模拟专家画像推演，仅用于探索性研究验证。",
      exploratory: true,
    };
  }
  return (
    MOCK_DIGITAL_EXPERTS[0] ?? {
      expertId,
      agentDefinitionId: expertId,
      agentVersion: "v1",
      initials: "EX",
      displayName: "数字研究专家",
      category: "用户研究",
      role: "资深用户研究顾问",
      domains: ["用户研究", "产品策略"],
      bio: "专注定性访谈提纲设计与多源证据交叉核验。",
      location: "本地工作空间",
      typicalAdvice: "先核验具体行为场景与反例，再收敛产品决策。",
      age: 36,
      occupation: "资深用户研究顾问",
      goals: ["输出可验证的用户洞察"],
      interests: ["定性访谈", "证据核验"],
      painPoints: ["缺乏具体场景支撑的主观结论"],
      motivations: ["驱动高质量产品决策"],
      influences: ["WorkspaceX Official Pack"],
      personalityTraits: {
        introvertExtrovert: 6,
        analyticalCreative: 8,
        busyTimeRich: 4,
      },
      serviceValue: "提供结构化访谈推演与反例核查",
      materialContextPackId: null,
      materialVersion: null,
      materialBoundary: "仅限本地工作空间与模拟推演证据。",
      exploratory: true,
    }
  );
}

function normalizeQuickInterviewPayload(
  raw: unknown,
  fallbackExpertId?: string,
): QuickDigitalInterview {
  const parsed = interview.QuickDigitalInterview.safeParse(raw);
  if (parsed.success) return parsed.data;
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const interviewId =
    typeof obj.interviewId === "string" && obj.interviewId
      ? obj.interviewId
      : makeId("guest-qitv");
  const expertParsed = interview.DigitalExpertCatalogRow.safeParse(obj.expert);
  const expert = expertParsed.success
    ? expertParsed.data
    : resolveExpertById(fallbackExpertId ?? "agent-d002");
  const rawMessages = Array.isArray(obj.messages) ? obj.messages : [];
  const now = new Date().toISOString();
  const messages = rawMessages
    .map((item, idx) => {
      const m =
        item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : {};
      const text = typeof m.text === "string" ? m.text.trim() : "";
      if (!text) return null;
      return {
        messageId:
          typeof m.messageId === "string"
            ? m.messageId
            : typeof m.id === "string"
              ? m.id
              : `qmsg-${idx + 1}`,
        role: m.role === "user" ? ("user" as const) : ("assistant" as const),
        text,
        exploratory: true as const,
        sourcePointers: Array.isArray(m.sourcePointers)
          ? m.sourcePointers.filter((s): s is string => typeof s === "string")
          : [],
        createdAt: typeof m.createdAt === "string" ? m.createdAt : now,
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);
  const version =
    typeof obj.version === "number" && obj.version >= 1
      ? Math.floor(obj.version)
      : Math.max(1, messages.length);
  const normalized = interview.QuickDigitalInterview.parse({
    interviewId,
    expert,
    messages,
    version,
  });
  const quickMap = readJsonMap<QuickDigitalInterview>(GUEST_ITV_QUICK_STORAGE_KEY);
  quickMap[normalized.interviewId] = normalized;
  writeJsonMap(GUEST_ITV_QUICK_STORAGE_KEY, quickMap);
  return normalized;
}

// ---------------------------------------------------------------------------
// Guest-aware Digital Interview Metadata & Quick Interview APIs
// ---------------------------------------------------------------------------

export async function createDigitalInterviewDraft(
  input: CreateDigitalInterviewDraftInput,
): Promise<DigitalInterviewWorkflowView> {
  // The shell marks /itv as guest-capable even with a signed-in identity.
  // Never copy a failed signed-in request into shared guest storage.
  const token = getStoredSessionToken();
  try {
    const created = await liveItvApi.createDigitalInterviewDraft(input);
    // Mirror locally when Desktop SQLite (`ditv-*`) creates the interview so Markdown steps work seamlessly.
    if (isLocalOrGuestInterviewId(created.interviewId)) {
      const workflows = readJsonMap<DigitalInterviewWorkflowView>(
        GUEST_ITV_WORKFLOWS_STORAGE_KEY,
      );
      workflows[created.interviewId] = created;
      writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
      loadOrCreateLocalEnvelope(created.interviewId, false);
    }
    return created;
  } catch (error) {
    if (token && token !== GUEST_LOCAL_OFFLINE_TOKEN) throw error;
    if (token !== getStoredSessionToken() || !shouldFallbackToGuestInterview(error)) throw error;
    const interviewId = makeId("guest-itv");
    const now = new Date().toISOString();
    const workflow = buildWorkflowView({
      interviewId,
      name: input.name.trim() || "未命名访谈",
      tags: input.tags,
      topic: null,
      scope: input.scope,
    });
    const workflows = readJsonMap<DigitalInterviewWorkflowView>(
      GUEST_ITV_WORKFLOWS_STORAGE_KEY,
    );
    workflows[interviewId] = workflow;
    writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
    upsertHistoryRow({
      interviewId,
      kind: "batch",
      name: workflow.name,
      tags: workflow.tags,
      canManage: true,
      topic: null,
      status: "draft",
      expertCount: 0,
      completedExpertCount: 0,
      primaryAction: "confirm_topic",
      sourceStep: "intake",
      updatedAt: now,
    });
    loadOrCreateLocalEnvelope(interviewId, false);
    return workflow;
  }
}

export async function loadDigitalInterview(interviewId: string) {
  if (isGuestOnlyInterviewId(interviewId)) {
    const workflows = readJsonMap<DigitalInterviewWorkflowView>(
      GUEST_ITV_WORKFLOWS_STORAGE_KEY,
    );
    if (workflows[interviewId]) return workflows[interviewId]!;
    const row = readHistoryRows().find((r) => r.interviewId === interviewId);
    if (row) {
      const synthesized = buildWorkflowView({
        interviewId,
        name: row.name,
        tags: row.tags,
        topic: row.topic || null,
      });
      workflows[interviewId] = synthesized;
      writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
      return synthesized;
    }
    throw new ApiError(404, "NO_INTERVIEW_ACCESS", null);
  }
  try {
    const loaded = await liveItvApi.loadDigitalInterview(interviewId);
    if (
      !loaded.interviewId.startsWith("mock-batch-") &&
      isLocalOrGuestInterviewId(loaded.interviewId)
    ) {
      const workflows = readJsonMap<DigitalInterviewWorkflowView>(
        GUEST_ITV_WORKFLOWS_STORAGE_KEY,
      );
      workflows[loaded.interviewId] = loaded as DigitalInterviewWorkflowView;
      writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
    }
    return loaded;
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    const workflows = readJsonMap<DigitalInterviewWorkflowView>(
      GUEST_ITV_WORKFLOWS_STORAGE_KEY,
    );
    if (workflows[interviewId]) return workflows[interviewId]!;
    const row = readHistoryRows().find((r) => r.interviewId === interviewId);
    if (row) {
      return buildWorkflowView({
        interviewId,
        name: row.name,
        tags: row.tags,
        topic: row.topic || null,
      });
    }
    throw error;
  }
}

export async function loadDigitalExperts(
  domain?: string,
): Promise<DigitalExpertCatalog> {
  try {
    return await liveItvApi.loadDigitalExperts(domain);
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error)) throw error;
    return { items: canonicalGuestExperts(domain) };
  }
}

export async function updateDigitalInterviewMetadata(
  interviewId: string,
  metadata: { name: string; tags: string[] },
) {
  if (isGuestOnlyInterviewId(interviewId)) {
    const workflows = readJsonMap<DigitalInterviewWorkflowView>(
      GUEST_ITV_WORKFLOWS_STORAGE_KEY,
    );
    const existing = workflows[interviewId];
    if (existing) {
      workflows[interviewId] = {
        ...existing,
        name: metadata.name.trim(),
        tags: [...metadata.tags],
        version: existing.version + 1,
      };
      writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
    }
    const rows = readHistoryRows().map((r) =>
      r.interviewId === interviewId
        ? {
            ...r,
            name: metadata.name.trim(),
            tags: [...metadata.tags],
            updatedAt: new Date().toISOString(),
          }
        : r,
    );
    writeHistoryRows(rows);
    return workflows[interviewId]!;
  }
  return liveItvApi.updateDigitalInterviewMetadata(interviewId, metadata);
}

export async function deleteDigitalInterview(interviewId: string) {
  if (isGuestOnlyInterviewId(interviewId)) {
    writeHistoryRows(
      readHistoryRows().filter((r) => r.interviewId !== interviewId),
    );
    const workflows = readJsonMap<DigitalInterviewWorkflowView>(
      GUEST_ITV_WORKFLOWS_STORAGE_KEY,
    );
    delete workflows[interviewId];
    writeJsonMap(GUEST_ITV_WORKFLOWS_STORAGE_KEY, workflows);
    const md = readJsonMap<InterviewMarkdownEnvelope>(
      GUEST_ITV_MARKDOWN_STORAGE_KEY,
    );
    delete md[interviewId];
    writeJsonMap(GUEST_ITV_MARKDOWN_STORAGE_KEY, md);
    return { interviewId, archived: true as const };
  }
  return liveItvApi.deleteDigitalInterview(interviewId);
}

export async function startQuickDigitalInterview(
  expertId: string,
  requestId: string,
): Promise<QuickDigitalInterview> {
  try {
    const raw = await liveItvApi.startQuickDigitalInterview(expertId, requestId);
    return normalizeQuickInterviewPayload(raw, expertId);
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error)) throw error;
    const expert = resolveExpertById(expertId);
    const quick: QuickDigitalInterview = {
      interviewId: makeId("guest-qitv"),
      expert,
      messages: [],
      version: 1,
    };
    const quickMap = readJsonMap<QuickDigitalInterview>(
      GUEST_ITV_QUICK_STORAGE_KEY,
    );
    quickMap[quick.interviewId] = quick;
    writeJsonMap(GUEST_ITV_QUICK_STORAGE_KEY, quickMap);
    return quick;
  }
}

export async function loadQuickDigitalInterview(
  interviewId: string,
): Promise<QuickDigitalInterview> {
  const quickMap = readJsonMap<QuickDigitalInterview>(
    GUEST_ITV_QUICK_STORAGE_KEY,
  );
  if (isGuestOnlyInterviewId(interviewId) && quickMap[interviewId]) {
    return quickMap[interviewId]!;
  }
  try {
    const raw = await liveItvApi.loadQuickDigitalInterview(interviewId);
    if (interviewId.startsWith("qitv-") && quickMap[interviewId]) {
      const normalized = normalizeQuickInterviewPayload(raw);
      return quickMap[interviewId]!.version >= normalized.version
        ? quickMap[interviewId]!
        : normalized;
    }
    return normalizeQuickInterviewPayload(raw);
  } catch (error) {
    if (quickMap[interviewId]) return quickMap[interviewId]!;
    throw error;
  }
}

export async function sendQuickDigitalInterviewMessage(
  interviewId: string,
  text: string,
  expectedVersion: number,
): Promise<QuickDigitalInterview> {
  if (!isLocalOrGuestInterviewId(interviewId)) {
    try {
      return await liveItvApi.sendQuickDigitalInterviewMessage(
        interviewId,
        text,
        expectedVersion,
      );
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  const current = await loadQuickDigitalInterview(interviewId);
  const now = new Date().toISOString();
  const prompt = text.trim();
  const reply = `从${current.expert.displayName}（${current.expert.role}）的专业视角来看，针对「${prompt}」：建议优先锚定用户在真实工作流中的高频阻塞点，明确可验证的完成指标，并同步收集至少一类反例场景以检验假设边界。若需形成多专家交叉核验的完整访谈报告，可点击右上角「转为正式访谈」。`;
  const updated: QuickDigitalInterview = {
    ...current,
    version: Math.max(current.version, expectedVersion) + 1,
    messages: [
      ...current.messages,
      {
        messageId: makeId("qmsg-u"),
        role: "user",
        text: prompt,
        exploratory: true,
        sourcePointers: [],
        createdAt: now,
      },
      {
        messageId: makeId("qmsg-a"),
        role: "assistant",
        text: reply,
        exploratory: true,
        sourcePointers: [],
        createdAt: now,
      },
    ],
  };
  const quickMap = readJsonMap<QuickDigitalInterview>(
    GUEST_ITV_QUICK_STORAGE_KEY,
  );
  quickMap[interviewId] = updated;
  writeJsonMap(GUEST_ITV_QUICK_STORAGE_KEY, quickMap);
  return updated;
}

export async function convertQuickDigitalInterview(
  quick: QuickDigitalInterview,
) {
  if (!isLocalOrGuestInterviewId(quick.interviewId)) {
    try {
      return await liveItvApi.convertQuickDigitalInterview(quick);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, quick.interviewId)) throw error;
    }
  }
  const topic =
    quick.messages.find((m) => m.role === "user")?.text.slice(0, 80) ||
    `${quick.expert.displayName} 专项访谈`;
  const created = await createDigitalInterviewDraft({
    name: `${quick.expert.displayName} · 深度访谈`,
    tags: ["快捷访谈转化"],
    scope: { kind: "none", projectId: null, researchProjectId: null },
    requestId: makeId("conv"),
  });
  const transcriptSeed = [
    `# ${topic}`,
    "",
    ...quick.messages.map((m) =>
      m.role === "user"
        ? `提问：${m.text}`
        : `${quick.expert.displayName}（初探回复）：${m.text}`,
    ),
  ].join("\n\n");
  const baseEnv = loadOrCreateLocalEnvelope(created.interviewId, true);
  upsertStepDoc(baseEnv, "intake", transcriptSeed, "draft");
  return {
    interviewId: created.interviewId,
    name: created.name,
    tags: created.tags,
    topic,
    status: "draft" as const,
    sourceQuickInterviewId: quick.interviewId,
    selectedExpertIds: [quick.expert.expertId],
    reportId: null,
    version: 1,
    sourceMaterials: quick.messages.map((m) => ({
      sourceMessageId: m.messageId,
      role: m.role,
      text: m.text,
      sourcePointers: m.sourcePointers,
    })),
  };
}

// ---------------------------------------------------------------------------
// Guest-aware Custom Expert Library APIs
// ---------------------------------------------------------------------------

export async function loadCustomInterviewExperts() {
  try {
    return await liveExpertLibApi.loadCustomInterviewExperts();
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error)) throw error;
    const store = getStorage();
    const raw = store?.getItem(GUEST_ITV_CUSTOM_EXPERTS_STORAGE_KEY);
    const items = raw ? (JSON.parse(raw) as unknown[]) : [];
    return InterviewCustomExpertList.parse({
      items: Array.isArray(items) ? items : [],
    });
  }
}

export async function createCustomInterviewExpert(
  fields: InterviewExpertFields,
  requestId: string,
) {
  try {
    return await liveExpertLibApi.createCustomInterviewExpert(fields, requestId);
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error)) throw error;
    const now = new Date().toISOString();
    const item = InterviewCustomExpert.parse({
      expertId: "custom-expert-" + requestId,
      origin: "custom",
      fields,
      createdAt: now,
    });
    const current = await loadCustomInterviewExperts();
    const existing = current.items.find(row => row.expertId === item.expertId);
    if (existing) return existing;
    const next = [...current.items, item];
    const store = getStorage();
    if (!store) throw new Error("GUEST_STORAGE_UNAVAILABLE");
    store.setItem(
      GUEST_ITV_CUSTOM_EXPERTS_STORAGE_KEY,
      JSON.stringify(next),
    );
    return item;
  }
}

// ---------------------------------------------------------------------------
// Guest-aware Canonical 6-Step Interview Markdown Workbench APIs
// ---------------------------------------------------------------------------

export async function loadInterviewMarkdown(
  interviewId: string,
  signal?: AbortSignal,
): Promise<InterviewMarkdownEnvelope> {
  if (isGuestOnlyInterviewId(interviewId)) {
    signal?.throwIfAborted();
    return loadOrCreateLocalEnvelope(interviewId, false);
  }
  try {
    return await liveMdApi.loadInterviewMarkdown(interviewId, signal);
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    return loadOrCreateLocalEnvelope(interviewId, false);
  }
}

export async function initializeInterviewMarkdown(
  interviewId: string,
  signal?: AbortSignal,
): Promise<InterviewMarkdownEnvelope> {
  if (isGuestOnlyInterviewId(interviewId)) {
    signal?.throwIfAborted();
    return loadOrCreateLocalEnvelope(interviewId, true);
  }
  try {
    return await liveMdApi.initializeInterviewMarkdown(interviewId, signal);
  } catch (error) {
    if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    return loadOrCreateLocalEnvelope(interviewId, true);
  }
}

export async function saveInterviewMarkdown(
  interviewId: string,
  step: MarkdownStep,
  input: z.infer<typeof interviewMarkdown.SaveInterviewMarkdownDraft>,
): Promise<InterviewMarkdownEnvelope> {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.saveInterviewMarkdown(interviewId, step, input);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  const validated = interviewMarkdown.SaveInterviewMarkdownDraft.parse(input);
  const current = loadOrCreateLocalEnvelope(interviewId, true);
  return upsertStepDoc(current, step, validated.markdown, "draft");
}

export async function confirmInterviewMarkdown(
  interviewId: string,
  step: MarkdownStep,
  input: MarkdownVersions,
): Promise<InterviewMarkdownEnvelope> {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.confirmInterviewMarkdown(interviewId, step, input);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  interviewMarkdown.ConfirmInterviewMarkdown.parse(input);
  const current = loadOrCreateLocalEnvelope(interviewId, true);
  const existingDoc = current.documents.find((d) => d.step === step);
  if (!existingDoc || !existingDoc.markdown.trim()) {
    throw new ApiError(400, "DOCUMENT_REQUIRED", null);
  }
  const nextStates = current.states.map((s) =>
    s.documentId === existingDoc.documentId
      ? {
          ...s,
          status:
            step === "runs" || step === "report"
              ? ("completed" as const)
              : ("confirmed" as const),
          failure: null,
        }
      : s,
  );
  let nextEnvelope = saveLocalEnvelope(interviewId, {
    ...current,
    version: current.version + 1,
    states: nextStates,
  });

  // When analysis is confirmed and experts doc doesn't exist yet, pre-seed a default 2-expert draft so user can immediately confirm or customize.
  if (
    step === "analysis" &&
    !nextEnvelope.documents.some((d) => d.step === "experts")
  ) {
    nextEnvelope = upsertStepDoc(
      nextEnvelope,
      "experts",
      buildDefaultExpertsMarkdown(),
      "draft",
    );
  }
  return nextEnvelope;
}

export async function generateInterviewMarkdown(
  interviewId: string,
  step: z.infer<typeof interviewMarkdown.InterviewMarkdownGenerationStep>,
  input: MarkdownVersions,
): Promise<InterviewMarkdownEnvelope> {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.generateInterviewMarkdown(interviewId, step, input);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  interviewMarkdown.GenerateInterviewMarkdown.parse(input);
  const current = loadOrCreateLocalEnvelope(interviewId, true);
  const workflows = readJsonMap<DigitalInterviewWorkflowView>(
    GUEST_ITV_WORKFLOWS_STORAGE_KEY,
  );
  const intakeDoc = current.documents.find((d) => d.step === "intake");
  const topic = deriveTopicFromIntake(
    intakeDoc?.markdown ?? "",
    workflows[interviewId]?.name,
  );

  if (step === "analysis") {
    return upsertStepDoc(
      current,
      "analysis",
      buildAnalysisMarkdown(intakeDoc?.markdown ?? "", workflows[interviewId]?.name),
      "draft",
    );
  }
  if (step === "experts") {
    return upsertStepDoc(
      current,
      "experts",
      buildDefaultExpertsMarkdown(),
      "draft",
    );
  }
  if (step === "outline") {
    const expertsDoc = current.documents.find((d) => d.step === "experts");
    return upsertStepDoc(
      current,
      "outline",
      buildOutlineMarkdown(topic, expertsDoc),
      "draft",
    );
  }
  // report
  const expertsDoc = current.documents.find((d) => d.step === "experts");
  const runsDoc = current.documents.find((d) => d.step === "runs");
  const experts = expertsDoc
    ? interviewMarkdown.projectInterviewMarkdownExperts(expertsDoc)
    : [{ expertId: "agent-d002", displayName: "研究与知识分析师" }];
  const intakeAnchor = "source-intake";
  const runsAnchor = "source-runs";
  const refs: InterviewMarkdownDocument["references"] = [
    ...(intakeDoc
      ? [
          {
            anchor: intakeAnchor,
            documentId: intakeDoc.documentId,
            version: intakeDoc.version,
          },
        ]
      : []),
    ...(runsDoc
      ? [
          {
            anchor: runsAnchor,
            documentId: runsDoc.documentId,
            version: runsDoc.version,
          },
        ]
      : []),
  ];
  const reportMd = buildReportMarkdown(topic, experts, intakeAnchor, runsAnchor);
  return upsertStepDoc(current, "report", reportMd, "completed", refs);
}

export async function executeInterviewMarkdown(
  interviewId: string,
  input: z.infer<typeof interviewMarkdown.ExecuteInterviewMarkdown>,
): Promise<InterviewMarkdownEnvelope> {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.executeInterviewMarkdown(interviewId, input);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  const validated = interviewMarkdown.ExecuteInterviewMarkdown.parse(input);
  const current = loadOrCreateLocalEnvelope(interviewId, true);
  const workflows = readJsonMap<DigitalInterviewWorkflowView>(
    GUEST_ITV_WORKFLOWS_STORAGE_KEY,
  );
  const intakeDoc = current.documents.find((d) => d.step === "intake");
  const expertsDoc = current.documents.find((d) => d.step === "experts");
  const outlineDoc = current.documents.find((d) => d.step === "outline");
  const topic = deriveTopicFromIntake(
    intakeDoc?.markdown ?? "",
    workflows[interviewId]?.name,
  );

  if (validated.action === "pause" && current.execution) {
    return saveLocalEnvelope(interviewId, {
      ...current,
      version: current.version + 1,
      execution: { ...current.execution, status: "paused" },
    });
  }

  const { markdown: runsMd, experts } = buildRunsMarkdown(
    topic,
    expertsDoc,
    outlineDoc,
  );
  const withRunsDoc = upsertStepDoc(current, "runs", runsMd, "completed");
  return saveLocalEnvelope(interviewId, {
    ...withRunsDoc,
    version: withRunsDoc.version + 1,
    execution: {
      status: "completed",
      tasks: experts.map((e) => ({
        expertId: e.expertId,
        status: "completed",
        errorCode: null,
      })),
    },
  });
}

export async function streamInterviewMarkdownReport(
  interviewId: string,
  input: MarkdownVersions,
  onEvent: (
    event: interviewMarkdown.InterviewMarkdownReportStreamEvent,
  ) => void,
): Promise<InterviewMarkdownEnvelope> {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.streamInterviewMarkdownReport(
        interviewId,
        input,
        onEvent,
      );
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  interviewMarkdown.GenerateInterviewMarkdown.parse(input);
  onEvent({ type: "attempt", attempt: 1 });
  onEvent({ type: "stage", stage: "context" });
  onEvent({ type: "stage", stage: "model" });
  const generated = await generateInterviewMarkdown(interviewId, "report", input);
  const reportDoc = generated.documents.find((d) => d.step === "report");
  if (reportDoc?.markdown) {
    onEvent({ type: "delta", delta: reportDoc.markdown });
  }
  onEvent({ type: "stage", stage: "validation" });
  onEvent({ type: "stage", stage: "storage" });
  onEvent({ type: "completed", source: generated });
  return generated;
}

export async function branchInterviewMarkdown(
  interviewId: string,
  input: z.infer<typeof interviewMarkdown.BranchInterviewMarkdownRevision>,
): Promise<InterviewMarkdownEnvelope> {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.branchInterviewMarkdown(interviewId, input);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  const validated =
    interviewMarkdown.BranchInterviewMarkdownRevision.parse(input);
  const current = loadOrCreateLocalEnvelope(interviewId, true);
  const stepOrder: MarkdownStep[] = [
    "intake",
    "analysis",
    "experts",
    "outline",
    "runs",
    "report",
  ];
  const fromIdx = stepOrder.indexOf(validated.fromStep);
  const keptSteps = new Set(stepOrder.slice(0, fromIdx + 1));
  const keptDocs = current.documents.filter((d) => keptSteps.has(d.step));
  const fromDoc = keptDocs.find((d) => d.step === validated.fromStep);
  const keptDocIds = new Set(keptDocs.map((d) => d.documentId));
  const nextStates = current.states
    .filter((s) => keptDocIds.has(s.documentId))
    .map((s) =>
      s.documentId === fromDoc?.documentId
        ? { ...s, status: "draft" as const, failure: null }
        : s,
    );
  const nextRevVersion = current.version + 1;
  return saveLocalEnvelope(interviewId, {
    ...current,
    revisionId: `rev-${interviewId}-${nextRevVersion}`,
    version: nextRevVersion,
    documents: keptDocs,
    states: nextStates,
    execution: null,
    review: null,
  });
}

export async function previewVirtualExpertMarkdown(
  interviewId: string,
  input: z.infer<typeof interviewMarkdown.PreviewVirtualExpertMarkdown>,
) {
  if (!isGuestOnlyInterviewId(interviewId)) {
    try {
      return await liveMdApi.previewVirtualExpertMarkdown(interviewId, input);
    } catch (error) {
      if (!shouldFallbackToGuestInterview(error, interviewId)) throw error;
    }
  }
  const validated =
    interviewMarkdown.PreviewVirtualExpertMarkdown.parse(input);
  const shortDesc = validated.description.trim().slice(0, 60);
  const markdown = [
    `# 虚拟领域专家（${shortDesc.slice(0, 16)}）`,
    "",
    `## 专业角色`,
    `${shortDesc}资深顾问`,
    "",
    `## 擅长领域`,
    "用户研究、业务流程诊断、方案评估",
    "",
    `## 关注重点`,
    `围绕「${shortDesc}」核查真实业务痛点、验收口径与反例风险。`,
    "",
    `## 沟通风格`,
    "结构清晰、追问具体案例、重视可验证指标。",
    "",
    `## 背景简介`,
    `长期参与「${shortDesc}」相关产品规划与一线客户交付复盘。`,
    "",
    `## 局限与材料边界`,
    "基于用户描述生成的模拟专家画像，仅用于前期探索推演，不可替代真人样本证据。",
  ].join("\n");
  return interviewMarkdown.VirtualExpertMarkdownProposal.parse({ markdown });
}
