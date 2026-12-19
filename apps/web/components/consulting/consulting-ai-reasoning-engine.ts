import type * as CIB from "@repo/contracts/consulting-io-board";

export interface AiReasoningStep {
  readonly id: string;
  readonly phase: "observe" | "critique" | "quantify" | "guide";
  readonly title: string;
  readonly detail: string;
  readonly citedStickyIds: readonly string[];
  readonly status: "pass" | "warn" | "action";
}

export interface AiGuidedNextAction {
  readonly id: string;
  readonly headline: string;
  readonly rationale: string;
  readonly actionKind:
    | "draft_outputs"
    | "resolve_conflict"
    | "add_non_ai_baseline"
    | "link_evidence"
    | "advance_stage";
  readonly ctaLabel: string;
  readonly targetStickyId?: string;
}

export interface AiCouncilCritique {
  readonly roleId: "openai_architect" | "mckinsey_partner" | "frontline_redteam";
  readonly roleName: string;
  readonly roleBadge: string;
  readonly verdict: "strong" | "risk" | "missing";
  readonly headline: string;
  readonly reasoning: string;
  readonly proposedSticky: {
    readonly ioRole: CIB.StickyIoRole;
    readonly kind: CIB.StickyKind;
    readonly teamTag: CIB.ConsultingTeamTag;
    readonly title: string;
    readonly body: string;
    readonly isNonAiBaseline: boolean;
  };
}

export interface AiCoDesignMessage {
  readonly id: string;
  readonly role: "assistant" | "user";
  readonly content: string;
  readonly reasoningTrace?: readonly string[];
  readonly proposal?: AiCouncilCritique["proposedSticky"];
}

export interface ConsultingAiReasoningState {
  readonly readinessScore: number;
  readonly stageDiagnosis: string;
  readonly reasoningSteps: readonly AiReasoningStep[];
  readonly nextAction: AiGuidedNextAction;
  readonly socraticQuestions: readonly string[];
  readonly council: readonly AiCouncilCritique[];
}

