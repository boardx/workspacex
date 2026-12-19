import { createHash } from "node:crypto";
import { consultingIoBoard as CIB } from "@repo/contracts";

export class ConsultingIoDomainError extends Error {
  readonly httpStatus: number;

  constructor(
    readonly code: CIB.ConsultingIoErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ConsultingIoDomainError";
    this.httpStatus = mapErrorCodeToStatus(code);
  }
}

function mapErrorCodeToStatus(code: CIB.ConsultingIoErrorCode): number {
  switch (code) {
    case "CONSULTING_NOT_FOUND":
      return 404;
    case "HUMAN_ONLY_AI_FORBIDDEN":
    case "SELF_REVIEW_FORBIDDEN":
    case "CONSULTANT_ACCESS_REVOKED":
      return 403;
    case "BLOCKING_OBJECTION_OPEN":
    case "INVALID_HANDOFF_STATE":
      return 409;
    case "MISSING_SOURCE_STICKIES":
      return 422;
  }
}

export function findTemplateSpec(
  templateId: CIB.ConsultingTemplateId,
): CIB.StandardizedIoTemplateSpec {
  const found = CIB.STANDARD_IO_TEMPLATES.find((t) => t.templateId === templateId);
  if (!found) {
    return CIB.STANDARD_IO_TEMPLATES[0]!;
  }
  return found;
}

export function findSectorBrief(
  sectorCode: CIB.ConsultingSectorCode,
): CIB.SectorBriefSpec {
  return (
    CIB.CONSULTING_SECTOR_CATALOG.find((s) => s.code === sectorCode) ??
    CIB.CONSULTING_SECTOR_CATALOG[0]!
  );
}

/**
 * Computes default spatial coordinates on the 1680x1180 visual board canvas
 * according to the sticky note's I/O swimlane role and index.
 */
export function computeDefaultBoardPosition(
  ioRole: CIB.StickyIoRole,
  indexInLane: number,
): { x: number; y: number } {
  const laneX = ioRole === "input" ? 120 : ioRole === "cocreation" ? 640 : 1160;
  const row = indexInLane % 4;
  const colOffset = Math.floor(indexInLane / 4) * 40;
  return {
    x: Math.min(1520, laneX + colOffset),
    y: Math.min(1040, 140 + row * 220),
  };
}

/**
 * Analyzes spatial topology, evidence lineage, team diversity, non-AI baselines,
 * and 2x2 impact/risk distribution on the Visual Board to assist AI & team decisions.
 */
