import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  registerTemplate,
  getTemplate,
  type TemplateSpec,
} from "@repo/fabric-markdown";

export interface ConsultingTemplateMeta {
  readonly key: string;
  readonly group: "consulting_stage" | "strategy_classic";
  readonly stageOrder?: number;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly subtitleZh: string;
  readonly subtitleEn: string;
}

/**
 * 6 bespoke AI-Transformation consulting stage templates (all using fixed 4:3 sticky ratios)
 * + 5 classic built-in `@repo/fabric-markdown` strategy workshop templates.
 */
export const CONSULTING_FABRIC_TEMPLATE_CATALOG: readonly ConsultingTemplateMeta[] =
  [
    {
      key: "consulting-s1-boundary",
      group: "consulting_stage",
      stageOrder: 1,
      titleZh: "第 1 步 · 立项与边界画布",
      titleEn: "Step 1 · Charter & Boundary Canvas",
      subtitleZh: "痛点依据 / 系统红线 / 非 AI 基线 / 4 项立项结论",
      subtitleEn: "Pain Evidence / Redlines / Non-AI Baseline / 4 Conclusions",
    },
    {
      key: "consulting-s2-diagnosis",
      group: "consulting_stage",
      stageOrder: 2,
      titleZh: "第 2 步 · 现场与症结画布",
      titleEn: "Step 2 · Field Diagnosis Canvas",
      subtitleZh: "一线原话 / 高频断点 / 冲突根因 / 症结结论",
      subtitleEn: "Frontline Voice / Bottlenecks / Root Conflicts / Findings",
    },
    {
      key: "consulting-s3-tradeoff",
      group: "consulting_stage",
      stageOrder: 3,
      titleZh: "第 3 步 · 方案与取舍矩阵",
      titleEn: "Step 3 · Trade-off & ROI Matrix",
      subtitleZh: "优先试点 / 严格设限 / 非 AI SOP / 明确不做",
      subtitleEn: "Pilot First / Fence Strictly / Non-AI SOP / Out of Scope",
    },
    {
      key: "consulting-s4-raci",
      group: "consulting_stage",
      stageOrder: 4,
      titleZh: "第 4 步 · 人机分工 RACI 画布",
      titleEn: "Step 4 · Human-AI RACI Canvas",
      subtitleZh: "AI 自主范围 / 人类必审关口 / 异常升级 / 零写回红线",
      subtitleEn: "AI Scope / Human Gates / Escalation / Zero-Write Redlines",
    },
    {
      key: "consulting-s5-pilot",
      group: "consulting_stage",
      stageOrder: 5,
      titleZh: "第 5 步 · 试点演练与回滚画布",
      titleEn: "Step 5 · Pilot & 300s Rollback Canvas",
      subtitleZh: "验收指标 / 灰度控制 / 300s 人工回滚 / 跨角色签核",
      subtitleEn: "Metrics / Canary Control / 300s Rollback / Sign-off",
    },
    {
      key: "consulting-s6-handover",
      group: "consulting_stage",
      stageOrder: 6,
      titleZh: "第 6 步 · 独立接管交接画布",
      titleEn: "Step 6 · Solo Handover Canvas",
      subtitleZh: "客户自运维 / 资产移交 / 权限回收 / 迭代节奏",
      subtitleEn: "Self-Ops / Asset Transfer / Access Revoked / Next Cadence",
    },
    {
      key: "swot",
      group: "strategy_classic",
      titleZh: "SWOT 战略矩阵",
      titleEn: "SWOT Analysis",
      subtitleZh: "优势 / 劣势 / 机会 / 威胁",
      subtitleEn: "Strengths / Weaknesses / Opportunities / Threats",
    },
    {
      key: "ai-strategy",
      group: "strategy_classic",
      titleZh: "AI 战略画布",
      titleEn: "AI Strategy Canvas",
      subtitleZh: "基于 fabric-markdown 内置 AI 转型战略模板",
      subtitleEn: "Built-in fabric-markdown AI Strategy template",
    },
    {
      key: "bmc",
      group: "strategy_classic",
      titleZh: "商业模式画布 (BMC)",
      titleEn: "Business Model Canvas",
      subtitleZh: "经典 9 宫格商业模式可视化",
      subtitleEn: "Classic 9-block Business Model Canvas",
    },
    {
      key: "mvp",
      group: "strategy_classic",
      titleZh: "MVP 实验画布",
      titleEn: "MVP Experiment Canvas",
      subtitleZh: "早期客户 / 假设 / 实验设计与关键指标",
      subtitleEn: "Early Adopters / Hypotheses / Experiments & Metrics",
    },
    {
      key: "pestel",
      group: "strategy_classic",
      titleZh: "PESTEL 宏观环境分析",
      titleEn: "PESTEL Analysis",
      subtitleZh: "政治 / 经济 / 社会 / 技术 / 环境 / 法律",
      subtitleEn: "Political / Economic / Social / Tech / Env / Legal",
    },
  ];