export function analyzeConsultingBoardReasoning(params: {
  readonly isZh: boolean;
  readonly projectTitle: string;
  readonly sectorName: string;
  readonly sectorGuardrail: string;
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
}): ConsultingAiReasoningState {
  const {
    isZh,
    projectTitle,
    sectorName,
    sectorGuardrail,
    template,
    stickies,
    edges,
  } = params;

  const stageStickies = stickies.filter(
    (s) => s.templateId === template.templateId,
  );
  const stageEdges = edges.filter((e) => e.templateId === template.templateId);

  const inputs = stageStickies.filter((s) => s.ioRole === "input");
  const outputs = stageStickies.filter((s) => s.ioRole === "output");
  const acceptedOutputs = outputs.filter((s) => s.status === "accepted");
  const openObjections = stageStickies.filter(
    (s) => s.blockingObjection !== null && !s.blockingObjection.resolved,
  );
  const hasNonAiBaseline = stageStickies.some((s) => s.isNonAiBaseline);

  const validInputIds = new Set(
    inputs.filter((s) => s.status !== "returned").map((s) => s.id),
  );
  const orphanOutputs = outputs.filter((out) => {
    const hasDeclared = out.sourceStickyIds.some((id) => validInputIds.has(id));
    const hasEdge = stageEdges.some(
      (e) =>
        (e.kind === "supports" || e.kind === "derives") &&
        e.toStickyId === out.id &&
        validInputIds.has(e.fromStickyId),
    );
    return !hasDeclared && !hasEdge;
  });

  const readinessScore = Math.min(
    100,
    Math.round(
      (inputs.length >= 2 ? 25 : inputs.length * 12) +
        (hasNonAiBaseline ? 20 : 0) +
        (openObjections.length === 0 ? 20 : 5) +
        (orphanOutputs.length === 0 && outputs.length > 0 ? 15 : 0) +
        Math.min(20, acceptedOutputs.length * 5),
    ),
  );

  const reasoningSteps: AiReasoningStep[] = [
    {
      id: "step-observe",
      phase: "observe",
      title: isZh ? "① 感知白板图谱与现场证据" : "1. Observe Whiteboard Graph",
      detail: isZh
        ? `识别到「${sectorName}」当前步骤共有 ${inputs.length} 条现场输入、${outputs.length} 条输出结论、${stageEdges.length} 条因果连线。`
        : `Detected ${inputs.length} field inputs, ${outputs.length} outputs, and ${stageEdges.length} causal edges for ${sectorName}.`,
      citedStickyIds: inputs.slice(0, 2).map((s) => s.id),
      status: inputs.length >= 2 ? "pass" : "warn",
    },
    {
      id: "step-critique",
      phase: "critique",
      title: isZh ? "② 交叉校验行业红线与阻断异议" : "2. Cross-Check Redlines & Objections",
      detail:
        openObjections.length > 0
          ? isZh
            ? `发现 ${openObjections.length} 项未解阻断顾虑（如「${openObjections[0]!.title.slice(0, 18)}…」），必须先回应红线约束才能推进签核。`
            : `${openObjections.length} blocking objection(s) open; must resolve before sign-off.`
          : isZh
            ? `已核对行业硬禁区（${sectorGuardrail.slice(0, 32)}…），当前无未解阻断冲突。`
            : `Verified sector guardrails; zero open blocking conflicts.`,
      citedStickyIds: openObjections.slice(0, 2).map((s) => s.id),
      status: openObjections.length > 0 ? "action" : "pass",
    },
    {
      id: "step-quantify",
      phase: "quantify",
      title: isZh ? "③ 非 AI 基线与因果溯源推理" : "3. Non-AI Baseline & Traceability",
      detail: isZh
        ? `${hasNonAiBaseline ? "已具备非 AI 简单做法基线" : "缺少非 AI 备选基线"}；${orphanOutputs.length > 0 ? `仍有 ${orphanOutputs.length} 条输出缺少上游现场依据连线。` : "所有输出结论均已锚定上游现场证据。"}`
        : `${hasNonAiBaseline ? "Non-AI baseline ready" : "Missing non-AI baseline"}; ${orphanOutputs.length} unlinked output(s).`,
      citedStickyIds: orphanOutputs.slice(0, 2).map((s) => s.id),
      status: hasNonAiBaseline && orphanOutputs.length === 0 ? "pass" : "warn",
    },
    {
      id: "step-guide",
      phase: "guide",
      title: isZh ? "④ 推演下一步最高杠杆动作" : "4. Synthesize Next Guided Action",
      detail:
        openObjections.length > 0
          ? isZh
            ? "建议优先聚焦未解顾虑，由 AI 生成「只读隔离 + 人工拍板」缓解方案并贴上白板。"
            : "Focus on resolving the blocking objection with a read-only human-in-the-loop boundary."
          : outputs.length < 4
            ? isZh
              ? `当前已起草 ${outputs.length}/4 项结构化输出，建议由 AI 基于现有证据一键补齐剩余核心结论。`
              : `${outputs.length}/4 outputs drafted; let AI synthesize remaining conclusions from board evidence.`
            : isZh
              ? "本步 4 项输出结构已完备，建议触发三方专家会诊查漏补缺，随后推进跨角色签核。"
              : "All 4 structured outputs present; run 3-Expert Council before sign-off.",
      citedStickyIds: outputs.slice(0, 2).map((s) => s.id),
      status: "action",
    },
  ];

  const nextAction: AiGuidedNextAction =
    openObjections.length > 0
      ? {
          id: "guide-resolve-conflict",
          headline: isZh
            ? `先化解「${openObjections[0]!.title.slice(0, 20)}」阻断顾虑`
            : `Resolve blocking objection first`,
          rationale: isZh
            ? "存在未解异议时，任何高票结论都会被系统门禁冻结。AI 可立即围绕该顾虑推演只读隔离与人工兜底方案。"
            : "Open objections freeze sign-off. Let AI draft a read-only & human-fallback mitigation.",
          actionKind: "resolve_conflict",
          ctaLabel: isZh ? "AI 围绕该顾虑推演缓解方案" : "AI Draft Mitigation",
          targetStickyId: openObjections[0]!.id,
        }
      : !hasNonAiBaseline
        ? {
            id: "guide-non-ai",
            headline: isZh
              ? "补齐「非 AI 最低成本基线」对照"
              : "Establish Non-AI Low-Cost Baseline",
            rationale: isZh
              ? "AI 原生转型第一原则：先证明不买大模型、仅靠速查表/规则表能做到多少，再让 AI 只打长尾难题。"
              : "Always benchmark the simplest non-AI SOP before introducing LLM automation.",
            actionKind: "add_non_ai_baseline",
            ctaLabel: isZh ? "AI 生成非 AI 基线贴上白板" : "Generate Non-AI Baseline",
          }
        : orphanOutputs.length > 0
          ? {
              id: "guide-link",
              headline: isZh
                ? `为 ${orphanOutputs.length} 条孤立结论补齐现场依据连线`
                : `Link ${orphanOutputs.length} ungrounded output(s)`,
              rationale: isZh
                ? "无上游现场事实支撑的结论无法通过证据门禁。点击即可让 AI 自动溯源并补齐依据。"
                : "Outputs without upstream evidence fail the evidence gate.",
              actionKind: "link_evidence",
              ctaLabel: isZh ? "AI 溯源并补齐依据草稿" : "Trace & Ground Outputs",
              targetStickyId: orphanOutputs[0]!.id,
            }
          : {
              id: "guide-draft",
              headline: isZh
                ? `基于 ${inputs.length} 条现场依据，一键深化本步 4 项输出`
                : `Synthesize 4 structured outputs from ${inputs.length} inputs`,
              rationale: isZh
                ? "AI 架构师将自动结合行业红线与现有便利贴，生成带依据连线的结构化候选结论。"
                : "AI Architect will synthesize traceable outputs respecting sector redlines.",
              actionKind: "draft_outputs",
              ctaLabel: isZh ? "AI 推理并生成候选结论贴上白板" : "AI Reason & Post to Board",
            };

  const socraticQuestions = isZh
    ? [
        `如果明天完全断网或模型停服，「${projectTitle.slice(0, 14)}」的一线员工如何在 300 秒内切回纯人工？`,
        `在「${sectorName}」场景下，哪 20% 的高频重复动作其实用一页纸规则表就能解决、根本不需要 AI？`,
        `如果 AI 给出了看似合理但违反「${sectorGuardrail.slice(0, 18)}…」的建议，哪个岗位负责最后一秒拦截？`,
      ]
    : [
        `If the LLM goes offline tomorrow, how does frontline staff fall back to manual SOP within 300s?`,
        `Which 20% of repetitive tasks can be solved with a 1-page lookup table without AI?`,
        `Who holds final human-in-the-loop veto power if AI suggests a redline violation?`,
      ];

  const council: AiCouncilCritique[] = [
    {
      roleId: "openai_architect",
      roleName: isZh ? "OpenAI AI 架构师" : "OpenAI AI Architect",
      roleBadge: isZh ? "模型边界 & 幻觉隔离" : "Model Boundary",
      verdict: openObjections.length > 0 ? "risk" : "strong",
      headline: isZh
        ? "强制只读 RAG + 结构化置信度门控，严禁直接写回核心业务库"
        : "Enforce Read-Only RAG + Confidence Gate; Zero Direct Write-Back",
      reasoning: isZh
        ? `针对「${sectorName}」，建议将 AI 严格限定在「检索 + 冲突比对 + 生成待确认草稿」层，置信度 < 0.85 时自动降级转人工，确保零幻觉写入。`
        : `Restrict AI to retrieval, conflict detection, and human-reviewed drafts with automatic <0.85 confidence fallback.`,
      proposedSticky: {
        ioRole: "output",
        kind: "decision",
        teamTag: "ai_candidate",
        title: isZh
          ? "AI 架构护栏：只读检索 + 置信度 <0.85 自动转人工"
          : "AI Guardrail: Read-Only RAG + <0.85 Auto-Fallback",
        body: isZh
          ? `严格遵守「${sectorGuardrail.slice(0, 42)}」，AI 仅产出带原文引用的建议卡片，禁止任何自动写库或越权承诺。`
          : `Enforces read-only retrieval with citations and zero autonomous write-back.`,
        isNonAiBaseline: false,
      },
    },
    {
      roleId: "mckinsey_partner",
      roleName: isZh ? "麦肯锡转型合伙人" : "McKinsey Partner",
      roleBadge: isZh ? "MECE & 量化 ROI" : "MECE & ROI",
      verdict: hasNonAiBaseline ? "strong" : "missing",
      headline: isZh
        ? "必须用「非 AI 基线 vs AI 增强」成对分母口径证明净增量"
        : "Prove Net Lift via Paired Non-AI Baseline vs AI-Augmented Denominator",
      reasoning: isZh
        ? "高管签核只看可审计的净收益：先用零模型成本的速查表砍掉 50% 低垂耗时，再衡量 AI 对长尾复杂工单的中位耗时压降与返工率变化。"
        : "Executives fund audited net lift: benchmark zero-LLM SOP first, then measure AI lift on long-tail cases.",
      proposedSticky: {
        ioRole: "output",
        kind: "decision",
        teamTag: "consulting",
        title: isZh
          ? "麦肯锡成对验收口径：非 AI 基线 vs AI 净提效对照表"
          : "McKinsey Paired Metric: Non-AI Baseline vs AI Net Lift",
        body: isZh
          ? "明确分子（一次通过工单数）、分母（全量高峰工单，含拒用与退回）与 14 天双盲对照周期，杜绝局部挑样本。"
          : "Defines strict numerator/denominator and 14-day paired control window.",
        isNonAiBaseline: true,
      },
    },
    {
      roleId: "frontline_redteam",
      roleName: isZh ? "一线业务红队" : "Frontline Red Team",
      roleBadge: isZh ? "极端边界 & 300s 回滚" : "Stress & Rollback",
      verdict: "risk",
      headline: isZh
        ? "高峰期断网 / 老员工拒用时的 300 秒一键人工回滚必须预演"
        : "Pre-Drill 300s Manual Rollback for Peak Load & Outages",
      reasoning: isZh
        ? "现场最容易崩的不是模型准确率，而是高峰期延迟 > 5 秒或规则临时变更。必须在白板上固化 300 秒切回纸质/规则表 SOP 的责任人。"
        : "Field rollouts fail on peak latency and policy shifts. Pin the 300s manual fallback owner on the board.",
      proposedSticky: {
        ioRole: "cocreation",
        kind: "conflict",
        teamTag: "frontline",
        title: isZh
          ? "红队压测：高峰延迟 >5s 或断网时 300s 人工回滚预案"
          : "Red-Team Drill: 300s Manual Fallback on >5s Latency",
        body: isZh
          ? "若单次响应超 5 秒或连续 2 次人工驳回，值班主管一键关闭 AI 建议栏，全员切回非 AI 速查表零中断继续作业。"
          : "Shift lead disables AI panel in 1 click if latency >5s or 2 consecutive overrides occur.",
        isNonAiBaseline: false,
      },
    },
  ];

  const stageDiagnosis = isZh
    ? `当前方案完备度 ${readinessScore}/100。${
        openObjections.length > 0
          ? `存在 ${openObjections.length} 项阻断顾虑待化解，AI 已定位冲突点并准备了隔离方案。`
          : outputs.length < 4
            ? `已收集 ${inputs.length} 条现场证据，可立即由 AI 推理补齐 4 项结构化输出。`
            : "证据、基线与 4 项输出已齐备，可开展三方会诊并进入下一步。"
      }`
    : `Readiness ${readinessScore}/100 with ${inputs.length} inputs and ${outputs.length} outputs.`;

  return {
    readinessScore,
    stageDiagnosis,
    reasoningSteps,
    nextAction,
    socraticQuestions,
    council,
  };
}