export function analyzeBoardVisualDecisionSupport(params: {
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
}): CIB.BoardDecisionSummary {
  const { template } = params;
  const stickies = params.stickies.filter((s) => s.templateId === template.templateId);
  const edges = params.edges.filter((e) => e.templateId === template.templateId);
  const stickyById = new Map(stickies.map((s) => [s.id, s]));

  const signals: CIB.BoardDecisionSignal[] = [];

  const inputStickies = stickies.filter(
    (s) => s.ioRole === "input" || s.kind === "fact" || s.kind === "observation",
  );
  const outputStickies = stickies.filter((s) => s.ioRole === "output");

  // 1. Orphan outputs without upstream evidence links on the board
  const orphanOutputs: CIB.ConsultingStickyNote[] = [];
  for (const out of outputStickies) {
    if (out.status === "returned") continue;
    const hasSupportEdge = edges.some(
      (e) =>
        e.toStickyId === out.id &&
        (e.kind === "supports" || e.kind === "derives") &&
        stickyById.has(e.fromStickyId),
    );
    const hasSourceSticky = out.sourceStickyIds.some((srcId) => stickyById.has(srcId));
    if (!hasSupportEdge && !hasSourceSticky) {
      orphanOutputs.push(out);
    }
  }

  if (orphanOutputs.length > 0) {
    signals.push({
      id: `sig-orphan-${template.templateId}`,
      templateId: template.templateId,
      severity: "blocker",
      category: "orphan_output",
      title: {
        zh: `发现 ${orphanOutputs.length} 张无证据连线的悬空输出贴`,
        en: `${orphanOutputs.length} output stickies lack upstream evidence links`,
      },
      detail: {
        zh: "Board 图谱检测到输出结论未连接任何一线事实贴或观察贴，须补齐溯源连线后再签认。",
        en: "Board topology shows output cards without connected fact/observation stickies.",
      },
      relatedStickyIds: orphanOutputs.map((s) => s.id),
    });
  }

  // 2. Unresolved conflicts & blocking objections (overrides high vote counts)
  const unresolvedObjectionStickies = stickies.filter(
    (s) => s.blockingObjection !== null && !s.blockingObjection.resolved,
  );
  const conflictEdges = edges.filter((e) => e.kind === "conflicts");
  const conflictStickyNodes = stickies.filter(
    (s) => s.kind === "conflict" && s.status !== "accepted",
  );
  const openConflictIds = Array.from(
    new Set([
      ...unresolvedObjectionStickies.map((s) => s.id),
      ...conflictStickyNodes.map((s) => s.id),
      ...conflictEdges.flatMap((e) => [e.fromStickyId, e.toStickyId]),
    ]),
  ).filter((id) => stickyById.has(id));

  if (unresolvedObjectionStickies.length > 0 || conflictEdges.length > 0) {
    const highVoteBlocked = unresolvedObjectionStickies.some((s) => s.voteUserIds.length > 0);
    signals.push({
      id: `sig-conflict-${template.templateId}`,
      templateId: template.templateId,
      severity: "blocker",
      category: "unresolved_conflict",
      title: {
        zh: `存在未决冲突或阻断异议（涉及 ${openConflictIds.length} 张贴）`,
        en: `Unresolved board conflicts or blocking objections (${openConflictIds.length} stickies)`,
      },
      detail: {
        zh: highVoteBlocked
          ? "含高票便利贴被挂接阻断异议：按治理规则投票不能替代异议解除，请责任团队先回应。"
          : "Board 上存在虚线冲突关系或未解除阻断异议，需并列核实规则与现场证据。",
        en: highVoteBlocked
          ? "Votes cannot override an open blocking objection; resolve the objection first."
          : "Conflict edges or blocking objections remain open on the board.",
      },
      relatedStickyIds: openConflictIds,
    });
  }

  // 3. Cross-team participation blind spots
  const humanStickies = stickies.filter((s) => s.teamTag !== "ai_candidate");
  const participatingTeams = Array.from(new Set(humanStickies.map((s) => s.teamTag)));
  const missingTeams = template.requiredTeams.filter((t) => !participatingTeams.includes(t));

  if (missingTeams.length > 0) {
    const teamZhMap: Record<CIB.ConsultingTeamTag, string> = {
      frontline: "一线员工",
      client_biz: "业务负责人",
      client_it: "技术与风控",
      consulting: "咨询顾问",
      fde: "驻场工程师",
      ai_candidate: "AI 建议",
    };
    const teamEnMap: Record<CIB.ConsultingTeamTag, string> = {
      frontline: "Frontline",
      client_biz: "Business Lead",
      client_it: "IT & Risk",
      consulting: "Consultant",
      fde: "FDE Engineer",
      ai_candidate: "AI Draft",
    };
    const missingZh = missingTeams.map((t) => teamZhMap[t] ?? t).join("、");
    const missingEn = missingTeams.map((t) => teamEnMap[t] ?? t).join(", ");
    signals.push({
      id: `sig-team-${template.templateId}`,
      templateId: template.templateId,
      severity: "warning",
      category: "team_blind_spot",
      title: {
        zh: `待补充视角：建议邀请 ${missingZh} 贴出本方依据`,
        en: `Missing perspectives: invite ${missingEn} to add notes`,
      },
      detail: {
        zh: "多团队同场贴卡可避免单一视角盲区。",
        en: "Invite missing frontline, IT, or business teams to post evidence stickies.",
      },
      relatedStickyIds: [],
    });
  }

  // 4. Non-AI baseline guardrail check
  const hasNonAiBaseline = stickies.some((s) => s.isNonAiBaseline);
  if ((template.templateId === "TPL-01" || template.templateId === "TPL-03") && !hasNonAiBaseline) {
    signals.push({
      id: `sig-nonai-${template.templateId}`,
      templateId: template.templateId,
      severity: "warning",
      category: "missing_non_ai_baseline",
      title: {
        zh: "尚未放置「非 AI 低成本对照基线」便利贴",
        en: "Missing Non-AI low-cost baseline sticky on the board",
      },
      detail: {
        zh: "AI 原生转型要求先与速查表、别名索引或流程简化同场比较，扣除基础清理收益后再评估模型增量。",
        en: "Benchmark AI proposals against a simple process/rule fix before committing engineering budget.",
      },
      relatedStickyIds: [],
    });
  }

  // 5. 2x2 Quadrant Impact vs Risk synthesis
  const quickWinCandidates = stickies.filter(
    (s) =>
      (s.kind === "idea" || s.kind === "action" || s.kind === "decision") &&
      s.impactScore >= 4 &&
      s.riskScore <= 2,
  );
  const highRiskCandidates = stickies.filter(
    (s) => (s.kind === "idea" || s.kind === "action") && s.riskScore >= 4,
  );
  if (quickWinCandidates.length > 0 || highRiskCandidates.length > 0) {
    signals.push({
      id: `sig-quadrant-${template.templateId}`,
      templateId: template.templateId,
      severity: "ready",
      category: "quadrant_recommendation",
      title: {
        zh: `2×2 矩阵识别：${quickWinCandidates.length} 项高价值低风险候选，${highRiskCandidates.length} 项高风险待隔离`,
        en: `2x2 Matrix: ${quickWinCandidates.length} high-impact/low-risk picks, ${highRiskCandidates.length} high-risk items`,
      },
      detail: {
        zh: "建议优先将左上象限（高价值·低风险）方案收拢进 MVL 输出槽，高风险项移入明确不做清单。",
        en: "Prioritize high-impact/low-risk stickies for MVL output slots; move high-risk items to Not-Doing list.",
      },
      relatedStickyIds: [...quickWinCandidates, ...highRiskCandidates].map((s) => s.id),
    });
  }

  const acceptedSlotKeys = new Set(
    outputStickies
      .filter((s) => s.status === "accepted" && s.slotKey !== null)
      .map((s) => s.slotKey!),
  );
  const completedOutputSlots = template.outputSlots.filter((slot) =>
    acceptedSlotKeys.has(slot.slotKey),
  ).length;

  const hasBlockers = signals.some((s) => s.severity === "blocker");
  let readinessVerdict: "go" | "hold" | "return_for_evidence" = "hold";
  if (orphanOutputs.length > 0 || inputStickies.length === 0) {
    readinessVerdict = "return_for_evidence";
  } else if (!hasBlockers && completedOutputSlots === template.outputSlots.length) {
    readinessVerdict = "go";
  }

  if (!hasBlockers && completedOutputSlots === template.outputSlots.length) {
    signals.unshift({
      id: `sig-ready-${template.templateId}`,
      templateId: template.templateId,
      severity: "ready",
      category: "template_ready",
      title: {
        zh: "本卡 4 项标准化输出已全部签认且零阻断冲突",
        en: "All 4 standardized output slots are signed off with zero blockers",
      },
      detail: {
        zh: "证据链闭环完整，可推进下一张咨询模板或同步至产品白板。",
        en: "Evidence lineage is complete; ready to advance to the next consulting card.",
      },
      relatedStickyIds: outputStickies.map((s) => s.id),
    });
  }

  const nextRecommendation: CIB.BilingualLabel =
    readinessVerdict === "return_for_evidence"
      ? {
          zh: "先在一线/IT 输入泳道补齐事实与观察便利贴，并为悬空输出建立支撑连线。",
          en: "Add frontline/IT input evidence stickies and link any orphan outputs first.",
        }
      : hasBlockers
        ? {
            zh: "优先在 Board 上解除虚线冲突或阻断异议，再提交跨团队验收。",
            en: "Resolve open conflict edges and blocking objections before output sign-off.",
          }
        : completedOutputSlots < template.outputSlots.length
          ? {
              zh: `尚有 ${template.outputSlots.length - completedOutputSlots} 个标准输出槽待生成或跨团队签认。`,
              en: `${template.outputSlots.length - completedOutputSlots} standardized output slots still await drafting or sign-off.`,
            }
          : {
              zh: "当前模板已满足放行条件，可进入下一模板或一键投影到团队白板汇报。",
              en: "Template gates passed; advance to the next card or sync to Whiteboard.",
            };

  return {
    templateId: template.templateId,
    readinessVerdict,
    completedOutputSlots,
    totalOutputSlots: template.outputSlots.length,
    inputEvidenceCount: inputStickies.length,
    openConflictCount: openConflictIds.length,
    orphanOutputCount: orphanOutputs.length,
    hasNonAiBaseline,
    participatingTeams,
    missingTeams,
    signals,
    nextRecommendation,
  };
}

