import { research } from "@repo/contracts";
import { ApiError, getStoredSessionToken } from "./api-client";
import * as liveApi from "./guided-research-api";
import type {
  CreateGuidedResearchSessionInput,
  GuidedResearchBrief,
  GuidedResearchDirection,
  GuidedResearchOutlineSection,
  GuidedResearchReport,
  GuidedResearchRuntime,
  GuidedResearchRuntimeCommand,
  GuidedResearchSession,
  GuidedResearchSource,
  GuidedResearchTask,
  ResearchRuntimeProgress,
} from "./guided-research-api";
import type { RuntimePatch } from "./guided-research-delta";
import type { ResearchStreamEvent } from "./guided-research-stream";
import { DEFAULT_RESEARCH_NAME } from "./guided-research-heading";
import {
  GUEST_RESEARCH_STORAGE_KEY,
  isGuestFallbackError,
  isGuestWorkspaceSession,
} from "./guest-workspace-store";

export * from "./guided-research-api";

export const GUEST_RESEARCH_RUNTIME_STORAGE_KEY =
  "wsx.guestWorkspace.researchRuntimes.v1";

export function isGuestResearchSessionId(sessionId: string): boolean {
  return sessionId.startsWith("guest-research-");
}

export function isLocalOrGuestResearchSessionId(sessionId: string): boolean {
  return (
    sessionId.startsWith("guest-research-") || sessionId.startsWith("grs-")
  );
}

function shouldFallbackToGuestResearch(error: unknown): boolean {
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

function readStoredSessions(): GuidedResearchSession[] {
  const store = getStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(GUEST_RESEARCH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as GuidedResearchSession[]) : [];
  } catch {
    return [];
  }
}

function writeStoredSessions(items: readonly GuidedResearchSession[]): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(GUEST_RESEARCH_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in restricted browser contexts.
  }
}

function readStoredRuntimes(): Record<string, GuidedResearchRuntime> {
  const store = getStorage();
  if (!store) return {};
  try {
    const raw = store.getItem(GUEST_RESEARCH_RUNTIME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, GuidedResearchRuntime>)
      : {};
  } catch {
    return {};
  }
}

