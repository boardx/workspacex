import * as CIB from "@repo/contracts/consulting-io-board";
import type { z } from "zod";
import { ApiError } from "./api-client";
import {
  DEMO_DINING_PROJECT_ID,
  DEMO_TRADE_PROJECT_ID,
  buildAgileDiningSmeSeed,
  buildLargeTradeGroupSeed,
} from "./consulting-big4-sandboxes";
import { redactConsultingPii } from "./consulting-privacy-guard";

export const DEMO_CONSULTING_PROJECT_ID = "demo-hotel-h17";
export const DEMO_MFG_PROJECT_ID = "demo-mfg-s03";
export const DEMO_RETAIL_PROJECT_ID = "demo-retail-s04";
export { DEMO_TRADE_PROJECT_ID, DEMO_DINING_PROJECT_ID };

export const DEMO_INDUSTRY_PROJECTS = [
  {
    id: DEMO_CONSULTING_PROJECT_ID,
    sectorCode: "S01" as const,
    name: { zh: "酒店住宿 · 金卡延退协同", en: "Hospitality · Late-Checkout" },
    title: {
      zh: "云屿旅宿湖滨店 H17 · 金卡延退 AI 原生转型样板间",
      en: "Cloud Isle Hotel H17 · Gold Late-Checkout Transformation",
    },
    clientName: "云屿旅宿集团 · 湖滨旗舰店",
  },
  {
    id: DEMO_MFG_PROJECT_ID,
    sectorCode: "S03" as const,
    name: { zh: "包装机械制造 · 备件查档", en: "Manufacturing · BOM Spare Parts" },
    title: {
      zh: "华峰包装机械 · 售后备件多版次 BOM 消歧试点",
      en: "Huafeng Packaging Machinery · Multi-Revision BOM Disambiguation",
    },
    clientName: "华峰智能包装设备有限公司 · 售后部",
  },
  {
    id: DEMO_RETAIL_PROJECT_ID,
    sectorCode: "S04" as const,
    name: { zh: "实体零售 · 门店自提核物", en: "Retail · Store Pickup Stock Check" },
    title: {
      zh: "星辰优品零售 · 门店自提三账核物防空跑试点",
      en: "Starlight Retail · 3-Ledger Store Pickup Verification",
    },
    clientName: "星辰优品全国门店运营中心",
  },
  {
    id: DEMO_TRADE_PROJECT_ID,
    sectorCode: "S05" as const,
    name: {
      zh: "大型国企外贸(4,800人) · 双语装箱单证",
      en: "Large Trade Group (4,800) · Customs Docs",
    },
    title: {
      zh: "远洋智贸集团（4,800人）· 双语分批装箱单证与合规清关 AI 转型",
      en: "OceanSmart Trade Group (4,800) · Bilingual Customs Docs AI Transformation",
    },
    clientName: "远洋智贸集团 · 国际单证与风控合规部",
  },
  {
    id: DEMO_DINING_PROJECT_ID,
    sectorCode: "S06" as const,
    name: {
      zh: "成长型连锁餐饮(280人) · 午市备餐减损",
      en: "Chain Dining SME (280) · Lunch Prep Waste",
    },
    title: {
      zh: "鲜禾小馆（280人/22店）· 午市备餐损耗与团餐插单 AI 协同试点",
      en: "FreshGrain Bistro (280 / 22 Stores) · Lunch Prep & Catering AI Pilot",
    },
    clientName: "鲜禾小馆餐饮管理有限公司 · 门店运营部",
  },
] as const;

const LOCAL_CUSTOM_PROJECTS_KEY = "wsx.consulting.customProjects.v1";

export interface LocalCustomConsultingProjectMeta {
  readonly id: string;
  readonly title: string;
  readonly clientName: string;
  readonly sectorCode: CIB.ConsultingSectorCode;
  readonly scopePreset: CIB.ConsultingScopePreset;
  readonly createdAt: string;
}

export function listLocalCustomConsultingProjects(): LocalCustomConsultingProjectMeta[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_CUSTOM_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalCustomConsultingProjectMeta[]) : [];
  } catch {
    return [];
  }
}