const CONSULTING_STAGE_SPECS: readonly TemplateSpec[] = [
  {
    key: "consulting-s1-boundary",
    title: "AI 转型第 1 步 · 立项与边界画布",
    footer: "WorkspaceX Consulting · 固定 4:3 便利贴标准 · 结论须绑定一线依据与非 AI 基线",
    fields: ["项目名称", "行业场景", "本步核心问题"],
    headerRect: { x: 820, y: 112, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [4, 1, 3, 2],
    sections: [
      {
        name: "现场痛点依据",
        x: 430,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#fef08a",
      },
      {
        name: "系统边界与风控红线",
        x: 1210,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#bfdbfe",
      },
      {
        name: "非 AI 低成本基线与分歧",
        x: 430,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#e9d5ff",
      },
      {
        name: "本步 4 项立项结论",
        x: 1210,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#bbf7d0",
      },
    ],
  },
  {
    key: "consulting-s2-diagnosis",
    title: "AI 转型第 2 步 · 现场与症结诊断画布",
    footer: "WorkspaceX Consulting · 固定 4:3 便利贴标准 · 从一线原话穿透到根因症结",
    fields: ["项目名称", "行业场景", "诊断焦点"],
    headerRect: { x: 820, y: 112, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [4, 1, 0, 2],
    sections: [
      {
        name: "一线现场原话与样本",
        x: 430,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#fef08a",
      },
      {
        name: "高频返工与流程断点",
        x: 1210,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#bfdbfe",
      },
      {
        name: "跨部门冲突与待解顾虑",
        x: 430,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#fbcfe8",
      },
      {
        name: "症结锁定与 4 项结论",
        x: 1210,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#bbf7d0",
      },
    ],
  },
  {
    key: "consulting-s3-tradeoff",
    title: "AI 转型第 3 步 · 方案与取舍矩阵画布",
    footer: "WorkspaceX Consulting · 固定 4:3 便利贴标准 · 高价值低风险优先试点",
    fields: ["项目名称", "行业场景", "取舍原则"],
    headerRect: { x: 820, y: 112, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [2, 3, 4, 1],
    sections: [
      {
        name: "优先试点（高价值 · 低风险）",
        x: 430,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#bbf7d0",
      },
      {
        name: "严格设限（高价值 · 高风险）",
        x: 1210,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#fef08a",
      },
      {
        name: "非 AI SOP 替代（低价值 · 低风险）",
        x: 430,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#bfdbfe",
      },
      {
        name: "明确不做清单（低价值 · 高风险）",
        x: 1210,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#fbcfe8",
      },
    ],
  },
  {
    key: "consulting-s4-raci",
    title: "AI 转型第 4 步 · 人机分工 RACI 画布",
    footer: "WorkspaceX Consulting · 固定 4:3 便利贴标准 · 明确人审关口与零写回边界",
    fields: ["项目名称", "行业场景", "人机协作原则"],
    headerRect: { x: 820, y: 112, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [0, 2, 4, 1],
    sections: [
      {
        name: "AI 自主处理与建议范围",
        x: 430,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#e9d5ff",
      },
      {
        name: "人类必审与最终拍板关口",
        x: 1210,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#bbf7d0",
      },
      {
        name: "异常处理与值班升级路径",
        x: 430,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#fef08a",
      },
      {
        name: "零写回与不可触碰红线",
        x: 1210,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#fbcfe8",
      },
    ],
  },
  {
    key: "consulting-s5-pilot",
    title: "AI 转型第 5 步 · 试点演练与回滚画布",
    footer: "WorkspaceX Consulting · 固定 4:3 便利贴标准 · 必须实测 ≤300s 人工回滚",
    fields: ["项目名称", "行业场景", "演练状态"],
    headerRect: { x: 820, y: 112, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [4, 0, 1, 2],
    sections: [
      {
        name: "试点验收指标与基线对比",
        x: 430,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#fef08a",
      },
      {
        name: "灰度范围与风控护栏",
        x: 1210,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#bfdbfe",
      },
      {
        name: "≤300s 人工回滚与断网预案",
        x: 430,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#fbcfe8",
      },
      {
        name: "跨角色试运行签核结论",
        x: 1210,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#bbf7d0",
      },
    ],
  },
  {
    key: "consulting-s6-handover",
    title: "AI 转型第 6 步 · 独立接管交接画布",
    footer: "WorkspaceX Consulting · 固定 4:3 便利贴标准 · 客户纯人工独立运行 + 顾问权限回收",
    fields: ["项目名称", "行业场景", "接管模式"],
    headerRect: { x: 820, y: 112, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [2, 4, 1, 0],
    sections: [
      {
        name: "客户团队自运维清单",
        x: 430,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#bbf7d0",
      },
      {
        name: "知识库与模板资产移交",
        x: 1210,
        y: 356,
        w: 740,
        h: 360,
        stickyColor: "#fef08a",
      },
      {
        name: "顾问账号与权限回收核验",
        x: 430,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#fbcfe8",
      },
      {
        name: "30-60-90 天客户自主迭代计划",
        x: 1210,
        y: 740,
        w: 740,
        h: 360,
        stickyColor: "#bfdbfe",
      },
    ],
  },
];

let templatesRegistered = false;

export function ensureConsultingFabricTemplatesRegistered(): void {
  if (templatesRegistered) return;
  for (const spec of CONSULTING_STAGE_SPECS) {
    if (!getTemplate(spec.key)) {
      registerTemplate(spec);
    }
  }
  templatesRegistered = true;
}

export function getDefaultConsultingTemplateKeyForStage(
  stageOrder: number,
): string {
  const matched = CONSULTING_FABRIC_TEMPLATE_CATALOG.find(
    (item) => item.stageOrder === stageOrder,
  );
  return matched?.key ?? "consulting-s1-boundary";
}

function stickyColorTag(sticky: CIB.ConsultingStickyNote): string {
  if (
    (sticky.blockingObjection && !sticky.blockingObjection.resolved) ||
    sticky.kind === "conflict"
  ) {
    return "#pink";
  }
  if (sticky.ioRole === "output" && sticky.status === "accepted") {
    return "#green";
  }
  if (sticky.teamTag === "ai_candidate") return "#purple";
  if (sticky.teamTag === "client_it") return "#blue";
  return "#yellow";
}

function cleanStickyTitle(rawTitle: string): string {
  const normalized = rawTitle
    .replace(/^输出[①②③④]\s*/, "")
    .replace(/^输入[①②③④]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  const strippedAi = normalized.replace(/^\[AI[^\]]*\]\s*/i, "").trim();
  // If the entire title was inside [AI ...], strip only the brackets instead of leaving it blank
  if (strippedAi.length > 0) return strippedAi;
  return normalized.replace(/^\[|\]$/g, "").trim();
}

function cleanStickyBody(rawBody: string): string {
  return rawBody.replace(/\s+/g, " ").trim();
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

function cleanBullet(sticky: CIB.ConsultingStickyNote): string {
  const title = cleanStickyTitle(sticky.title);
  const body = cleanStickyBody(sticky.body);
  const summary = truncateText(title, 26);
  const detail = truncateText(body, 48);
  const color = stickyColorTag(sticky);
  if (!summary && !detail) return `- 待补充依据 ${color}`;
  if (!summary) return `- ${detail} ${color}`;
  if (!detail || detail === summary) return `- ${summary} ${color}`;
  return `- ${summary}：${detail} ${color}`;
}

function formatBullets(
  items: readonly CIB.ConsultingStickyNote[],
  fallbackLine: string,
): string[] {
  if (items.length === 0) return [`- ${fallbackLine} #gray`];
  return items.slice(0, 6).map(cleanBullet);
}

interface BoardStrategicSignals {
  readonly sceneName: string;
  readonly industry: string;
  readonly stageQuestion: string;
  readonly pain: string;
  readonly redline: string;
  readonly baseline: string;
  readonly target: string;
  readonly conflict: string;
  readonly industryProfile:
    | "hospitality"
    | "manufacturing"
    | "trade"
    | "retail_dining"
    | "general";
}

function detectIndustryProfile(
  industryLabel: string,
  projectTitle: string,
): BoardStrategicSignals["industryProfile"] {
  const text = `${industryLabel} ${projectTitle}`;
  if (/酒店|旅宿|酒旅|房态|延退|文旅|民宿/.test(text)) return "hospitality";
  if (/制造|机械|装备|工厂|备件|产线|BOM|PLM/.test(text)) {
    return "manufacturing";
  }
  if (/贸易|跨境|外贸|报关|信用证|物流|供应链/.test(text)) return "trade";
  if (/餐饮|门店|零售|连锁|商超|门店运营/.test(text)) return "retail_dining";
  return "general";
}

function pickStickySnippet(
  sticky: CIB.ConsultingStickyNote | undefined,
  fallback: string,
  maxLen = 36,
): string {
  if (!sticky) return fallback;
  const title = cleanStickyTitle(sticky.title);
  const body = cleanStickyBody(sticky.body);
  const chosen = title.length >= 6 ? title : body || title;
  return chosen ? truncateText(chosen, maxLen) : fallback;
}

function extractBoardStrategicSignals(params: {
  readonly projectTitle: string;
  readonly industryLabel: string;
  readonly stageQuestion: string;
  readonly painInputs: readonly CIB.ConsultingStickyNote[];
  readonly itOrRisk: readonly CIB.ConsultingStickyNote[];
  readonly nonAiOrCocreation: readonly CIB.ConsultingStickyNote[];
  readonly outputs: readonly CIB.ConsultingStickyNote[];
  readonly stickies: readonly CIB.ConsultingStickyNote[];
}): BoardStrategicSignals {
  const {
    projectTitle,
    industryLabel,
    stageQuestion,
    painInputs,
    itOrRisk,
    nonAiOrCocreation,
    outputs,
    stickies,
  } = params;
  const industry = industryLabel.trim() || "企业运营";
  const sceneName = truncateText(projectTitle.trim() || `${industry} AI 转型`, 24);
  const nonAiSticky =
    stickies.find((s) => s.isNonAiBaseline) ?? nonAiOrCocreation[0];
  const conflictSticky = stickies.find(
    (s) =>
      s.kind === "conflict" ||
      (s.blockingObjection !== null && !s.blockingObjection.resolved),
  );
  const acceptedOrFirstOutput =
    outputs.find((s) => s.status === "accepted") ?? outputs[0];

  return {
    sceneName,
    industry,
    stageQuestion: truncateText(stageQuestion.trim() || "核心业务痛点与 AI 边界", 28),
    pain: pickStickySnippet(painInputs[0], `${industry}一线高频人工核对与等待瓶颈`),
    redline: pickStickySnippet(itOrRisk[0], "核心业务系统只读边界与严禁 AI 自动写回"),
    baseline: pickStickySnippet(nonAiSticky, "标准化速查表与人工复核基线流程"),
    target: pickStickySnippet(acceptedOrFirstOutput, "缩短核对耗时并降低人工返工率"),
    conflict: pickStickySnippet(conflictSticky, "跨角色口径分歧与审批权责边界"),
    industryProfile: detectIndustryProfile(industry, projectTitle),
  };
}

function buildPestelSections(s: BoardStrategicSignals): Record<string, string[]> {
  const macroPolicy: Record<BoardStrategicSignals["industryProfile"], string> = {
    hospitality: "文旅消费服务规范与平台会员权益公示监管趋严，要求口径一致可追溯",
    manufacturing: "智能制造与工业数据分级分类监管要求核心工艺与 BOM 数据不出域",
    trade: "海关报关、外汇与跨境数据出境合规监管严格，单证容错率极低",
    retail_dining: "食品安全、消费者权益与连锁加盟合规监管要求门店标准执行留痕",
    general: "生成式 AI 服务合规与行业数据治理监管趋严，须建立全链路审计留痕",
  };
  const macroEco: Record<BoardStrategicSignals["industryProfile"], string> = {
    hospitality: "高峰期前厅人力紧缺与延退决策等待损耗直接影响复购率与客单收益",
    manufacturing: "售后备件查档耗时与错发件返工成本高，压缩设备维护毛利空间",
    trade: "信用证审单差错导致的改单费、滞港费与退税延迟直接侵蚀利润",
    retail_dining: "多门店督导与高频排班/订货损耗拉高履约成本，亟需轻量降本",
    general: "高频人工返工与跨岗沟通等待造成隐性人力成本持续攀升",
  };
  const macroSocial: Record<BoardStrategicSignals["industryProfile"], string> = {
    hospitality: "商旅与会员住客对分钟级答复与透明权益的预期升级，容忍等待时间缩短",
    manufacturing: "资深工程师经验集中、新人上手慢，一线期待随查随用的知识副驾",
    trade: "资深单证员稀缺且流动率高，团队需要降低新人审单心理负担与出错焦虑",
    retail_dining: "一线店员流动性高、培训窗口短，工具必须零学习门槛且不增加负担",
    general: "客户对响应速度预期提升，同时一线员工对黑盒 AI 存在信任门槛",
  };
  const macroEnv: Record<BoardStrategicSignals["industryProfile"], string> = {
    hospitality: "推行前厅规则电子化与动态房态协同，减少纸质清单耗材与空转能耗",
    manufacturing: "精准匹配备件版次可减少错发物流往返碳排与无效备件报废",
    trade: "无纸化单证预审减少纸质单据流转与异常退单产生的二次物流损耗",
    retail_dining: "精准预测与标准化协同可降低食材/商品报损率与门店资源浪费",
    general: "无纸化线上核对替代纸质台账，结合轻量模型推理降低算力能耗",
  };
  const macroLegal: Record<BoardStrategicSignals["industryProfile"], string> = {
    hospitality: "住客手机号/证件号等 PII 严禁明文入模，渠道条款承诺须由人工签核担责",
    manufacturing: "图纸与客户设备参数涉商业机密，保修与停机赔偿责任不可由 AI 越权承诺",
    trade: "国际贸易条款（UCP600）与报关主体法律责任明确，AI 仅做预审不得代签",
    retail_dining: "消费者个人信息保护与促销/食安合规责任须设置人工最终复核关口",
    general: "严格执行数据脱敏与隐私保护法，明确 AI 仅出建议、人类承担最终法律签核",
  };

  return {
    政治因素: [
      `- 行业监管导向：${macroPolicy[s.industryProfile]} #blue`,
      `- 内部治理授权：围绕「${s.sceneName}」须先对齐管理层与风控审批口径，再开放试点 #yellow`,
    ],
    经济因素: [
      `- 行业与痛点成本账：${macroEco[s.industryProfile]}（聚焦「${s.pain}」） #yellow`,
      `- ROI 与基线对照：先对比非 AI 基线（${s.baseline}）的投入产出，确认净收益再扩投 #green`,
    ],
    社会因素: [
      `- 服务与体验预期：${macroSocial[s.industryProfile]} #yellow`,
      `- 组织采纳习惯：针对「${s.conflict}」，通过透明依据溯源赢得一线员工信任 #purple`,
    ],
    技术因素: [
      `- 系统与权限红线：严格遵循「${s.redline}」，只读接入不破坏现有核心系统 #blue`,
      `- 幻觉与兜底机制：输出必须附带来源依据，异常低置信度自动回退人工处理 #purple`,
    ],
    环境因素: [
      `- 运营减损与绿色化：${macroEnv[s.industryProfile]} #green`,
      `- 轻量算力策略：优先采用中小参数或本地化推理与规则引擎组合，控制算力能耗 #blue`,
    ],
    法律因素: [
      `- 隐私与责任红线：${macroLegal[s.industryProfile]} #pink`,
      `- 审计与归责闭环：高风险动作强制保留人工签认日志，确保事后可追责可复盘 #blue`,
    ],
  };
}

function buildSwotSections(
  s: BoardStrategicSignals,
  acceptedOutputs: readonly CIB.ConsultingStickyNote[],
  painInputs: readonly CIB.ConsultingStickyNote[],
  pendingOutputs: readonly CIB.ConsultingStickyNote[],
  itOrRisk: readonly CIB.ConsultingStickyNote[],
): Record<string, string[]> {
  return {
    优势:
      acceptedOutputs.length > 0
        ? [
            ...acceptedOutputs.slice(0, 2).map(cleanBullet),
            `- 非 AI 兜底已就绪：具备「${s.baseline}」作为可控对照基线 #green`,
          ]
        : [
            `- 业务场景清晰：已锁定「${s.sceneName}」核心流程与非 AI 基线（${s.baseline}） #green`,
            `- 现场知识沉淀：一线与顾问已梳理真实规则口径，具备高质量上下文语料 #green`,
          ],
    劣势:
      painInputs.length > 0
        ? painInputs.slice(0, 3).map(cleanBullet)
        : [
            `- 流程人工瓶颈：${s.pain}，依赖个人经验导致响应慢且易出错 #yellow`,
            `- 跨岗口径割裂：规则散落多处，新人难以快速准确核对 #yellow`,
          ],
    机会:
      pendingOutputs.length > 0
        ? [
            ...pendingOutputs.slice(0, 2).map(cleanBullet),
            `- 可复用复制：试点跑通后可沉淀为「${s.industry}」标准 AI 协同模板 #purple`,
          ]
        : [
            `- 高价值切入点：围绕「${s.target}」打造人机协同副驾，快速验证提效收益 #purple`,
            `- 组织能力升级：将隐性专家经验转化为可检索、可审计的结构化规则库 #green`,
          ],
    威胁:
      itOrRisk.length > 0
        ? itOrRisk.slice(0, 3).map(cleanBullet)
        : [
            `- 系统与合规红线：${s.redline}，越权写回将触发严重业务与合规事故 #pink`,
            `- 团队信任风险：若未回应「${s.conflict}」直接上线，易引发一线抵触或弃用 #pink`,
          ],
  };
}

function buildAiStrategySections(
  s: BoardStrategicSignals,
): Record<string, string[]> {
  return {
    资源配置: [
      `- 跨角色最小闭环：一线业务骨干 + 咨询顾问 + IT 风控各 1 名，2 周轻量试点 #blue`,
      `- 数据与算力预算：只读接入脱敏规则文档与样本案例，优先低成本模型/本地推理 #blue`,
    ],
    AI角色定位: [
      `- 证据型业务副驾：负责检索比对、冲突提示与草稿起草，不替代人类最终拍板 #purple`,
      `- 边界守门员：主动标出缺失依据与越权风险，低置信度时自动移交人工 #purple`,
    ],
    风格调性: [
      `- 结论先行、证据可溯：每条建议必须标注对应条款/数据出处，杜绝模糊套话 #yellow`,
      `- 简洁可执行：面向一线高频场景输出 30 秒内可读完的核对清单与话术 #yellow`,
    ],
    背景信息: [
      `- 行业与项目：${s.industry} · ${s.sceneName} #gray`,
      `- 核心现场痛点：${s.pain} #yellow`,
    ],
    企业定位: [
      `- 以「稳健提效 + 零合规事故」为导向的 ${s.industry} AI 原生运营升级 #green`,
      `- 坚持先立非 AI 基线（${s.baseline}），再叠加 AI 放大高价值环节 #green`,
    ],
    产品服务: [
      `- 核心交付形态：规则冲突速查 + 风险标注 + 一键生成带依据的回复/处理草稿 #purple`,
      `- 配套治理产出：人机分工 RACI 清单与可打印 A3/A4 现场操作卡 #green`,
    ],
    目标受众: [
      `- 直接使用者：日常处理「${s.sceneName}」的一线执行人员与当班主管 #yellow`,
      `- 治理受益者：负责质量复核、合规审计与跨店/跨部门推广的管理者 #blue`,
    ],
    规则: [
      `- 绝对红线：${s.redline} #pink`,
      `- 隐私与反例纪律：敏感信息先脱敏再入模，所有结论须过反例质询与人工签认 #pink`,
    ],
    需求与目标: [
      `- 北极星目标：${s.target} #green`,
      `- 分母与止损线：覆盖真实全量样本，准确率未达阈值或触红线立即一键回退基线 #green`,
    ],
  };
}

function buildBmcSections(s: BoardStrategicSignals): Record<string, string[]> {
  return {
    关键合作伙伴: [
      `- 内部 IT 与风控安全团队：提供只读数据接口、脱敏规范与合规审查 #blue`,
      `- 业务一线标杆门店/部门：提供真实样本、现场反馈与首批种子验证 #yellow`,
    ],
    关键业务: [
      `- 痛点诊断与规则标准化：梳理「${s.pain}」背后的条款冲突与高频边界 #yellow`,
      `- 人机协同编排与评测：持续迭代提示词/知识库并与非 AI 基线对照验收 #purple`,
    ],
    关键资源: [
      `- 结构化行业规则库与脱敏历史案例（高质量垂直语料） #green`,
      `- WorkspaceX 咨询白板与可审计的 AI 协同工作流引擎 #purple`,
    ],
    价值主张: [
      `- 针对「${s.sceneName}」，将高耗时人工核对转为带依据的分钟级辅助决策 #green`,
      `- 严格守住「${s.redline}」，实现零越权风险下的可量化提效 #green`,
    ],
    客户关系: [
      `- 人机共创与透明签核：AI 出草稿附依据，一线人员保留最终确认与纠偏权 #yellow`,
      `- 周期复盘机制：按周追踪误判案例并反向更新知识库，越用越准 #green`,
    ],
    渠道: [
      `- 嵌入一线日常工作台（Web / 桌面端）与可视化白板决策看板 #blue`,
      `- 离线与纸质兜底：同步导出 A3/A4 速查卡保障断网或新员工上手 #yellow`,
    ],
    客户细分: [
      `- 核心服务对象：${s.industry}中高频面临规则核对与异常处理的一线团队 #yellow`,
      `- 买单与治理角色：关注人效、客诉率与合规零事故的业务及运营负责人 #blue`,
    ],
    收入来源: [
      `- 直接降本增效：围绕「${s.target}」释放人工工时并减少错单/返工损失 #green`,
      `- 经验复用红利：单点试点验证后低边际成本复制到全组织多门店/多产线 #green`,
    ],
    成本结构: [
      `- 前期一次性投入：业务规则清洗、非 AI 基线梳理（${s.baseline}）与试点评测 #yellow`,
      `- 持续运维成本：轻量模型推理费用、知识库变更维护与月度抽检审计 #blue`,
    ],
  };
}

function buildMvpSections(s: BoardStrategicSignals): Record<string, string[]> {
  return {
    早期客户: [
      `- 首批种子团队：在「${s.sceneName}」痛点最集中的 1-2 个班组/门店先行试跑 #yellow`,
      `- 关键干系人：1 名一线骨干 + 1 名业务主管 + 1 名 IT/风控观察员全程参与 #blue`,
    ],
    未满足需求: [
      `- 一线核心痛点：${s.pain} #yellow`,
      `- 亟待化解的顾虑：${s.conflict} #pink`,
    ],
    价值主张: [
      `- 不改核心系统、不越权写回，30 秒内给出带条款依据的核对建议与异常预警 #green`,
      `- 比纯人工更快，比黑盒 AI 更可控可追溯 #purple`,
    ],
    愿景与假设: [
      `- 核心假设：在「${s.baseline}」基础上引入 AI 证据检索，可将核对耗时压降 50% 以上 #purple`,
      `- 风险假设：若知识库更新不及时或缺少人工兜底，一线采纳率将低于 60% #pink`,
    ],
    核心用户旅程: [
      `- ① 触发输入：一线输入脱敏现场请求 → ② AI 比对规则并标红冲突与依据 #blue`,
      `- ③ 人工签核：员工确认或修正后答复客户 → ④ 留痕归档反哺规则库 #green`,
    ],
    实验设计: [
      `- 14 天影子对照实验：A 组走非 AI 基线（${s.baseline}），B 组叠加 AI 副驾 #purple`,
      `- 严格熔断保护：遵循「${s.redline}」，一旦出现越权或高风险误判立即回退 A 组 #pink`,
    ],
    早期关键指标: [
      `- 效率与质量指标：${s.target}，且关键条款引用准确率 ≥ 95% #green`,
      `- 采纳与安全指标：一线主动采纳率 ≥ 75%，违规写回与 PII 泄露事件 = 0 #green`,
    ],
    实验结果与下一步: [
      `- 达标放行条件：连续 2 周指标显著优于非 AI 基线且零红线事故，进入扩点复制 #green`,
      `- 未达标处置：复盘错误样本归因（数据/规则/模型），必要时退回纯 SOP 优化 #yellow`,
    ],
  };
}

function appendSectionMap(
  lines: string[],
  sectionNames: readonly string[],
  sectionMap: Record<string, string[]>,
): void {
  for (const secName of sectionNames) {
    lines.push(`## ${secName}`);
    const bullets = sectionMap[secName];
    if (bullets && bullets.length > 0) {
      lines.push(...bullets);
    } else {
      lines.push(`- ${secName}待结合现场依据补充 #gray`);
    }
    lines.push("");
  }
}

function buildConsultingStageSections(params: {
  readonly templateKey: string;
  readonly isCurrentStage: boolean;
  readonly signals: BoardStrategicSignals;
  readonly inputs: readonly CIB.ConsultingStickyNote[];
  readonly painInputs: readonly CIB.ConsultingStickyNote[];
  readonly itOrRisk: readonly CIB.ConsultingStickyNote[];
  readonly nonAiOrCocreation: readonly CIB.ConsultingStickyNote[];
  readonly outputs: readonly CIB.ConsultingStickyNote[];
  readonly stickies: readonly CIB.ConsultingStickyNote[];
}): Record<string, string[]> {
  const {
    templateKey,
    isCurrentStage,
    signals: s,
    inputs,
    painInputs,
    itOrRisk,
    nonAiOrCocreation,
    outputs,
    stickies,
  } = params;

  const conflictStickies = stickies.filter(
    (item) =>
      item.kind === "conflict" ||
      (item.blockingObjection !== null && !item.blockingObjection.resolved),
  );

  if (templateKey === "consulting-s1-boundary") {
    return {
      现场痛点依据:
        isCurrentStage && (painInputs.length > 0 || inputs.length > 0)
          ? formatBullets(
              painInputs.length > 0 ? painInputs : inputs,
              `一线高频痛点：${s.pain}`,
            )
          : [
              `- 一线高频痛点：${s.pain} #yellow`,
              `- 场景焦点：围绕「${s.sceneName}」收集带时间/频次样本的真实工单与原话 #yellow`,
            ],
      系统边界与风控红线:
        isCurrentStage && itOrRisk.length > 0
          ? formatBullets(itOrRisk, `系统与合规红线：${s.redline}`)
          : [
              `- 系统只读红线：${s.redline} #blue`,
              `- 数据合规底线：敏感字段（PII/商业机密）先脱敏再入模，严禁越权写回 #pink`,
            ],
      "非 AI 低成本基线与分歧":
        isCurrentStage && nonAiOrCocreation.length > 0
          ? formatBullets(nonAiOrCocreation, `非 AI 基线：${s.baseline}`)
          : [
              `- 非 AI 对照基线：${s.baseline} #purple`,
              `- 待解跨岗分歧：${s.conflict} #pink`,
            ],
      "本步 4 项立项结论":
        isCurrentStage && outputs.length > 0
          ? formatBullets(outputs, `立项北极星目标：${s.target}`)
          : [
              `- 成对目标与分母：${s.target}（明确统计全量分母，防止挑样本报喜） #green`,
              `- 边界与非 AI 约定：先立「${s.baseline}」基线，严守「${s.redline}」 #green`,
            ],
    };
  }

  if (templateKey === "consulting-s2-diagnosis") {
    return {
      一线现场原话与样本:
        isCurrentStage && painInputs.length > 0
          ? formatBullets(painInputs, `一线现场样本：${s.pain}`)
          : [
              `- 真实一线原话：聚焦「${s.pain}」，采集连续 5 个工作日的高频案例样本 #yellow`,
              `- 现场口径差异：比对不同班次/门店对同一条款的实际执行偏差 #yellow`,
            ],
      高频返工与流程断点: [
        `- 核心返工断点：围绕「${s.sceneName}」，识别跨岗反复确认与人工查档耗时节点 #blue`,
        `- 信息孤岛根因：规则散落在海报/文档/历史记录中，新人缺少单一事实源 #blue`,
      ],
      跨部门冲突与待解顾虑:
        isCurrentStage && conflictStickies.length > 0
          ? formatBullets(conflictStickies, `跨部门冲突：${s.conflict}`)
          : [
              `- 跨角色张力：${s.conflict} #pink`,
              `- 风控与效率拉锯：一线求快与「${s.redline}」之间的授权边界待书面澄清 #pink`,
            ],
      "症结锁定与 4 项结论":
        isCurrentStage && outputs.length > 0
          ? formatBullets(outputs, `核心症结结论：${s.target}`)
          : [
              `- 根因排序（80/20）：优先治理由口径冲突与查档等待导致的 Top 2 返工环节 #green`,
              `- 诊断验收口径：所有症结结论均须绑定真实样本编号与跨部门确认记录 #green`,
            ],
    };
  }

  if (templateKey === "consulting-s3-tradeoff") {
    const q1 = isCurrentStage
      ? stickies.filter((item) => item.impactScore >= 3 && item.riskScore <= 2)
      : [];
    const q2 = isCurrentStage
      ? stickies.filter((item) => item.impactScore >= 3 && item.riskScore >= 3)
      : [];
    const q3 = isCurrentStage
      ? stickies.filter((item) => item.impactScore <= 2 && item.riskScore <= 2)
      : [];
    const q4 = isCurrentStage
      ? stickies.filter((item) => item.impactScore <= 2 && item.riskScore >= 3)
      : [];
    return {
      "优先试点（高价值 · 低风险）":
        q1.length > 0
          ? formatBullets(q1, "高价值低风险试点场景")
          : [
              `- AI 规则速查与草稿副驾：围绕「${s.target}」只读检索并附带条款出处 #green`,
              `- 冲突预检标红：自动提示异常单据与口径冲突，交由一线 30 秒内确认 #green`,
            ],
      "严格设限（高价值 · 高风险）":
        q2.length > 0
          ? formatBullets(q2, "高价值高风险严格设限场景")
          : [
              `- 例外特批与对外承诺：涉及「${s.conflict}」的场景必须双人复核与留痕 #yellow`,
              `- 敏感数据关联查询：受「${s.redline}」约束，仅限脱敏摘要与受控内网运行 #yellow`,
            ],
      "非 AI SOP 替代（低价值 · 低风险）":
        q3.length > 0
          ? formatBullets(q3, "非 AI 标准化 SOP 替代项")
          : [
              `- 先用零模型方案：直接落地「${s.baseline}」，立即可消除常规查询等待 #blue`,
              `- 固定表单与速查卡：高频确定性规则优先固化为纸质/电子速查表 #blue`,
            ],
      "明确不做清单（低价值 · 高风险）":
        q4.length > 0
          ? formatBullets(q4, "明确不做清单")
          : [
              `- 严禁 AI 自动写回核心业务系统（严格遵守「${s.redline}」） #pink`,
              `- 严禁无人工签核直接向客户/外部承诺资金、赔付或合同变更 #pink`,
            ],
    };
  }

  if (templateKey === "consulting-s4-raci") {
    return {
      AI自主处理与建议范围: [
        `- 证据检索与比对：针对「${s.sceneName}」自动匹配最新规则并标出条款出处 #purple`,
        `- 候选草稿与风险标红：生成标准答复/核对草稿，低置信度自动标注待人工复核 #purple`,
      ],
      "AI 自主处理与建议范围": [
        `- 证据检索与比对：针对「${s.sceneName}」自动匹配最新规则并标出条款出处 #purple`,
        `- 候选草稿与风险标红：生成标准答复/核对草稿，低置信度自动标注待人工复核 #purple`,
      ],
      人类必审与最终拍板关口: [
        `- 最终签核责任（A）：所有对外答复、例外放行与争议裁决必须由一线/主管确认 #green`,
        `- 抽检与纠偏闭环（R）：业务骨干每日抽检 AI 建议准确率并修正过期规则 #green`,
      ],
      异常处理与值班升级路径: [
        `- 5 分钟升级通道：遇到「${s.conflict}」或系统超时，一键转接当班主管/副理裁决 #yellow`,
        `- 无缝人工兜底：AI 置信度不足或网络中断时，立即切回「${s.baseline}」继续履约 #yellow`,
      ],
      零写回与不可触碰红线:
        itOrRisk.length > 0
          ? [
              ...itOrRisk.slice(0, 2).map(cleanBullet),
              `- 零写回技术铁律：核心业务库仅开放只读视图，AI 无任何写权限与删改接口 #pink`,
            ]
          : [
              `- 绝对业务红线：${s.redline} #pink`,
              `- 隐私合规铁律：严禁明文 PII 与商业机密外传，全链路保留不可篡改操作日志 #pink`,
            ],
    };
  }

  if (templateKey === "consulting-s5-pilot") {
    return {
      试点验收指标与基线对比: [
        `- 效率与准确率门槛：围绕「${s.target}」，对比「${s.baseline}」实测净提效幅度 #yellow`,
        `- 全量样本统计：连续 14 天影子运行，统计全部真实工单分母且引用准确率 ≥ 95% #yellow`,
      ],
      灰度范围与风控护栏: [
        `- 受控灰度范围：在「${s.sceneName}」痛点最集中的 1-2 个班组/门店先行试跑 #blue`,
        `- 运行期风控护栏：严格执行「${s.redline}」，只读隔离并开启异常熔断告警 #blue`,
      ],
      "≤300s 人工回滚与断网预案": [
        `- 300 秒回滚实测：现场演练关闭 AI 入口，5 分钟内无缝切回「${s.baseline}」人工履约 #pink`,
        `- 断网/宕机兜底：现场常备离线速查卡与值班升级联系人，确保业务零中断 #pink`,
      ],
      跨角色试运行签核结论:
        isCurrentStage && outputs.length > 0
          ? formatBullets(outputs, "跨角色试运行签核结论")
          : [
              `- 三方联合放行：一线骨干 + 业务负责人 + IT 风控共同签认试运行报告 #green`,
              `- 零红线事故准入：未发生违规写回、PII 泄露或超 SLA 客诉方可进入第 6 步接管 #green`,
            ],
    };
  }

  // consulting-s6-handover
  return {
    客户团队自运维清单: [
      `- 客户内训与接棒：指定客户业务负责人与 2 名骨干接管日常答疑、规则更新与周度复盘 #green`,
      `- 7 天纯独立运行演练：在无外部顾问介入下完整跑通「${s.sceneName}」日常与异常处理 #green`,
    ],
    知识库与模板资产移交: [
      `- 规则库与样本移交：完整交付脱敏案例库、提示词模板及「${s.baseline}」速查手册 #yellow`,
      `- 可打印标准件归档：移交 A4 高管简报、A3 现场操作蓝图与 A1 作战室看板源文件 #yellow`,
    ],
    顾问账号与权限回收核验: [
      `- 顾问权限 100% 回收：注销外部顾问临时账号与只读令牌，由 IT 出具回收审计截屏 #pink`,
      `- 红线审计交接：移交「${s.redline}」持续监控清单，纳入客户常规安全巡检 #pink`,
    ],
    "30-60-90 天客户自主迭代计划": [
      `- 30 天稳态扩点：按「${s.target}」验收口径复制到同类型班组/门店 #blue`,
      `- 60-90 天自主进化：客户团队按月沉淀误判样本、迭代规则库并拓展相邻高频场景 #blue`,
    ],
  };
}

/**
 * Compiles live consulting board stickies & stage context into a valid
 * ` ```canvas ` Markdown block for `@repo/fabric-markdown`.
 */
export function buildConsultingTemplateMarkdown(params: {
  readonly templateKey: string;
  readonly projectTitle: string;
  readonly industryLabel: string;
  readonly stageQuestion: string;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly currentStageOrder?: number;
}): string {
  ensureConsultingFabricTemplatesRegistered();
  const {
    templateKey,
    projectTitle,
    industryLabel,
    stageQuestion,
    stickies,
    currentStageOrder,
  } = params;

  const inputs = stickies.filter((s) => s.ioRole === "input");
  const cocreation = stickies.filter((s) => s.ioRole === "cocreation");
  const outputs = stickies.filter((s) => s.ioRole === "output");
  const itOrRisk = stickies.filter(
    (s) =>
      s.teamTag === "client_it" ||
      (s.blockingObjection !== null && !s.blockingObjection.resolved),
  );
  const painInputs = inputs.filter((s) => !itOrRisk.includes(s));
  const nonAiOrCocreation = [
    ...cocreation,
    ...stickies.filter((s) => s.isNonAiBaseline && !cocreation.includes(s)),
  ];

  const signals = extractBoardStrategicSignals({
    projectTitle,
    industryLabel,
    stageQuestion,
    painInputs,
    itOrRisk,
    nonAiOrCocreation,
    outputs,
    stickies,
  });

  const lines: string[] = ["```canvas", `template: ${templateKey}`];

  if (templateKey.startsWith("consulting-s")) {
    const spec = getTemplate(templateKey);
    const fields = spec?.fields ?? ["项目名称", "行业场景", "本步核心问题"];
    const tplMeta = CONSULTING_FABRIC_TEMPLATE_CATALOG.find(
      (item) => item.key === templateKey,
    );
    const isCurrentStage =
      currentStageOrder === undefined ||
      tplMeta?.stageOrder === undefined ||
      tplMeta.stageOrder === currentStageOrder;
    const headerFocus = isCurrentStage
      ? stageQuestion
      : (tplMeta?.subtitleZh ?? stageQuestion);

    lines.push(`${fields[0] ?? "项目名称"}: ${projectTitle}`);
    lines.push(`${fields[1] ?? "行业场景"}: ${industryLabel}`);
    lines.push(`${fields[2] ?? "本步核心问题"}: ${headerFocus}`);
    lines.push("");

    const sectionNames = spec?.sections.map((s) => s.name) ?? [];
    appendSectionMap(
      lines,
      sectionNames,
      buildConsultingStageSections({
        templateKey,
        isCurrentStage,
        signals,
        inputs,
        painInputs,
        itOrRisk,
        nonAiOrCocreation,
        outputs,
        stickies,
      }),
    );
  } else {
    const spec = getTemplate(templateKey);
    const sectionNames = spec?.sections.map((s) => s.name) ?? [];
    lines.push("");

    if (templateKey === "pestel") {
      appendSectionMap(
        lines,
        sectionNames.length > 0
          ? sectionNames
          : ["政治因素", "经济因素", "社会因素", "技术因素", "环境因素", "法律因素"],
        buildPestelSections(signals),
      );
    } else if (templateKey === "swot") {
      appendSectionMap(
        lines,
        sectionNames.length > 0 ? sectionNames : ["优势", "劣势", "机会", "威胁"],
        buildSwotSections(
          signals,
          outputs.filter((s) => s.status === "accepted"),
          painInputs,
          outputs.filter((s) => s.status !== "accepted"),
          itOrRisk,
        ),
      );
    } else if (templateKey === "ai-strategy") {
      appendSectionMap(
        lines,
        sectionNames,
        buildAiStrategySections(signals),
      );
    } else if (templateKey === "bmc") {
      appendSectionMap(lines, sectionNames, buildBmcSections(signals));
    } else if (templateKey === "mvp") {
      appendSectionMap(lines, sectionNames, buildMvpSections(signals));
    } else {
      appendSectionMap(lines, sectionNames, {});
    }
  }

  lines.push("```");
  return lines.join("\n");
}