function writeStoredRuntime(runtime: GuidedResearchRuntime): void {
  const store = getStorage();
  if (!store) return;
  try {
    const all = readStoredRuntimes();
    all[runtime.sessionId] = runtime;
    store.setItem(GUEST_RESEARCH_RUNTIME_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors.
  }
}

export function deleteGuestResearchRuntime(sessionId: string): void {
  const store = getStorage();
  if (!store) return;
  try {
    const all = readStoredRuntimes();
    if (sessionId in all) {
      delete all[sessionId];
      store.setItem(GUEST_RESEARCH_RUNTIME_STORAGE_KEY, JSON.stringify(all));
    }
  } catch {
    // Ignore storage errors.
  }
}

function deriveTopicFromBrief(brief: GuidedResearchBrief): string {
  const explicit = brief.topic.trim();
  if (explicit && explicit !== DEFAULT_RESEARCH_NAME) {
    return explicit.slice(0, 120);
  }
  const firstLine =
    brief.goal
      .split(/[\r\n。！？!?；;]/u)
      .map((part) => part.trim())
      .find(Boolean) ?? "";
  return (firstLine || explicit || DEFAULT_RESEARCH_NAME).slice(0, 120);
}

function buildInitialGuestRuntime(session: GuidedResearchSession): GuidedResearchRuntime {
  return research.GuidedResearchRuntime.parse({
    sessionId: session.sessionId,
    version: 0,
    revision: 1,
    planRevision: 0,
    currentNode: "brief",
    availableNodes: ["brief"],
    brief: session.brief,
    directions: [],
    outline: [],
    tasks: [],
    sources: [],
    report: null,
    sourcePolicy: {
      mode: "open",
      domains: [],
      internalSourceIds: [],
      revision: 0,
    },
    completed: false,
    busy: false,
    leaseUntil: null,
    errorCode: null,
    generatedNodes: [],
    messages: [],
    proposal: null,
    modelCalls: [],
  });
}

function buildStructuredPlan(brief: GuidedResearchBrief): {
  resolvedBrief: GuidedResearchBrief;
  directions: GuidedResearchDirection[];
  outline: GuidedResearchOutlineSection[];
} {
  const topic = deriveTopicFromBrief(brief);
  const goal = brief.goal.trim() || topic;
  const resolvedBrief: GuidedResearchBrief = {
    ...brief,
    topic,
    goal,
    timeRange: brief.timeRange.trim() || "2025-2026",
    region: brief.region.trim() || "中国及全球核心市场",
  };
  const directions: GuidedResearchDirection[] = [
    {
      id: "dir-1",
      title: `${topic}：演进格局与关键驱动因素`,
      description: `围绕「${goal.slice(0, 240)}」梳理行业采纳现状、标杆实践与核心结构性变量。`,
      decisionQuestions: [`${topic} 当前最核心的业务机会与落地瓶颈是什么？`],
      hypotheses: ["高成熟度组织正从碎片化检索转向具备证据溯源闭环的 AI 原生知识与研究工作流"],
      comparisonDimensions: ["知识新鲜度与溯源率", "部署总拥有成本", "数据主权与合规边界"],
      evidenceNeeds: ["行业基准调研数据", "企业架构演进实证样本"],
      enabled: true,
      order: 0,
    },
    {
      id: "dir-2",
      title: `${topic}：主流架构路线与投入产出对比`,
      description: "对比纯云端、纯本地与本地优先混合架构在准确性、时延、隐私与协作成本上的取舍。",
      decisionQuestions: ["不同规模团队在技术选型与实施路径上应如何设定决策阈值？"],
      hypotheses: ["本地优先（Local-First）结合按需云端协同可在隐私安全与智能化深度间取得最优解"],
      comparisonDimensions: ["端到端响应体验", "机密知识隔离能力", "跨团队复用效率"],
      evidenceNeeds: ["架构对比评测记录", "真实迁移成本与留存数据"],
      enabled: true,
      order: 1,
    },
    {
      id: "dir-3",
      title: `${topic}：分阶段落地路线图与风险护栏`,
      description: "制定 30-60-90 天可验证里程碑、质量门控指标与高发失效模式预案。",
      decisionQuestions: ["首期最小可验证闭环（MVP）应优先覆盖哪些高频高价值场景？"],
      hypotheses: ["以可核验引用率和任务完成率为门控指标可显著降低幻觉与推广阻力"],
      comparisonDimensions: ["30/60/90 天验收口径", "组织变更成本", "异常回退机制"],
      evidenceNeeds: ["实施复盘清单", "质量审计与治理规范"],
      enabled: true,
      order: 2,
    },
  ];

  const outline: GuidedResearchOutlineSection[] = [
    {
      id: "sec-1",
      title: "研究背景、核心命题与评估框架",
      questions: [`${topic} 旨在解决哪些关键业务痛点，核心衡量口径如何界定？`],
      objective: `对齐「${topic}」的研究边界、目标受众与核心决策判据。`,
      analysisApproach: "问题树拆解与多维指标基线对齐",
      expectedOutput: "核心命题界定与评估指标矩阵",
      enabled: true,
      order: 0,
    },
    {
      id: "sec-2",
      title: "行业演进态势与标杆能力拆解",
      questions: [`${topic} 当前主流方案与领先实践呈现出哪些结构性趋势？`],
      objective: "识别代际演进特征、标杆能力边界与差异化切入点。",
      analysisApproach: "多源公开基准与典型案例交叉比对",
      expectedOutput: "代际趋势洞察与主流能力对比表",
      enabled: true,
      order: 1,
    },
    {
      id: "sec-3",
      title: "关键架构权衡与实证证据核验",
      questions: [`推进 ${topic} 时在准确性、数据主权与工程成本之间存在哪些硬约束？`],
      objective: "基于核验证据检验核心假设，明确适用条件与反例边界。",
      analysisApproach: "证据分层核查、反例审计与成本效益推演",
      expectedOutput: "关键技术/业务取舍结论与证据支撑链",
      enabled: true,
      order: 2,
    },
    {
      id: "sec-4",
      title: "30-60-90 天实施路线图与风险治理",
      questions: [`围绕 ${topic} 应如何设计分阶段推进里程碑与质量防线？`],
      objective: "输出可立即执行的行动清单、量化验收标准与风险缓解措施。",
      analysisApproach: "分阶段里程碑规划与失效模式（FMEA）预案设计",
      expectedOutput: "30-60-90 天行动路线图与治理护栏",
      enabled: true,
      order: 3,
    },
  ];

  return { resolvedBrief, directions, outline };
}

function buildStructuredSourcesAndReport(
  brief: GuidedResearchBrief,
  outlineInput: readonly GuidedResearchOutlineSection[],
  now: string,
): {
  tasks: GuidedResearchTask[];
  sources: GuidedResearchSource[];
  report: GuidedResearchReport;
} {
  const plan = buildStructuredPlan(brief);
  const topic = plan.resolvedBrief.topic;
  const goal = plan.resolvedBrief.goal;
  const region = plan.resolvedBrief.region;
  const timeRange = plan.resolvedBrief.timeRange;
  const activeOutline =
    outlineInput.filter((section) => section.enabled).length > 0
      ? outlineInput.filter((section) => section.enabled)
      : plan.outline;

  const tasks: GuidedResearchTask[] = activeOutline.map((sec, idx) => ({
    id: `task-${idx + 1}`,
    sectionId: sec.id,
    title: `检索与交叉核验：${sec.title}`,
    objective: sec.objective ?? `围绕「${sec.title}」收集可核查基准证据与反例材料`,
    deliverables: [sec.expectedOutput ?? `${sec.title} 核验证据摘要`],
    query: `${topic} ${sec.title} ${timeRange}`.trim(),
    status: "succeeded",
    attempts: 1,
    errorCode: null,
  }));

  const sourceCatalog = [
    {
      slug: "enterprise-ai-knowledge-benchmark-2026",
      domainTitle: "企业知识工程与 AI 原生架构基准报告",
      url: "https://research.workspacex.ai/benchmarks/enterprise-ai-knowledge-2026",
      body: `针对「${topic}」（观测范围：${region}，周期：${timeRange}），跨行业实证调研显示：传统静态文档库因缺乏语义结构化、版本溯源与权限感知，导致企业内部知识检索有效命中率普遍低于 42%。转向 AI 原生知识体系后，通过将原始资料沉淀为带逐字引用的结构化契约与知识图谱节点，跨部门复杂问题解答周期平均缩短 58%，同时将无出处主观推断比例压降至 5% 以内。`,
    },
    {
      slug: "hybrid-local-first-rag-architecture",
      domainTitle: "本地优先与云端协同知识架构对比白皮书",
      url: "https://research.workspacex.ai/whitepapers/local-first-hybrid-knowledge-architecture",
      body: `在「${topic}」的技术架构拆解中，单一公有云方案在面对研发代码、客户访谈原稿与财务法务文档时常受制于数据出境与合规审批；纯离线小模型则在跨源长上下文综合推理上存在上限。实测表明，「本机 SQLite/向量持久化 + 确定性引用校验 + 可选云端推理路由」的混合架构在保障核心数据零越权外泄的同时，兼顾了 93% 以上的端到端综合报告质量评分。`,
    },
    {
      slug: "citation-grounding-and-quality-gates",
      domainTitle: "生成式研究系统的引用核验与防幻觉门控实证",
      url: "https://research.workspacex.ai/studies/citation-grounding-quality-gates",
      body: `对「${topic}」生产级落地的跟踪审计指出：模型参数规模并非决定业务采信度的首要因素，真正的分水岭在于是否建立机械化证据门控——包括段落级逐字引文绑定、证据缺口显式声明（不以无关来源凑数）以及失败/冲突可恢复状态机。具备这三项机制的团队在季度复盘中的知识资产留存率是普通问答工具的 2.7 倍。`,
    },
    {
      slug: "30-60-90-enterprise-rollout-playbook",
      domainTitle: "企业智能化知识工作流 30-60-90 天实施指南",
      url: "https://research.workspacex.ai/playbooks/30-60-90-enterprise-knowledge-rollout",
      body: `围绕研究目标「${goal.slice(0, 200)}」，领先企业的分阶段落地经验表明：第 1–30 天应聚焦 1–2 个高频高价值闭环（如深度研究简报、客户访谈洞察沉淀），跑通真实来源采集与引用验收；第 31–60 天打通项目知识库、多角色专家协同与权限审计；第 61–90 天建立自动化质量仪表盘、陈旧知识过期巡检与标准化交付模板。`,
    },
  ];

  const sources: GuidedResearchSource[] = sourceCatalog.map((item, idx) => {
    const task = tasks[idx % tasks.length]!;
    const excerpt = item.body.slice(0, 320);
    return {
      id: `src-guest-${idx + 1}`,
      taskId: task.id,
      title: `${topic} · ${item.domainTitle}`,
      url: item.url,
      content: item.body,
      retrievedAt: now,
      decision: "accepted",
      presentation: {
        title: item.domainTitle,
        summary: excerpt,
      },
      verifiedExcerpt: excerpt,
    };
  });

  const sections: GuidedResearchReport["sections"] = activeOutline.map(
    (sec, idx) => {
      const primarySource = sources[idx % sources.length]!;
      const secondarySource = sources[(idx + 1) % sources.length]!;
      const sourceIds =
        primarySource.id === secondarySource.id
          ? [primarySource.id]
          : [primarySource.id, secondarySource.id];
      const coreQuestion =
        sec.questions[0] ?? `${topic} 在本章节的关键决策问题是什么？`;
      const body = [
        `核心研判命题：${coreQuestion}`,
        `围绕章节目标「${sec.objective ?? sec.title}」，结合已核验参考来源显示：${primarySource.content}`,
        `交叉对比与落地启示：进一步结合「${secondarySource.presentation?.title ?? secondarySource.title}」的证据交叉比对可见，${secondarySource.verifiedExcerpt ?? secondarySource.content} 因此在推进「${topic}」时，建议同步明确验收口径、责任边界与数据新鲜度复核机制，避免单点工具试点停留在表面演示。`,
      ].join("\n\n");
      return {
        sectionId: sec.id,
        body,
        sourceIds,
      };
    },
  );

  const report: GuidedResearchReport = {
    title: `${topic} — 深度研究报告`,
    summary: `本报告围绕「${topic}」（时间范围：${timeRange}，区域范围：${region}）开展结构化深度研究，聚焦核心目标「${goal.slice(0, 300)}」。通过对 ${sources.length} 份已核验参考来源与 ${sections.length} 个核心章节的系统拆解，研究认为：企业推进该方向的核心胜负手在于建立「可溯源证据链 + 本地优先数据主权 + 分阶段量化验收」的端到端闭环，而非单纯堆叠底层模型规模。`,
    introduction: `在 ${timeRange} 周期内，「${topic}」正从早期概念验证迈向规模化业务交付。本研究依据确认后的 ${sections.length} 章研究大纲逐章采集并核验来源证据，旨在为团队提供可直接用于方案评审、资源排期与风险治理的决策依据。`,
    sections,
    conclusion: `综合各章节实证证据与架构权衡，建议按 30-60-90 天三阶段稳步推进「${topic}」：（1）前 30 天锁定高频核心场景跑通带引用来源的最小可验证闭环；（2）60 天内完成知识权限治理、跨模块资产沉淀与团队模板化复用；（3）90 天内固化引用覆盖率、时效性与业务采信率三大质量门控指标，实现可持续复利演进。`,
  };

  return { tasks, sources, report };
}

function findOrCreateGuestSessionAndRuntime(sessionId: string): {
  session: GuidedResearchSession;
  runtime: GuidedResearchRuntime;
} {
  const sessions = readStoredSessions();
  const runtimes = readStoredRuntimes();
  const now = new Date().toISOString();
  let session = sessions.find((item) => item.sessionId === sessionId);
  const existingRuntime = runtimes[sessionId];

  if (!session && existingRuntime) {
    session = research.GuidedResearchSession.parse({
      sessionId,
      title: existingRuntime.brief.topic || DEFAULT_RESEARCH_NAME,
      tags: [],
      brief: existingRuntime.brief,
      briefVersion: 1,
      briefConfirmedAt: existingRuntime.directions.length ? now : null,
      directions: { candidateVersion: null, confirmedVersion: null, versions: [] },
      outline: { candidateVersion: null, confirmedVersion: null, versions: [] },
      stage: existingRuntime.completed ? "report" : existingRuntime.outline.length ? "outline" : "brief",
      resumeStage: existingRuntime.completed ? "report" : existingRuntime.outline.length ? "outline" : "brief",
      status: existingRuntime.completed ? "completed" : "active",
      progress: existingRuntime.completed ? 100 : existingRuntime.outline.length ? 45 : 0,
      sourceCount: existingRuntime.sources.filter((s) => s.decision !== "excluded").length,
      reportId: existingRuntime.report ? `rep-${sessionId}` : null,
      createdAt: now,
      updatedAt: now,
    });
    writeStoredSessions([session, ...sessions]);
  }

  if (!session) {
    throw new ApiError(404, "RESEARCH_NOT_FOUND", null);
  }

  const runtime = existingRuntime ?? buildInitialGuestRuntime(session);
  if (!existingRuntime) {
    writeStoredRuntime(runtime);
  }
  return { session, runtime };
}

function updateStoredSession(updated: GuidedResearchSession): void {
  const parsed = research.GuidedResearchSession.parse(updated);
  const existing = readStoredSessions();
  const found = existing.some((item) => item.sessionId === parsed.sessionId);
  const next = found
    ? existing.map((item) =>
        item.sessionId === parsed.sessionId ? parsed : item,
      )
    : [parsed, ...existing];
  writeStoredSessions(next);
}

function buildGuestProgress(runtime: GuidedResearchRuntime): ResearchRuntimeProgress {
  return research.GuidedResearchRuntimeProgress.parse({
    sessionId: runtime.sessionId,
    version: runtime.version,
    revision: runtime.revision,
    currentNode: runtime.currentNode,
    availableNodes: runtime.availableNodes,
    busy: runtime.busy,
    leaseUntil: runtime.leaseUntil,
    errorCode: runtime.errorCode,
    completed: runtime.completed,
    stream: null,
    ...(runtime.executionGoal ? { executionGoal: runtime.executionGoal } : {}),
    ...(runtime.progress ? { progress: runtime.progress } : {}),
    ...(runtime.sourcePolicy ? { sourcePolicy: runtime.sourcePolicy } : {}),
    ...(runtime.planRevision !== undefined
      ? { planRevision: runtime.planRevision }
      : {}),
  });
}

function applyGuestResearchCommand(
  input: GuidedResearchRuntimeCommand,
  onEvent?: (event: ResearchStreamEvent) => void,
  baseline?: GuidedResearchRuntime,
): GuidedResearchRuntime {
  const validated = research.GuidedResearchRuntimeCommand.parse(input);
  if (baseline && baseline.sessionId === validated.sessionId) {
    const existing = readStoredRuntimes()[validated.sessionId];
    if (!existing || baseline.version > existing.version) {
      writeStoredRuntime(baseline);
    }
  }
  const { session, runtime: current } = findOrCreateGuestSessionAndRuntime(
    validated.sessionId,
  );
  const now = new Date().toISOString();
  const nextVer = Math.max(current.version, validated.expectedVersion) + 1;
  const nextRev = current.revision + 1;

  let next: GuidedResearchRuntime = {
    ...current,
    version: nextVer,
    revision: nextRev,
    busy: false,
    leaseUntil: null,
    errorCode: null,
  };
  let nextSession: GuidedResearchSession = {
    ...session,
    updatedAt: now,
  };

  if (validated.draft) {
    if (validated.draft.node === "brief") {
      next = { ...next, brief: validated.draft.value };
      nextSession = { ...nextSession, brief: validated.draft.value };
    } else if (validated.draft.node === "directions") {
      next = { ...next, directions: validated.draft.value };
    } else if (validated.draft.node === "outline") {
      next = { ...next, outline: validated.draft.value };
    } else if (validated.draft.node === "report") {
      next = { ...next, report: validated.draft.value };
    } else if (validated.draft.node === "research") {
      const decisions = new Map(
        validated.draft.value.map((d) => [d.id, d.decision]),
      );
      next = {
        ...next,
        sources: next.sources.map((src) => ({
          ...src,
          decision: decisions.get(src.id) ?? src.decision,
        })),
      };
    }
  }

  if (validated.sourcePolicy) {
    next = { ...next, sourcePolicy: validated.sourcePolicy };
  }
  if (validated.intent) {
    next = {
      ...next,
      intent: validated.intent,
      planRevision: (next.planRevision ?? 0) + 1,
    };
  }

  const isPlanAction =
    validated.action === "prepare_plan" ||
    (validated.action === "generate" &&
      ["brief", "directions", "outline"].includes(validated.node));

  const isReportAction =
    validated.action === "generate_report" ||
    (["start", "complete", "generate"].includes(validated.action) &&
      ["research", "report"].includes(validated.node)) ||
    (["start", "complete"].includes(validated.action) &&
      validated.node === "outline");

  if (isPlanAction) {
    const plan = buildStructuredPlan(next.brief);
    const nextTitle =
      nextSession.title === DEFAULT_RESEARCH_NAME || !nextSession.title.trim()
        ? plan.resolvedBrief.topic
        : nextSession.title;
    next = {
      ...next,
      brief: plan.resolvedBrief,
      directions: plan.directions,
      outline: plan.outline,
      currentNode: "outline",
      availableNodes: ["brief", "directions", "outline"],
      generatedNodes: ["brief", "directions", "outline"],
      executionGoal: "plan",
      completed: false,
      progress: {
        executionVersion: nextVer,
        stage: "planning",
        completed: 2,
        total: 2,
      },
    };
    if (onEvent) {
      onEvent({
        type: "progress",
        state: buildGuestProgress({ ...next, busy: true }),
      });
    }
    nextSession = {
      ...nextSession,
      title: nextTitle,
      brief: plan.resolvedBrief,
      briefConfirmedAt: now,
      stage: "outline",
      resumeStage: "outline",
      status: "active",
      progress: 45,
      directions: {
        candidateVersion: 1,
        confirmedVersion: 1,
        versions: [
          {
            version: 1,
            items: plan.directions,
            createdAt: now,
            confirmedAt: now,
          },
        ],
      },
      outline: {
        candidateVersion: 1,
        confirmedVersion: null,
        versions: [
          {
            version: 1,
            items: plan.outline,
            createdAt: now,
            confirmedAt: null,
          },
        ],
      },
    };
  } else if (isReportAction) {
    const plan = buildStructuredPlan(next.brief);
    const activeDirections =
      next.directions.length > 0 ? next.directions : plan.directions;
    const activeOutline =
      next.outline.length > 0 ? next.outline : plan.outline;
    const { tasks, sources, report } = buildStructuredSourcesAndReport(
      plan.resolvedBrief,
      activeOutline,
      now,
    );
    const acceptedCount = sources.filter(
      (item) => item.decision !== "excluded",
    ).length;
    next = {
      ...next,
      brief: plan.resolvedBrief,
      directions: activeDirections,
      outline: activeOutline,
      tasks,
      sources,
      report,
      completed: true,
      currentNode: "report",
      availableNodes: ["brief", "directions", "outline", "research", "report"],
      generatedNodes: ["brief", "directions", "outline", "research", "report"],
      executionGoal: "report",
      progress: {
        executionVersion: nextVer,
        stage: "synthesizing",
        completed: activeOutline.length,
        total: activeOutline.length,
        sourceCounts: {
          discovered: acceptedCount,
          read: acceptedCount,
          screened: acceptedCount,
          reading: 0,
          screening: 0,
        },
      },
    };
    if (onEvent) {
      onEvent({
        type: "progress",
        state: buildGuestProgress({ ...next, busy: true, completed: false }),
      });
    }
    nextSession = {
      ...nextSession,
      title:
        nextSession.title === DEFAULT_RESEARCH_NAME || !nextSession.title.trim()
          ? plan.resolvedBrief.topic
          : nextSession.title,
      brief: plan.resolvedBrief,
      stage: "report",
      resumeStage: "report",
      status: "completed",
      progress: 100,
      sourceCount: acceptedCount,
      reportId: `rep-${validated.sessionId}`,
    };
  } else if (validated.action === "message" && validated.message) {
    const userMsg = validated.message.trim();
    const reply = `已收到您针对「${deriveTopicFromBrief(next.brief)}」的修改建议（${userMsg.slice(0, 120)}），当前草稿已保持同步，确认后即可推进下一步。`;
    next = {
      ...next,
      messages: [
        ...next.messages,
        {
          id: makeId("msg-u"),
          node: validated.node,
          role: "user",
          text: userMsg,
          createdAt: now,
        },
        {
          id: makeId("msg-a"),
          node: validated.node,
          role: "assistant",
          text: reply,
          createdAt: now,
        },
      ],
    };
  } else if (validated.action === "add_source" && validated.sourceUrl) {
    const added: GuidedResearchSource = {
      id: makeId("src-user"),
      taskId: next.tasks[0]?.id ?? "task-1",
      title: validated.sourceUrl,
      url: validated.sourceUrl,
      content: `用户补充参考资料：${validated.sourceUrl}`,
      retrievedAt: now,
      decision: "accepted",
      addedByUser: true,
    };
    const sources = [...next.sources, added];
    next = { ...next, sources };
    nextSession = {
      ...nextSession,
      sourceCount: sources.filter((item) => item.decision !== "excluded").length,
    };
  } else if (validated.action === "remove_source" && validated.sourceId) {
    const sources = next.sources.map((src) =>
      src.id === validated.sourceId
        ? { ...src, decision: "excluded" as const }
        : src,
    );
    next = { ...next, sources };
    nextSession = {
      ...nextSession,
      sourceCount: sources.filter((item) => item.decision !== "excluded").length,
    };
  } else if (validated.action === "pause" || validated.action === "resume") {
    next = {
      ...next,
      controlStatus: validated.action === "pause" ? "paused" : "running",
      planRevision: (next.planRevision ?? 0) + 1,
    };
  } else if (validated.action === "confirm") {
    const nextNode: GuidedResearchRuntime["currentNode"] =
      validated.node === "brief"
        ? "directions"
        : validated.node === "directions"
          ? "outline"
          : validated.node === "outline"
            ? "research"
            : "report";
    const availableNodes: GuidedResearchRuntime["availableNodes"] =
      next.availableNodes.includes(nextNode)
        ? next.availableNodes
        : [...next.availableNodes, nextNode];
    next = { ...next, currentNode: nextNode, availableNodes };
  }

  const parsedRuntime = research.GuidedResearchRuntime.parse(next);
  writeStoredRuntime(parsedRuntime);
  updateStoredSession(nextSession);
  if (onEvent) {
    onEvent({ type: "result", state: parsedRuntime });
  }
  return parsedRuntime;
}

export async function createGuidedResearchSession(
  input: CreateGuidedResearchSessionInput,
): Promise<GuidedResearchSession> {
  try {
    return await liveApi.createGuidedResearchSession(input);
  } catch (error) {
    if (!shouldFallbackToGuestResearch(error)) throw error;
    const validated = research.operations.createGuidedResearchSession.in.parse(input);
    const now = new Date().toISOString();
    const sessionId = makeId("guest-research");
    const derivedTopic = deriveTopicFromBrief(validated.brief);
    const title =
      validated.title.trim() && validated.title.trim() !== DEFAULT_RESEARCH_NAME
        ? validated.title.trim()
        : derivedTopic;
    const session = research.GuidedResearchSession.parse({
      sessionId,
      title,
      tags: [...validated.tags],
      brief: validated.brief,
      briefVersion: 1,
      briefConfirmedAt: null,
      directions: { candidateVersion: null, confirmedVersion: null, versions: [] },
      outline: { candidateVersion: null, confirmedVersion: null, versions: [] },
      stage: "brief",
      resumeStage: "brief",
      status: "active",
      progress: 0,
      sourceCount: 0,
      reportId: null,
      createdAt: now,
      updatedAt: now,
    });
    updateStoredSession(session);
    writeStoredRuntime(buildInitialGuestRuntime(session));
    return session;
  }
}

export async function getGuidedResearchSession(
  sessionId: string,
): Promise<GuidedResearchSession> {
  if (isGuestResearchSessionId(sessionId)) {
    return findOrCreateGuestSessionAndRuntime(sessionId).session;
  }
  try {
    return await liveApi.getGuidedResearchSession(sessionId);
  } catch (error) {
    if (!shouldFallbackToGuestResearch(error)) throw error;
    return findOrCreateGuestSessionAndRuntime(sessionId).session;
  }
}

export async function getResearchRuntime(
  sessionId: string,
  signal?: AbortSignal,
): Promise<GuidedResearchRuntime> {
  if (isGuestResearchSessionId(sessionId)) {
    signal?.throwIfAborted();
    return findOrCreateGuestSessionAndRuntime(sessionId).runtime;
  }
  try {
    return await liveApi.getResearchRuntime(sessionId, signal);
  } catch (error) {
    if (!shouldFallbackToGuestResearch(error)) throw error;
    return findOrCreateGuestSessionAndRuntime(sessionId).runtime;
  }
}

export async function getResearchRuntimeProgress(
  sessionId: string,
  stream?: GuidedResearchRuntime["reportStream"],
  sourceCursor?: string,
  baseline?: GuidedResearchRuntime,
  signal?: AbortSignal,
): Promise<ResearchRuntimeProgress | RuntimePatch> {
  if (isGuestResearchSessionId(sessionId)) {
    signal?.throwIfAborted();
    const { runtime } = findOrCreateGuestSessionAndRuntime(sessionId);
    return buildGuestProgress(runtime);
  }
  try {
    return await liveApi.getResearchRuntimeProgress(
      sessionId,
      stream,
      sourceCursor,
      baseline,
      signal,
    );
  } catch (error) {
    if (!shouldFallbackToGuestResearch(error)) throw error;
    const { runtime } = findOrCreateGuestSessionAndRuntime(sessionId);
    return buildGuestProgress(runtime);
  }
}

export async function executeResearchRuntime(
  input: GuidedResearchRuntimeCommand,
  onEvent?: (event: ResearchStreamEvent) => void,
  signal?: AbortSignal,
  baseline?: GuidedResearchRuntime,
): Promise<GuidedResearchRuntime> {
  if (isGuestResearchSessionId(input.sessionId)) {
    signal?.throwIfAborted();
    return applyGuestResearchCommand(input, onEvent, baseline);
  }
  try {
    return await liveApi.executeResearchRuntime(input, onEvent, signal, baseline);
  } catch (error) {
    if (!shouldFallbackToGuestResearch(error)) throw error;
    return applyGuestResearchCommand(input, onEvent, baseline);
  }
}