export function createLocalCustomConsultingProject(input: {
  readonly title: string;
  readonly clientName: string;
  readonly sectorCode: CIB.ConsultingSectorCode;
  readonly scopePreset: CIB.ConsultingScopePreset;
}): LocalCustomConsultingProjectMeta {
  const created: LocalCustomConsultingProjectMeta = {
    id: `local-cons-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim(),
    clientName: input.clientName.trim() || "Enterprise Client",
    sectorCode: input.sectorCode,
    scopePreset: input.scopePreset,
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      const existing = listLocalCustomConsultingProjects();
      window.localStorage.setItem(
        LOCAL_CUSTOM_PROJECTS_KEY,
        JSON.stringify([created, ...existing]),
      );
    } catch {
      // Ignore storage quota errors.
    }
  }
  return created;
}

export function isDemoConsultingProject(projectId: string): boolean {
  return (
    projectId.startsWith("local-cons-") ||
    DEMO_INDUSTRY_PROJECTS.some((item) => item.id === projectId)
  );
}

const PERSONA_ACTORS: Record<
  CIB.ConsultingTeamTag,
  { readonly userId: string; readonly name: string }
> = {
  frontline: { userId: "demo-user-frontline", name: "Frontline Reception Lead" },
  client_biz: { userId: "demo-user-client-biz", name: "Hotel Duty Sponsor" },
  client_it: { userId: "demo-user-client-it", name: "Hotel PMS & QA Lead" },
  consulting: { userId: "demo-user-consulting", name: "Transformation Partner" },
  fde: { userId: "demo-user-fde", name: "Forward-Deployed Engineer" },
  ai_candidate: { userId: "demo-user-ai", name: "AI Co-Creation Copilot" },
};

export function recomputeDemoDecisionSummaries(
  stickies: readonly CIB.ConsultingStickyNote[],
  edges: readonly CIB.ConsultingBoardEdge[],
): CIB.BoardDecisionSummary[] {
  return CIB.STANDARD_IO_TEMPLATES.map((tpl) => {
    const tplStickies = stickies.filter((s) => s.templateId === tpl.templateId);
    const tplEdges = edges.filter((e) => e.templateId === tpl.templateId);

    const inputStickies = tplStickies.filter((s) => s.ioRole === "input");
    const outputStickies = tplStickies.filter(
      (s) => s.ioRole === "output" && s.status !== "returned",
    );

    const completedSlots = new Set(
      outputStickies
        .filter((s) => s.status === "accepted" && s.slotKey !== null)
        .map((s) => s.slotKey as string),
    );

    const orphanStickies = outputStickies.filter((out) => {
      const hasEvidenceEdge = tplEdges.some(
        (e) =>
          e.toStickyId === out.id &&
          (e.kind === "supports" || e.kind === "derives"),
      );
      return out.sourceStickyIds.length === 0 && !hasEvidenceEdge;
    });

    const conflictStickies = tplStickies.filter((s) => {
      const hasOpenObj =
        s.blockingObjection !== null && !s.blockingObjection.resolved;
      const hasConflictEdge = tplEdges.some(
        (e) =>
          e.kind === "conflicts" &&
          (e.fromStickyId === s.id || e.toStickyId === s.id),
      );
      return (
        hasOpenObj ||
        (s.kind === "conflict" && s.status !== "accepted") ||
        hasConflictEdge
      );
    });

    const participatingTeams = Array.from(
      new Set(
        tplStickies
          .map((s) => s.teamTag)
          .filter((t): t is CIB.ConsultingTeamTag => t !== "ai_candidate"),
      ),
    );
    const missingTeams = tpl.requiredTeams.filter(
      (req) => !participatingTeams.includes(req),
    );
    const hasNonAiBaseline = tplStickies.some((s) => s.isNonAiBaseline);

    const signals: CIB.BoardDecisionSignal[] = [];

    if (conflictStickies.length > 0) {
      signals.push({
        id: `sig-conflict-${tpl.templateId}`,
        templateId: tpl.templateId,
        category: "unresolved_conflict",
        severity: "blocker",
        title: {
          zh: `存在 ${conflictStickies.length} 处未决冲突或阻断异议（压制高票通过）`,
          en: `${conflictStickies.length} unresolved conflict(s) or blocking objection(s) freeze sign-off`,
        },
        detail: {
          zh: "高票不能覆盖未决阻断异议，请先补充替补方案或消解冲突连线。",
          en: "High vote counts cannot override open blocking objections or conflict links.",
        },
        relatedStickyIds: conflictStickies.map((s) => s.id),
      });
    }

    if (orphanStickies.length > 0) {
      signals.push({
        id: `sig-orphan-${tpl.templateId}`,
        templateId: tpl.templateId,
        category: "orphan_output",
        severity: "blocker",
        title: {
          zh: `${orphanStickies.length} 张标准输出贴缺少上游现场证据连线`,
          en: `${orphanStickies.length} output sticky note(s) lack upstream evidence links`,
        },
        detail: {
          zh: "请在 Board 上将现场事实/观察输入贴连线支撑至该输出贴。",
          en: "Link at least one upstream Fact or Observation input sticky via a support edge.",
        },
        relatedStickyIds: orphanStickies.map((s) => s.id),
      });
    }

    if (!hasNonAiBaseline && (tpl.templateId === "TPL-01" || tpl.templateId === "TPL-03")) {
      signals.push({
        id: `sig-nonai-${tpl.templateId}`,
        templateId: tpl.templateId,
        category: "missing_non_ai_baseline",
        severity: "warning",
        title: {
          zh: "尚未贴出「非 AI 低成本流程简化基线」对照卡",
          en: "Missing Non-AI Low-Cost Process Simplification Baseline",
        },
        detail: {
          zh: "严禁在未对比一页纸速查表/规则简化的情况下直接上马模型。",
          en: "Compare against a zero-LLM cheat sheet or process simplification before approving AI.",
        },
        relatedStickyIds: [],
      });
    }

    if (missingTeams.length > 0) {
      const teamZhMap: Record<CIB.ConsultingTeamTag, string> = {
        frontline: "一线员工",
        client_biz: "业务负责人",
        client_it: "技术与风控",
        consulting: "咨询顾问",
        fde: "驻场工程师",
        ai_candidate: "AI 建议",
      };
      const missingZh = missingTeams.map((t) => teamZhMap[t] ?? t).join("、");
      signals.push({
        id: `sig-teams-${tpl.templateId}`,
        templateId: tpl.templateId,
        category: "team_blind_spot",
        severity: "warning",
        title: {
          zh: `待补充视角：建议邀请 ${missingZh} 贴出本方依据`,
          en: `Missing perspectives: ${missingTeams.length} team(s) not yet represented`,
        },
        detail: {
          zh: `建议邀请 ${missingZh} 补充一线事实或风控边界贴。`,
          en: `Invite missing team leads to post ground-truth or guardrail stickies.`,
        },
        relatedStickyIds: [],
      });
    }

    const readinessVerdict: CIB.BoardDecisionSummary["readinessVerdict"] =
      conflictStickies.length > 0 || orphanStickies.length > 0
        ? "return_for_evidence"
        : completedSlots.size >= tpl.outputSlots.length &&
            inputStickies.length >= tpl.inputSlots.length
          ? "go"
          : "hold";

    if (readinessVerdict === "go") {
      signals.push({
        id: `sig-ready-${tpl.templateId}`,
        templateId: tpl.templateId,
        category: "template_ready",
        severity: "ready",
        title: {
          zh: "4 项标准输出均已闭环签认，具备推进条件",
          en: "All 4 standardized outputs signed with verified evidence",
        },
        detail: {
          zh: "证据链、冲突消解与非 AI 基线对照均已齐备。",
          en: "Evidence links, conflict resolution, and non-AI baseline verified.",
        },
        relatedStickyIds: outputStickies.map((s) => s.id),
      });
    }

    const nextRecommendation: CIB.BilingualLabel =
      readinessVerdict === "return_for_evidence"
        ? {
            zh: "退回补证：请先消解未决冲突/阻断异议，并为孤证输出补齐现场证据连线。",
            en: "Return for Evidence: Resolve open conflicts/objections and link upstream evidence to orphan outputs.",
          }
        : readinessVerdict === "go"
          ? {
              zh: "准予放行：本卡 4 项标准输出均已跨团队独立签认，可进入下一张 I/O 模板。",
              en: "Go: All 4 standardized outputs independently signed. Ready for the next I/O card.",
            }
          : {
              zh: `有条件保持（已签认 ${completedSlots.size}/${tpl.outputSlots.length}）：补齐剩余标准输出槽与跨团队核验后放行。`,
              en: `Hold with Conditions (${completedSlots.size}/${tpl.outputSlots.length} signed): Complete remaining output slots and cross-team review.`,
            };

    return {
      templateId: tpl.templateId,
      readinessVerdict,
      completedOutputSlots: completedSlots.size,
      totalOutputSlots: tpl.outputSlots.length,
      inputEvidenceCount: inputStickies.length,
      openConflictCount: conflictStickies.length,
      orphanOutputCount: orphanStickies.length,
      hasNonAiBaseline,
      participatingTeams,
      missingTeams,
      signals,
      nextRecommendation,
    };
  });
}

export function buildInitialDemoWorkbench(
  projectId: string = DEMO_CONSULTING_PROJECT_ID,
): CIB.ConsultingIoBoardReadModel {
  if (projectId.startsWith("local-cons-")) {
    const custom = listLocalCustomConsultingProjects().find(
      (item) => item.id === projectId,
    );
    const base = buildInitialDemoWorkbench(DEMO_CONSULTING_PROJECT_ID);
    const sector =
      CIB.CONSULTING_SECTOR_CATALOG.find(
        (s) => s.code === (custom?.sectorCode ?? "S00"),
      ) ?? CIB.CONSULTING_SECTOR_CATALOG[0]!;
    return {
      ...base,
      projectId,
      title: custom?.title ?? "AI 转型咨询项目",
      clientName: custom?.clientName ?? "Enterprise Client",
      sectorCode: sector.code,
      scopePreset: custom?.scopePreset ?? "full_transformation",
    };
  }
  if (projectId === DEMO_MFG_PROJECT_ID) {
    const mfgStickies: CIB.ConsultingStickyNote[] = [
      {
        id: "mfg-stk-fact-1",
        templateId: "TPL-01",
        ioRole: "input",
        slotKey: "in_pain_fact",
        kind: "fact",
        teamTag: "frontline",
        boundary: "joint_project_room",
        title: "客户报修口语「热封切刀」对应 3 个机型版次，错发率 14%",
        body: "一线售后每周需翻 6 份历史 PDF 图纸核对轴径与螺距，单次查档平均耗时 26 分钟，发错件导致客户产线停机索赔。",
        authorId: "demo-user-frontline",
        authorName: "After-Sales Engineer",
        impactScore: 5,
        riskScore: 2,
        isNonAiBaseline: false,
        sourceStickyIds: [],
        voteUserIds: ["demo-user-frontline", "demo-user-client-biz"],
        blockingObjection: null,
        status: "accepted",
        handoffToTeam: null,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: 120,
        y: 160,
        updatedAt: "2026-12-19T09:00:00.000Z",
      },
      {
        id: "mfg-stk-fence-1",
        templateId: "TPL-01",
        ioRole: "input",
        slotKey: "in_data_scope",
        kind: "conflict",
        teamTag: "client_it",
        boundary: "joint_project_room",
        title: "BOM 主数据绝对禁写红线：禁止 AI 承诺兼容或直接下发备件单",
        body: "PLM 仅开放只读 BOM 索引与停用版次红标；同名异型件必须由高级售后工程师复核图号后方可报价。",
        authorId: "demo-user-client-it",
        authorName: "PLM & Quality Lead",
        impactScore: 5,
        riskScore: 4,
        isNonAiBaseline: false,
        sourceStickyIds: [],
        voteUserIds: ["demo-user-client-it", "demo-user-consulting"],
        blockingObjection: {
          reason: "2019 年前老机型纸质图纸尚未完成版次红标录入，需在输出④明确人工兜底",
          raisedByUserId: "demo-user-client-it",
          raisedByTeam: "client_it",
          resolved: false,
          resolutionNote: null,
        },
        status: "draft",
        handoffToTeam: null,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: 120,
        y: 340,
        updatedAt: "2026-12-19T09:05:00.000Z",
      },
      {
        id: "mfg-stk-nonai-1",
        templateId: "TPL-01",
        ioRole: "output",
        slotKey: "out_non_ai_option",
        kind: "decision",
        teamTag: "consulting",
        boundary: "joint_project_room",
        title: "非 AI 低成本基线：Top-50 俗称-图号速查表 + 停用版次红标清单",
        body: "零模型投入即可覆盖 72% 高频备件查询，将常规查档从 26 分钟压至 9 分钟；AI 仅负责长尾多版次消歧。",
        authorId: "demo-user-consulting",
        authorName: "Transformation Partner",
        impactScore: 4,
        riskScore: 1,
        isNonAiBaseline: true,
        sourceStickyIds: ["mfg-stk-fact-1"],
        voteUserIds: ["demo-user-client-biz", "demo-user-frontline"],
        blockingObjection: null,
        status: "accepted",
        handoffToTeam: "client_biz",
        submittedByUserId: "demo-user-consulting",
        decidedByUserId: "demo-user-client-biz",
        decisionReason: "售后主管已抽查 30 单验证有效",
        x: 920,
        y: 160,
        updatedAt: "2026-12-19T09:10:00.000Z",
      },
      {
        id: "mfg-stk-out-2",
        templateId: "TPL-01",
        ioRole: "output",
        slotKey: "out_metric_pair",
        kind: "decision",
        teamTag: "consulting",
        boundary: "joint_project_room",
        title: "成对目标口径：备件图号核对 <= 5 分钟，错发件停机事故 = 0 起",
        body: "统计基数：全部跨版次售后备件工单，按周与非 AI 速查表做对照复盘。",
        authorId: "demo-user-consulting",
        authorName: "Transformation Partner",
        impactScore: 5,
        riskScore: 2,
        isNonAiBaseline: false,
        sourceStickyIds: ["mfg-stk-fact-1"],
        voteUserIds: ["demo-user-consulting", "demo-user-client-biz"],
        blockingObjection: null,
        status: "team_handoff",
        handoffToTeam: "client_biz",
        submittedByUserId: "demo-user-consulting",
        decidedByUserId: null,
        decisionReason: null,
        x: 920,
        y: 340,
        updatedAt: "2026-12-19T09:12:00.000Z",
      },
    ];
    const mfgEdges: CIB.ConsultingBoardEdge[] = [
      {
        id: "mfg-edge-1",
        templateId: "TPL-01",
        fromStickyId: "mfg-stk-fact-1",
        toStickyId: "mfg-stk-nonai-1",
        kind: "supports",
      },
      {
        id: "mfg-edge-2",
        templateId: "TPL-01",
        fromStickyId: "mfg-stk-fact-1",
        toStickyId: "mfg-stk-out-2",
        kind: "supports",
      },
    ];
    return CIB.ConsultingIoBoardReadModel.parse({
      projectId: DEMO_MFG_PROJECT_ID,
      title: "华峰包装机械 · 售后备件多版次 BOM 消歧试点",
      clientName: "华峰智能包装设备有限公司 · 售后部",
      sectorCode: "S03",
      scopePreset: "full_transformation",
      activeBoundary: "joint_project_room",
      activeTemplateId: "TPL-01",
      activeLens: "io_swimlane",
      consultantRevoked: false,
      linkedWhiteboardId: null,
      lastSyncedAt: null,
      templates: [...CIB.STANDARD_IO_TEMPLATES],
      stickies: mfgStickies,
      edges: mfgEdges,
      decisionSummaries: recomputeDemoDecisionSummaries(mfgStickies, mfgEdges),
    });
  }

  if (projectId === DEMO_TRADE_PROJECT_ID) {
    const { stickies: tradeStickies, edges: tradeEdges } =
      buildLargeTradeGroupSeed();
    return CIB.ConsultingIoBoardReadModel.parse({
      projectId: DEMO_TRADE_PROJECT_ID,
      title: "远洋智贸集团（4,800人）· 双语分批装箱单证与合规清关 AI 转型",
      clientName: "远洋智贸集团 · 国际单证与风控合规部（4,800人）",
      sectorCode: "S05",
      scopePreset: "full_transformation",
      activeBoundary: "joint_project_room",
      activeTemplateId: "TPL-01",
      activeLens: "io_swimlane",
      consultantRevoked: false,
      linkedWhiteboardId: null,
      lastSyncedAt: null,
      templates: [...CIB.STANDARD_IO_TEMPLATES],
      stickies: tradeStickies,
      edges: tradeEdges,
      decisionSummaries: recomputeDemoDecisionSummaries(
        tradeStickies,
        tradeEdges,
      ),
    });
  }

  if (projectId === DEMO_DINING_PROJECT_ID) {
    const { stickies: diningStickies, edges: diningEdges } =
      buildAgileDiningSmeSeed();
    return CIB.ConsultingIoBoardReadModel.parse({
      projectId: DEMO_DINING_PROJECT_ID,
      title: "鲜禾小馆（280人/22店）· 午市备餐损耗与团餐插单 AI 协同试点",
      clientName: "鲜禾小馆餐饮管理有限公司 · 门店运营部（280人）",
      sectorCode: "S06",
      scopePreset: "full_transformation",
      activeBoundary: "joint_project_room",
      activeTemplateId: "TPL-01",
      activeLens: "io_swimlane",
      consultantRevoked: false,
      linkedWhiteboardId: null,
      lastSyncedAt: null,
      templates: [...CIB.STANDARD_IO_TEMPLATES],
      stickies: diningStickies,
      edges: diningEdges,
      decisionSummaries: recomputeDemoDecisionSummaries(
        diningStickies,
        diningEdges,
      ),
    });
  }

  if (projectId === DEMO_RETAIL_PROJECT_ID) {
    const retailStickies: CIB.ConsultingStickyNote[] = [
      {
        id: "ret-stk-fact-1",
        templateId: "TPL-01",
        ioRole: "input",
        slotKey: "in_pain_fact",
        kind: "fact",
        teamTag: "frontline",
        boundary: "joint_project_room",
        title: "ERP 显示库存 2 件实为陈列样机，顾客到店扑空引发客诉",
        body: "周末高峰门店自提单中 11% 因账面库存、锁定单与展示品未区分导致空跑，店员手工核仓平均耗时 14 分钟。",
        authorId: "demo-user-frontline",
        authorName: "Store Operations Lead",
        impactScore: 5,
        riskScore: 2,
        isNonAiBaseline: false,
        sourceStickyIds: [],
        voteUserIds: ["demo-user-frontline", "demo-user-client-biz"],
        blockingObjection: null,
        status: "accepted",
        handoffToTeam: null,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: 120,
        y: 160,
        updatedAt: "2026-12-19T09:00:00.000Z",
      },
      {
        id: "ret-stk-fence-1",
        templateId: "TPL-01",
        ioRole: "input",
        slotKey: "in_data_scope",
        kind: "conflict",
        teamTag: "client_it",
        boundary: "joint_project_room",
        title: "库存与外发绝对禁写红线：禁止 AI 自动锁库或向顾客发可取通知",
        body: "ERP 仅开放只读三账快照；必须经门店员工物理复核货架并点击确认后，方可向顾客发送取货短信。",
        authorId: "demo-user-client-it",
        authorName: "Retail ERP Lead",
        impactScore: 4,
        riskScore: 4,
        isNonAiBaseline: false,
        sourceStickyIds: [],
        voteUserIds: ["demo-user-client-it", "demo-user-consulting"],
        blockingObjection: null,
        status: "draft",
        handoffToTeam: null,
        submittedByUserId: null,
        decidedByUserId: null,
        decisionReason: null,
        x: 120,
        y: 340,
        updatedAt: "2026-12-19T09:05:00.000Z",
      },
      {
        id: "ret-stk-nonai-1",
        templateId: "TPL-01",
        ioRole: "output",
        slotKey: "out_non_ai_option",
        kind: "decision",
        teamTag: "consulting",
        boundary: "joint_project_room",
        title: "非 AI 低成本基线：陈列样机物理红标 + 15 分钟人工核物回告 SLA",
        body: "仅靠贴物理不可售标签即可把空跑率从 11% 降至 3.5%，作为评估 AI 三账核物草稿净增量的硬基准。",
        authorId: "demo-user-consulting",
        authorName: "Transformation Partner",
        impactScore: 4,
        riskScore: 1,
        isNonAiBaseline: true,
        sourceStickyIds: ["ret-stk-fact-1"],
        voteUserIds: ["demo-user-client-biz", "demo-user-frontline"],
        blockingObjection: null,
        status: "accepted",
        handoffToTeam: "client_biz",
        submittedByUserId: "demo-user-consulting",
        decidedByUserId: "demo-user-client-biz",
        decisionReason: "2 家试点门店已验证有效",
        x: 920,
        y: 160,
        updatedAt: "2026-12-19T09:10:00.000Z",
      },
    ];
    const retailEdges: CIB.ConsultingBoardEdge[] = [
      {
        id: "ret-edge-1",
        templateId: "TPL-01",
        fromStickyId: "ret-stk-fact-1",
        toStickyId: "ret-stk-nonai-1",
        kind: "supports",
      },
    ];
    return CIB.ConsultingIoBoardReadModel.parse({
      projectId: DEMO_RETAIL_PROJECT_ID,
      title: "星辰优品零售 · 门店自提三账核物防空跑试点",
      clientName: "星辰优品全国门店运营中心",
      sectorCode: "S04",
      scopePreset: "full_transformation",
      activeBoundary: "joint_project_room",
      activeTemplateId: "TPL-01",
      activeLens: "io_swimlane",
      consultantRevoked: false,
      linkedWhiteboardId: null,
      lastSyncedAt: null,
      templates: [...CIB.STANDARD_IO_TEMPLATES],
      stickies: retailStickies,
      edges: retailEdges,
      decisionSummaries: recomputeDemoDecisionSummaries(
        retailStickies,
        retailEdges,
      ),
    });
  }

  const stickies: CIB.ConsultingStickyNote[] = [
    {
      id: "demo-stk-fact-1",
      templateId: "TPL-01",
      ioRole: "input",
      slotKey: "in_pain_fact",
      kind: "fact",
      teamTag: "frontline",
      boundary: "joint_project_room",
      title: "金卡住客 11:40 申请 16:00 延退，前台翻 3 份渠道表耗时 19 分钟",
      body: "一线原话：OTA 铂金与集团金卡条款冲突，当班经理巡楼失联，住客在大堂投诉。",
      authorId: "demo-user-frontline",
      authorName: "Frontline Reception Lead",
      impactScore: 5,
      riskScore: 2,
      isNonAiBaseline: false,
      sourceStickyIds: [],
      voteUserIds: ["demo-user-frontline", "demo-user-client-biz"],
      blockingObjection: null,
      status: "accepted",
      handoffToTeam: null,
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: 120,
      y: 120,
      updatedAt: "2026-12-19T09:00:00.000Z",
    },
    {
      id: "demo-stk-fence-1",
      templateId: "TPL-01",
      ioRole: "input",
      slotKey: "in_redline_conflict",
      kind: "conflict",
      teamTag: "client_it",
      boundary: "joint_project_room",
      title: "PMS 房态绝对禁写红线：AI 严禁直接承诺延退或锁定清洁排班",
      body: "若下午团队入住满房率 > 88%，任何自动延退都会导致 14:00 入住客无房可交。",
      authorId: "demo-user-client-it",
      authorName: "Hotel PMS & QA Lead",
      impactScore: 5,
      riskScore: 4,
      isNonAiBaseline: false,
      sourceStickyIds: [],
      voteUserIds: ["demo-user-client-it", "demo-user-consulting", "demo-user-fde"],
      blockingObjection: {
        reason: "夜班经理离岗超过 10 分钟时的替补授权人尚未在输出③写明",
        raisedByUserId: "demo-user-client-it",
        raisedByTeam: "client_it",
        resolved: false,
        resolutionNote: null,
      },
      status: "draft",
      handoffToTeam: null,
      submittedByUserId: null,
      decidedByUserId: null,
      decisionReason: null,
      x: 120,
      y: 300,
      updatedAt: "2026-12-19T09:05:00.000Z",
    },
    {
      id: "demo-stk-nonai-1",
      templateId: "TPL-01",
      ioRole: "output",
      slotKey: "out_non_ai_option",
      kind: "decision",
      teamTag: "consulting",
      boundary: "joint_project_room",
      title: "非 AI 低成本基线：前台一页式渠道冲突速查卡 + 副理 5 分钟替补牌",
      body: "零模型投入即可将常规核对从 19 分钟压至 7 分钟；AI 方案必须证明比 7 分钟更优且零越权承诺。",
      authorId: "demo-user-consulting",
      authorName: "Transformation Partner",
      impactScore: 4,
      riskScore: 1,
      isNonAiBaseline: true,
      sourceStickyIds: ["demo-stk-fact-1"],
      voteUserIds: ["demo-user-client-biz", "demo-user-frontline"],
      blockingObjection: null,
      status: "accepted",
      handoffToTeam: "client_biz",
      submittedByUserId: "demo-user-consulting",
      decidedByUserId: "demo-user-client-biz",
      decisionReason: "已现场试跑两班次确认有效",
      x: 920,
      y: 160,
      updatedAt: "2026-12-19T09:10:00.000Z",
    },
    {
      id: "demo-stk-orphan-out",
      templateId: "TPL-01",
      ioRole: "output",
      slotKey: "out_metric_pair",
      kind: "decision",
      teamTag: "consulting",
      boundary: "joint_project_room",
      title: "成对目标口径：大堂延退答复中位耗时 <= 4 分钟，越权口头承诺 = 0 单",
      body: "统计基数：每日早午高峰全部金卡延退咨询单（含电话与前台），按周双轨复盘。",
      authorId: "demo-user-consulting",
      authorName: "Transformation Partner",
      impactScore: 5,
      riskScore: 2,
      isNonAiBaseline: false,
      sourceStickyIds: [],
      voteUserIds: ["demo-user-consulting", "demo-user-fde", "demo-user-client-biz"],
      blockingObjection: null,
      status: "team_handoff",
      handoffToTeam: "client_biz",
      submittedByUserId: "demo-user-consulting",
      decidedByUserId: null,
      decisionReason: null,
      x: 920,
      y: 340,
      updatedAt: "2026-12-19T09:12:00.000Z",
    },
  ];

  const edges: CIB.ConsultingBoardEdge[] = [
    {
      id: "demo-edge-1",
      templateId: "TPL-01",
      fromStickyId: "demo-stk-fact-1",
      toStickyId: "demo-stk-nonai-1",
      kind: "supports",
    },
  ];

  const raw: CIB.ConsultingIoBoardReadModel = {
    projectId: DEMO_CONSULTING_PROJECT_ID,
    title: "云屿旅宿湖滨店 H17 · 金卡延退 AI 原生转型样板间",
    clientName: "云屿旅宿集团 · 湖滨旗舰店",
    sectorCode: "S01",
    scopePreset: "full_transformation",
    activeBoundary: "joint_project_room",
    activeTemplateId: "TPL-01",
    activeLens: "io_swimlane",
    consultantRevoked: false,
    linkedWhiteboardId: null,
    lastSyncedAt: null,
    templates: [...CIB.STANDARD_IO_TEMPLATES],
    stickies,
    edges,
    decisionSummaries: recomputeDemoDecisionSummaries(stickies, edges),
  };
  return CIB.ConsultingIoBoardReadModel.parse(raw);
}

function assertConsultantWriteAllowed(
  state: CIB.ConsultingIoBoardReadModel,
  persona: CIB.ConsultingTeamTag,
) {
  if (
    state.consultantRevoked &&
    (persona === "consulting" || persona === "fde")
  ) {
    throw new ApiError(
      403,
      "CONSULTANT_ACCESS_REVOKED",
      "External consultant write access has been revoked",
    );
  }
}

export function applyDemoUpsertSticky(
  state: CIB.ConsultingIoBoardReadModel,
  persona: CIB.ConsultingTeamTag,
  rawInput: z.input<typeof CIB.UpsertConsultingStickyIn>,
): CIB.ConsultingIoBoardReadModel {
  assertConsultantWriteAllowed(state, persona);
  const input = CIB.UpsertConsultingStickyIn.parse(rawInput);
  const actor = PERSONA_ACTORS[persona];
  const newId = input.stickyId ?? `demo-stk-${Date.now()}-${state.stickies.length + 1}`;

  const safeTitle = redactConsultingPii(input.title).sanitized;
  const safeBody = redactConsultingPii(input.body).sanitized;
  const created: CIB.ConsultingStickyNote = {
    id: newId,
    templateId: input.templateId,
    ioRole: input.ioRole,
    slotKey: input.slotKey,
    kind: input.kind,
    teamTag: input.teamTag,
    boundary: input.boundary,
    title: safeTitle,
    body: safeBody,
    authorId: actor.userId,
    authorName: actor.name,
    impactScore: input.impactScore,
    riskScore: input.riskScore,
    isNonAiBaseline: input.isNonAiBaseline,
    sourceStickyIds: [...input.sourceStickyIds],
    voteUserIds: [],
    blockingObjection: null,
    status: input.teamTag === "ai_candidate" ? "ai_suggested" : "draft",
    handoffToTeam: null,
    submittedByUserId: null,
    decidedByUserId: null,
    decisionReason: null,
    x: input.x ?? (input.ioRole === "input" ? 140 : input.ioRole === "output" ? 940 : 540),
    y: input.y ?? 180 + state.stickies.length * 40,
    updatedAt: new Date().toISOString(),
  };

  const nextStickies = [
    ...state.stickies.filter((s) => s.id !== newId),
    created,
  ];
  const addedEdges: CIB.ConsultingBoardEdge[] = input.sourceStickyIds.map(
    (srcId, idx) => ({
      id: `demo-edge-${newId}-${idx}`,
      templateId: input.templateId,
      fromStickyId: srcId,
      toStickyId: newId,
      kind: "supports",
    }),
  );
  const nextEdges = [...state.edges, ...addedEdges];
  return CIB.ConsultingIoBoardReadModel.parse({
    ...state,
    stickies: nextStickies,
    edges: nextEdges,
    decisionSummaries: recomputeDemoDecisionSummaries(nextStickies, nextEdges),
  });
}

export function applyDemoInteractSticky(
  state: CIB.ConsultingIoBoardReadModel,
  persona: CIB.ConsultingTeamTag,
  stickyId: string,
  input: CIB.InteractConsultingStickyIn,
): CIB.ConsultingIoBoardReadModel {
  assertConsultantWriteAllowed(state, persona);
  const actor = PERSONA_ACTORS[persona];
  let nextEdges = [...state.edges];
  const nextStickies = state.stickies.map((s) => {
    if (s.id !== stickyId) return s;
    if (input.action === "toggle_vote") {
      const exists = s.voteUserIds.includes(actor.userId);
      return {
        ...s,
        voteUserIds: exists
          ? s.voteUserIds.filter((u) => u !== actor.userId)
          : [...s.voteUserIds, actor.userId],
      };
    }
    if (input.action === "raise_objection") {
      return {
        ...s,
        blockingObjection: {
          reason: input.reason,
          raisedByUserId: actor.userId,
          raisedByTeam: input.teamTag,
          resolved: false,
          resolutionNote: null,
        },
      };
    }
    if (input.action === "resolve_objection" && s.blockingObjection) {
      return {
        ...s,
        blockingObjection: {
          ...s.blockingObjection,
          resolved: true,
          resolutionNote: input.resolutionNote,
        },
      };
    }
    if (input.action === "move_position") {
      return {
        ...s,
        x: input.x,
        y: input.y,
        impactScore: input.impactScore ?? s.impactScore,
        riskScore: input.riskScore ?? s.riskScore,
      };
    }
    if (input.action === "adopt_ai_candidate") {
      return {
        ...s,
        teamTag: input.adoptedByTeam,
        status: "draft" as const,
        title: input.editedTitle ?? s.title.replace(/^\[AI 候选\]\s*/, ""),
        body: input.editedBody ?? s.body,
      };
    }
    return s;
  });

  if (input.action === "link_edge") {
    nextEdges = [
      ...nextEdges,
      {
        id: `demo-edge-${Date.now()}`,
        templateId:
          state.stickies.find((s) => s.id === stickyId)?.templateId ??
          state.activeTemplateId,
        fromStickyId: stickyId,
        toStickyId: input.targetStickyId,
        kind: input.edgeKind,
      },
    ];
  }

  return CIB.ConsultingIoBoardReadModel.parse({
    ...state,
    stickies: nextStickies,
    edges: nextEdges,
    decisionSummaries: recomputeDemoDecisionSummaries(nextStickies, nextEdges),
  });
}

export function applyDemoAiCoCreate(
  state: CIB.ConsultingIoBoardReadModel,
  persona: CIB.ConsultingTeamTag,
  rawInput: z.input<typeof CIB.AiCoCreateStickiesIn>,
): CIB.AiCoCreateStickiesOut {
  assertConsultantWriteAllowed(state, persona);
  const input = CIB.AiCoCreateStickiesIn.parse(rawInput);
  const tpl = CIB.STANDARD_IO_TEMPLATES.find(
    (t) => t.templateId === input.templateId,
  );
  if (!tpl || !tpl.aiPermitted) {
    throw new ApiError(
      403,
      "HUMAN_ONLY_AI_FORBIDDEN",
      "AI synthesis is forbidden in zero-AI handover template",
    );
  }
  const sources =
    input.pickedStickyIds.length > 0
      ? input.pickedStickyIds
      : state.stickies
          .filter((s) => s.templateId === input.templateId && s.ioRole === "input")
          .slice(0, 2)
          .map((s) => s.id);

  const existingOutputSlots = new Set(
    state.stickies
      .filter(
        (s) =>
          s.templateId === input.templateId &&
          s.ioRole === "output" &&
          s.slotKey !== null,
      )
      .map((s) => s.slotKey!),
  );
  const targetOutputSlot =
    tpl.outputSlots.find((slot) => !existingOutputSlots.has(slot.slotKey)) ??
    tpl.outputSlots[0];

  const generated: CIB.ConsultingStickyNote = {
    id: `demo-ai-${Date.now()}`,
    templateId: input.templateId,
    ioRole: input.mode === "draft_standardized_outputs" ? "output" : "cocreation",
    slotKey:
      input.mode === "draft_standardized_outputs"
        ? (targetOutputSlot?.slotKey ?? null)
        : null,
    kind:
      input.mode === "detect_conflicts_and_gaps"
        ? "conflict"
        : input.mode === "challenge_with_counterexample"
          ? "observation"
          : "decision",
    teamTag: "ai_candidate",
    boundary: state.activeBoundary,
    title:
      input.mode === "challenge_with_counterexample"
        ? "[AI 候选] 红队反例压力贴：夜班满房叠加团队迟到时的人工降级边界"
        : input.mode === "detect_conflicts_and_gaps"
          ? "[AI 候选] 冲突显影贴：渠道免审延退承诺与保洁排班上限直接冲突"
          : `[AI 候选] ${targetOutputSlot?.label.zh ?? "标准输出候选稿"}`,
    body: input.promptFocus
      ? `聚焦「${input.promptFocus}」：仅输出只读核对建议草稿，需自然人独立复核签认后生效。`
      : "基于已拾取的现场证据贴生成只读候选草稿，严禁自动写回业务库，须由主责团队认领后移交独立验收。",
    authorId: PERSONA_ACTORS.ai_candidate.userId,
    authorName: PERSONA_ACTORS.ai_candidate.name,
    impactScore: 4,
    riskScore: input.mode === "detect_conflicts_and_gaps" ? 4 : 2,
    isNonAiBaseline: false,
    sourceStickyIds: [...sources],
    voteUserIds: [],
    blockingObjection: null,
    status: "ai_suggested",
    handoffToTeam: null,
    submittedByUserId: null,
    decidedByUserId: null,
    decisionReason: null,
    x: input.mode === "draft_standardized_outputs" ? 960 : 540,
    y: 260,
    updatedAt: new Date().toISOString(),
  };

  const genEdges: CIB.ConsultingBoardEdge[] = sources.map((src, idx) => ({
    id: `demo-ai-edge-${Date.now()}-${idx}`,
    templateId: input.templateId,
    fromStickyId: src,
    toStickyId: generated.id,
    kind: "derives",
  }));

  const nextStickies = [...state.stickies, generated];
  const nextEdges = [...state.edges, ...genEdges];
  const summaries = recomputeDemoDecisionSummaries(nextStickies, nextEdges);
  const nextWorkbench = CIB.ConsultingIoBoardReadModel.parse({
    ...state,
    stickies: nextStickies,
    edges: nextEdges,
    decisionSummaries: summaries,
  });

  return {
    generatedStickies: [generated],
    generatedEdges: genEdges,
    boardSignalsUsed:
      summaries.find((d) => d.templateId === input.templateId)?.signals ?? [],
    workbench: nextWorkbench,
  };
}

export function applyDemoHandoffDecision(
  state: CIB.ConsultingIoBoardReadModel,
  persona: CIB.ConsultingTeamTag,
  input: CIB.HandoffDecisionIn,
): CIB.ConsultingIoBoardReadModel {
  if (input.action === "revoke_external_consultants") {
    return CIB.ConsultingIoBoardReadModel.parse({
      ...state,
      consultantRevoked: true,
      activeBoundary: "client_operations",
    });
  }

  assertConsultantWriteAllowed(state, persona);
  const actor = PERSONA_ACTORS[persona];
  const target = state.stickies.find((s) => s.id === input.stickyId);
  if (!target) return state;

  if (input.action === "accept_output") {
    if (
      target.submittedByUserId === actor.userId ||
      target.authorId === actor.userId
    ) {
      throw new ApiError(
        403,
        "SELF_REVIEW_FORBIDDEN",
        "Submitter cannot self-approve their own output sticky",
      );
    }
    const hasOpenObjection =
      target.blockingObjection !== null && !target.blockingObjection.resolved;
    const hasConflictEdge = state.edges.some(
      (e) =>
        e.kind === "conflicts" &&
        (e.fromStickyId === target.id || e.toStickyId === target.id),
    );
    if (hasOpenObjection || hasConflictEdge) {
      throw new ApiError(
        409,
        "BLOCKING_OBJECTION_OPEN",
        "Blocking objection or unresolved conflict freezes approval",
      );
    }
    const hasEvidence =
      target.sourceStickyIds.length > 0 ||
      state.edges.some(
        (e) =>
          e.toStickyId === target.id &&
          (e.kind === "supports" || e.kind === "derives"),
      );
    if (!hasEvidence) {
      throw new ApiError(
        422,
        "MISSING_SOURCE_STICKIES",
        "Output sticky requires upstream evidence links before sign-off",
      );
    }
  }

  const nextStickies = state.stickies.map((s) => {
    if (s.id !== input.stickyId) return s;
    if (input.action === "submit_to_team") {
      return {
        ...s,
        status: "team_handoff" as const,
        handoffToTeam: input.targetTeam,
        submittedByUserId: actor.userId,
      };
    }
    if (input.action === "accept_output") {
      return {
        ...s,
        status: "accepted" as const,
        decidedByUserId: actor.userId,
        decisionReason: input.reason ?? null,
      };
    }
    return {
      ...s,
      status: "returned" as const,
      decidedByUserId: actor.userId,
      decisionReason: input.reason,
    };
  });

  return CIB.ConsultingIoBoardReadModel.parse({
    ...state,
    stickies: nextStickies,
    decisionSummaries: recomputeDemoDecisionSummaries(nextStickies, state.edges),
  });
}