/**
 * Generates traceable AI candidate sticky notes (`teamTag: "ai_candidate"`, `status: "ai_suggested"`)
 * by combining picked input stickies with live Board visual decision signals and sector prohibitions.
 */
export function synthesizeAiCandidateStickies(params: {
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly sectorCode: CIB.ConsultingSectorCode;
  readonly mode: CIB.AiCoCreateMode;
  readonly pickedStickies: readonly CIB.ConsultingStickyNote[];
  readonly existingStickies: readonly CIB.ConsultingStickyNote[];
  readonly decisionSummary: CIB.BoardDecisionSummary;
  readonly actorId: string;
  readonly nowIso: string;
  readonly promptFocus?: string;
}): {
  readonly generatedStickies: CIB.ConsultingStickyNote[];
  readonly generatedEdges: CIB.ConsultingBoardEdge[];
} {
  if (!params.template.aiPermitted) {
    throw new ConsultingIoDomainError(
      "HUMAN_ONLY_AI_FORBIDDEN",
      "AI co-creation is strictly disabled during zero-aid client takeover and blind drills.",
    );
  }
  if (params.pickedStickies.length === 0) {
    throw new ConsultingIoDomainError(
      "MISSING_SOURCE_STICKIES",
      "Pick at least one input or evidence sticky on the board before running AI co-creation.",
    );
  }

  const sector = findSectorBrief(params.sectorCode);
  const sourceIds = params.pickedStickies.map((s) => s.id);
  const sourceDigest = createHash("sha256")
    .update(`${params.template.templateId}:${params.mode}:${sourceIds.join(",")}:${params.nowIso}`)
    .digest("hex")
    .slice(0, 8);
  const sourceTitles = params.pickedStickies.map((s) => `「${s.title}」`).join(" + ");
  const focusClause = params.promptFocus ? `（聚焦：${params.promptFocus}）` : "";

  const generatedStickies: CIB.ConsultingStickyNote[] = [];
  const generatedEdges: CIB.ConsultingBoardEdge[] = [];

  if (params.mode === "draft_standardized_outputs") {
    // Fill up to 2 currently unfilled standardized output slots with traceable AI candidate drafts
    const filledSlots = new Set(
      params.existingStickies
        .filter((s) => s.templateId === params.template.templateId && s.ioRole === "output" && s.slotKey)
        .map((s) => s.slotKey!),
    );
    const targetSlots = params.template.outputSlots
      .filter((slot) => !filledSlots.has(slot.slotKey))
      .slice(0, 2);
    const slotsToDraft =
      targetSlots.length > 0 ? targetSlots : [params.template.outputSlots[0]!];

    slotsToDraft.forEach((slot, idx) => {
      const stickyId = `stk_ai_${sourceDigest}_${idx + 1}`;
      const isBaselineSlot = slot.slotKey.includes("non_ai") || slot.slotKey.includes("three_way");
      const pos = computeDefaultBoardPosition("output", params.existingStickies.length + idx);
      generatedStickies.push({
        id: stickyId,
        templateId: params.template.templateId,
        ioRole: "output",
        slotKey: slot.slotKey,
        kind: "decision",
        teamTag: "ai_candidate",
        boundary: "joint_project_room",
        title: `[AI 候选] ${slot.label.zh}`,
        body: `依据 Board 已拾取贴 ${sourceTitles}${focusClause} 起草：\n1. 验收准则：${slot.acceptanceRule.zh}；\n2. 行业硬禁令围栏：${sector.hardProhibitions.zh}；\n3. 待 ${slot.ownerTeam} 团队改写确认后移交 ${slot.reviewerTeam} 独立签认。`,
        authorId: params.actorId,
        authorName: "AI Co-Creation Copilot",
        impactScore: 4,
        riskScore: 2,
        isNonAiBaseline: isBaselineSlot,
        sourceStickyIds: sourceIds,
        voteUserIds: [],
        blockingObjection: null,
        status: "ai_suggested",
        handoffToTeam: slot.ownerTeam,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: pos.x,
        y: pos.y,
        updatedAt: params.nowIso,
      });

      for (const src of params.pickedStickies) {
        generatedEdges.push({
          id: `edg_ai_${stickyId}_${src.id}`,
          templateId: params.template.templateId,
          fromStickyId: src.id,
          toStickyId: stickyId,
          kind: "derives",
        });
      }
    });
  } else if (params.mode === "detect_conflicts_and_gaps") {
    const stickyId = `stk_ai_conf_${sourceDigest}`;
    const pos = computeDefaultBoardPosition("cocreation", params.existingStickies.length);
    const missingTeamHint =
      params.decisionSummary.missingTeams.length > 0
        ? `当前 Board 缺少 ${params.decisionSummary.missingTeams.join("/")} 团队证据贴；`
        : "多团队贴已就位；";
    generatedStickies.push({
      id: stickyId,
      templateId: params.template.templateId,
      ioRole: "cocreation",
      slotKey: null,
      kind: "conflict",
      teamTag: "ai_candidate",
      boundary: "joint_project_room",
      title: `[AI 冲突诊断] 规则与现场边界张力`,
      body: `交叉比对 ${sourceTitles}${focusClause}：\n• 潜在冲突点：静态条款/账面口径与现场实时状态不一致时，须保留双源并交授权人核实；\n• Board 盲区提示：${missingTeamHint}\n• 行业红线核查：${sector.hardProhibitions.zh}。`,
      authorId: params.actorId,
      authorName: "AI Co-Creation Copilot",
      impactScore: 4,
      riskScore: 4,
      isNonAiBaseline: false,
      sourceStickyIds: sourceIds,
      voteUserIds: [],
      blockingObjection: null,
      status: "ai_suggested",
      handoffToTeam: "fde",
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: pos.x,
      y: pos.y,
      updatedAt: params.nowIso,
    });

    for (const src of params.pickedStickies) {
      generatedEdges.push({
        id: `edg_conf_${stickyId}_${src.id}`,
        templateId: params.template.templateId,
        fromStickyId: src.id,
        toStickyId: stickyId,
        kind: "conflicts",
      });
    }
  } else {
    const stickyId = `stk_ai_ce_${sourceDigest}`;
    const pos = computeDefaultBoardPosition("cocreation", params.existingStickies.length + 1);
    generatedStickies.push({
      id: stickyId,
      templateId: params.template.templateId,
      ioRole: "cocreation",
      slotKey: null,
      kind: "idea",
      teamTag: "ai_candidate",
      boundary: "joint_project_room",
      title: `[AI 反例与非 AI 基线质询]`,
      body: `针对 ${sourceTitles}${focusClause} 提出反证演练：\n1. 非 AI 对照：若仅用一张标准化速查表/规则过滤，能否低成本消解 70% 常例？\n2. 极端反例：当主管离岗且系统断联时，替补岗能否在 5 分钟内无提示切回人工？`,
      authorId: params.actorId,
      authorName: "AI Co-Creation Copilot",
      impactScore: 5,
      riskScore: 2,
      isNonAiBaseline: true,
      sourceStickyIds: sourceIds,
      voteUserIds: [],
      blockingObjection: null,
      status: "ai_suggested",
      handoffToTeam: "consulting",
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: pos.x,
      y: pos.y,
      updatedAt: params.nowIso,
    });

    for (const src of params.pickedStickies) {
      generatedEdges.push({
        id: `edg_sup_${stickyId}_${src.id}`,
        templateId: params.template.templateId,
        fromStickyId: src.id,
        toStickyId: stickyId,
        kind: "supports",
      });
    }
  }

  return { generatedStickies, generatedEdges };
}