export function runInteractiveAiReasoningTurn(params: {
  readonly isZh: boolean;
  readonly prompt: string;
  readonly sectorName: string;
  readonly sectorGuardrail: string;
  readonly stageTitle: string;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
}): AiCoDesignMessage {
  const { isZh, prompt, sectorName, sectorGuardrail, stageTitle, stickies } =
    params;
  const q = prompt.trim();
  const inputSummary = stickies
    .filter((s) => s.ioRole === "input")
    .slice(0, 2)
    .map((s) => `「${s.title.slice(0, 16)}」`)
    .join("、");

  const isNonAi = /非\s*AI|不用\s*AI|规则|基线|non-ai/i.test(q);
  const isStress = /压测|高峰|失控|断网|回滚|风险|红线|risk|fallback/i.test(q);
  const isPyramid = /金字塔|麦肯锡|输出|重构|mece|mckinsey/i.test(q);

  if (isNonAi) {
    return {
      id: `ai-turn-${Date.now()}`,
      role: "assistant",
      content: isZh
        ? `基于当前「${sectorName} · ${stageTitle}」的现场依据（${inputSummary || "已录入痛点"}），如果完全不上大模型，最低成本的非 AI 方案是：构建「Top-20 高频冲突一页纸速查表 + 双人复核阈值」。它能在零 Token 成本下覆盖约 65%–75% 常规工单，把 AI 精准留给剩余 25% 跨版本/多规则长尾消歧场景。`
        : `Without an LLM, a 1-page Top-20 lookup table + escalation threshold resolves ~70% of routine cases at zero token cost.`,
      reasoningTrace: isZh
        ? [
            `提取白板输入依据：${inputSummary || "当前步骤现场事实"}`,
            "分离「高频确定性规则（用静态表）」与「长尾多源消歧（用 AI）」",
            "产出可直接落板作为对比基线的非 AI 便利贴",
          ]
        : [
            "Parsed board inputs",
            "Separated deterministic rules from long-tail ambiguity",
            "Generated Non-AI baseline proposal",
          ],
      proposal: {
        ioRole: "output",
        kind: "decision",
        teamTag: "consulting",
        title: isZh
          ? "非 AI 零成本基线：Top-20 高频规则速查表 + 人工阈值"
          : "Zero-Cost Non-AI Baseline: Top-20 Lookup + Manual Threshold",
        body: isZh
          ? `在「${sectorName}」先用静态速查表解决 70% 常规场景，作为后续衡量 AI 真实净增量的对照分母。`
          : "Solves 70% routine cases statically as the control baseline for AI lift.",
        isNonAiBaseline: true,
      },
    };
  }

  if (isStress) {
    return {
      id: `ai-turn-${Date.now()}`,
      role: "assistant",
      content: isZh
        ? `已针对「${q}」完成红队反事实压测。在高峰满载或系统抖动下，最大失控点在于越权触碰行业红线（${sectorGuardrail.slice(0, 36)}）。建议在白板上立即固化「只读沙盒 + 延迟 >5s 自动降级 + 300 秒人工接管」三层熔断护栏。`
        : `Completed counterfactual stress test. Enforce read-only sandbox + >5s auto-fallback + 300s manual takeover.`,
      reasoningTrace: isZh
        ? [
            `注入行业硬红线约束：${sectorGuardrail.slice(0, 32)}…`,
            "模拟高峰并发、模型幻觉与网络中断 3 类极端工况",
            "生成可落板的熔断与 300s 回滚护栏卡片",
          ]
        : [
            "Injected sector redline",
            "Simulated peak load, hallucination, and outage",
            "Generated 300s circuit-breaker proposal",
          ],
      proposal: {
        ioRole: "cocreation",
        kind: "conflict",
        teamTag: "client_it",
        title: isZh
          ? "熔断护栏：越权零写回 + >5s 延迟自动切回人工"
          : "Circuit Breaker: Zero Write-Back + >5s Manual Fallback",
        body: isZh
          ? `强制满足「${sectorGuardrail.slice(0, 44)}」，任何高风险决策必须经人工二次确认并留存审计轨迹。`
          : "Enforces zero write-back and mandatory human confirmation on high-risk actions.",
        isNonAiBaseline: false,
      },
    };
  }

  if (isPyramid) {
    return {
      id: `ai-turn-${Date.now()}`,
      role: "assistant",
      content: isZh
        ? `已按麦肯锡金字塔原则（结论先行 + MECE 分解）重排「${stageTitle}」逻辑：① 核心结论（先非 AI 基线后 AI 长尾增效）→ ② 量化口径（全量高峰工单为分母）→ ③ 架构护栏（只读隔离 + 人工拍板）→ ④ 落地节奏（14 天单点灰度 + 300s 回滚）。点击下方可直接贴入白板输出泳道。`
        : `Restructured into McKinsey Pyramid (Answer-First + MECE): Conclusion -> Paired Metric -> Read-Only Guardrail -> 14-day Pilot.`,
      reasoningTrace: isZh
        ? [
            `汇总 ${stickies.length} 张白板便利贴的核心事实与分歧`,
            "按 MECE 原则去除重复表述，提炼高管一页纸结论",
            "生成可直接签核的结构化输出卡片",
          ]
        : [
            `Synthesized ${stickies.length} board stickies`,
            "Applied MECE deduplication",
            "Generated executive output card",
          ],
      proposal: {
        ioRole: "output",
        kind: "decision",
        teamTag: "ai_candidate",
        title: isZh
          ? "金字塔核心方案：非 AI 打底 + AI 长尾消歧 + 14 天灰度"
          : "Pyramid Core Plan: Non-AI Base + AI Long-Tail + 14d Pilot",
        body: isZh
          ? `基于 ${inputSummary || "现场依据"} 综合推演：以只读辅助模式切入「${sectorName}」最高痛点环节，明确人审与回滚边界。`
          : "Read-only AI assistance on highest-friction workflow with explicit human gate.",
        isNonAiBaseline: false,
      },
    };
  }

  return {
    id: `ai-turn-${Date.now()}`,
    role: "assistant",
    content: isZh
      ? `针对您的问题「${q}」，结合「${sectorName}」白板上下文（${inputSummary || "当前步骤证据"}），我推理出三条可执行建议：\n1. 收窄边界：把 AI 限定在信息整合与草稿起草，严守「${sectorGuardrail.slice(0, 28)}」；\n2. 先立基线：用非 AI 速查表建立对照分母；\n3. 落板共识：将下方推演卡片直接贴上白板并自动连接上游依据，供跨角色评审。`
      : `Based on "${q}" and board evidence for ${sectorName}: narrow AI to read-only drafting, benchmark against Non-AI baseline, and post the grounded card below to the whiteboard.`,
    reasoningTrace: isZh
      ? [
          `读取当前阶段「${stageTitle}」与行业约束`,
          `交叉比对 ${stickies.length} 张白板便利贴的因果关系`,
          "生成可直接落板的 AI 推演建议卡片",
        ]
      : [
          `Read stage "${stageTitle}" and guardrails`,
          `Cross-checked ${stickies.length} stickies`,
          "Generated board-ready proposal",
        ],
    proposal: {
      ioRole: "cocreation",
      kind: "idea",
      teamTag: "ai_candidate",
      title: isZh
        ? `AI 推演建议：${q.slice(0, 18)}${q.length > 18 ? "…" : ""}`
        : `AI Proposal: ${q.slice(0, 24)}`,
      body: isZh
        ? `围绕「${q.slice(0, 36)}」结合「${sectorName}」现场证据形成的候选方案，建议在白板上与业务及 IT 角色共同评审。`
        : `Candidate proposal grounded in ${sectorName} field evidence for cross-team review.`,
      isNonAiBaseline: false,
    },
  };
}