/**
 * Builds concise, standardized starter input stickies tailored to the selected industry pack
 * so teams can immediately experience sticky-note co-creation and Board visual decision support.
 */
export function buildStarterConsultingStickies(params: {
  readonly sectorCode: CIB.ConsultingSectorCode;
  readonly actorId: string;
  readonly nowIso: string;
}): {
  readonly stickies: CIB.ConsultingStickyNote[];
  readonly edges: CIB.ConsultingBoardEdge[];
} {
  const sector = findSectorBrief(params.sectorCode);

  if (params.sectorCode === "S01") {
    const s1: CIB.ConsultingStickyNote = {
      id: "stk_seed_p7",
      templateId: "TPL-01",
      ioRole: "input",
      slotKey: "in_pain_fact",
      kind: "fact",
      teamTag: "frontline",
      boundary: "joint_project_room",
      title: "渠道条款 P7 与柜台等待 18 分钟",
      body: "金卡客人申请延迟退房，渠道海报写最晚 16:00，前台反复致电核实导致柜台等待中位数达 18 分钟。",
      authorId: params.actorId,
      authorName: "Frontline Reception",
      impactScore: 5,
      riskScore: 2,
      isNonAiBaseline: false,
      sourceStickyIds: [],
      voteUserIds: [],
      blockingObjection: null,
      status: "draft",
      handoffToTeam: null,
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: 120,
      y: 150,
      updatedAt: params.nowIso,
    };
    const s2: CIB.ConsultingStickyNote = {
      id: "stk_seed_r3",
      templateId: "TPL-01",
      ioRole: "input",
      slotKey: "in_data_scope",
      kind: "observation",
      teamTag: "client_it",
      boundary: "joint_project_room",
      title: "当日房态 R3 上限 14:00 且只读边界",
      body: "门店当日房态紧张仅允许延退至 14:00；IT 限定仅开放等级/门店/日期/房态快照只读，禁止改房态或自动对客发消息。",
      authorId: params.actorId,
      authorName: "Hotel System IT",
      impactScore: 4,
      riskScore: 3,
      isNonAiBaseline: false,
      sourceStickyIds: [],
      voteUserIds: [],
      blockingObjection: null,
      status: "draft",
      handoffToTeam: null,
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: 120,
      y: 390,
      updatedAt: params.nowIso,
    };
    const s3: CIB.ConsultingStickyNote = {
      id: "stk_seed_nonai",
      templateId: "TPL-01",
      ioRole: "cocreation",
      slotKey: null,
      kind: "idea",
      teamTag: "consulting",
      boundary: "joint_project_room",
      title: "非 AI 基线：柜台双源纸质速查卡 + 5 分钟副理回告",
      body: "先保留柜台权益速查表作为人工对照基线；值班经理巡楼离岗时由授权副理接手，5 分钟内先回告核实进展。",
      authorId: params.actorId,
      authorName: "Lead Consultant",
      impactScore: 4,
      riskScore: 1,
      isNonAiBaseline: true,
      sourceStickyIds: ["stk_seed_p7", "stk_seed_r3"],
      voteUserIds: [],
      blockingObjection: null,
      status: "draft",
      handoffToTeam: null,
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: 640,
      y: 260,
      updatedAt: params.nowIso,
    };
    const edges: CIB.ConsultingBoardEdge[] = [
      {
        id: "edg_seed_conflict_p7_r3",
        templateId: "TPL-01",
        fromStickyId: "stk_seed_p7",
        toStickyId: "stk_seed_r3",
        kind: "conflicts",
      },
      {
        id: "edg_seed_sup_1",
        templateId: "TPL-01",
        fromStickyId: "stk_seed_p7",
        toStickyId: "stk_seed_nonai",
        kind: "supports",
      },
    ];
    return { stickies: [s1, s2, s3], edges };
  }

  const f1: CIB.ConsultingStickyNote = {
    id: `stk_seed_${params.sectorCode.toLowerCase()}_1`,
    templateId: "TPL-01",
    ioRole: "input",
    slotKey: "in_pain_fact",
    kind: "fact",
    teamTag: "frontline",
    boundary: "joint_project_room",
    title: `${sector.name.zh} · 一线现场痛点事实`,
    body: `典型场景：${sector.scenario.zh}。一线在跨版本/跨班次核对时存在等待与返工损耗。`,
    authorId: params.actorId,
    authorName: "Frontline Team",
    impactScore: 5,
    riskScore: 2,
    isNonAiBaseline: false,
    sourceStickyIds: [],
    voteUserIds: [],
    blockingObjection: null,
    status: "draft",
    handoffToTeam: null,
    submittedByUserId: null,
    decidedByUserId: null,
    decisionReason: null,
    x: 120,
    y: 160,
    updatedAt: params.nowIso,
  };
  const f2: CIB.ConsultingStickyNote = {
    id: `stk_seed_${params.sectorCode.toLowerCase()}_2`,
    templateId: "TPL-01",
    ioRole: "input",
    slotKey: "in_data_scope",
    kind: "observation",
    teamTag: "client_it",
    boundary: "joint_project_room",
    title: `${sector.code} 数据只读范围与行业红线`,
    body: `行业硬约束：${sector.hardProhibitions.zh}。仅开放脱敏只读快照参与共创与验证。`,
    authorId: params.actorId,
    authorName: "Client IT & Data",
    impactScore: 4,
    riskScore: 3,
    isNonAiBaseline: false,
    sourceStickyIds: [],
    voteUserIds: [],
    blockingObjection: null,
    status: "draft",
    handoffToTeam: null,
    submittedByUserId: null,
    decidedByUserId: null,
    decisionReason: null,
    x: 120,
    y: 400,
    updatedAt: params.nowIso,
  };

  return { stickies: [f1, f2], edges: [] };
}

/**
 * Projects consulting sticky notes and board edges into spatial coordinates
 * suitable for synchronizing onto a WorkspaceX Whiteboard canvas.
 */
export function computeWhiteboardProjectionSummary(params: {
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
  readonly templateId?: CIB.ConsultingTemplateId;
}): {
  readonly projectedStickyCount: number;
  readonly projectedConnectorCount: number;
} {
  const targetStickies = params.templateId
    ? params.stickies.filter((s) => s.templateId === params.templateId)
    : params.stickies;
  const stickyIds = new Set(targetStickies.map((s) => s.id));
  const targetEdges = params.edges.filter(
    (e) => stickyIds.has(e.fromStickyId) && stickyIds.has(e.toStickyId),
  );
  return {
    projectedStickyCount: targetStickies.length,
    projectedConnectorCount: targetEdges.length,
  };
}
