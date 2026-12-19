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

function cleanBullet(sticky: CIB.ConsultingStickyNote): string {
  const title = sticky.title
    .replace(/^\[AI[^\]]*\]\s*/i, "")
    .replace(/^输出[①②③④]\s*/, "")
    .replace(/^输入[①②③④]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  const body = sticky.body.replace(/\s+/g, " ").trim();
  const summary =
    title.length > 20 ? `${title.slice(0, 19)}…` : title;
  const detail = body.length > 26 ? `${body.slice(0, 25)}…` : body;
  return `- ${summary}：${detail} ${stickyColorTag(sticky)}`;
}

function formatBullets(
  items: readonly CIB.ConsultingStickyNote[],
  fallbackLine: string,
): string[] {
  if (items.length === 0) return [`- ${fallbackLine} #gray`];
  return items.slice(0, 6).map(cleanBullet);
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
}): string {
  ensureConsultingFabricTemplatesRegistered();
  const { templateKey, projectTitle, industryLabel, stageQuestion, stickies } =
    params;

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

  const lines: string[] = ["```canvas", `template: ${templateKey}`];

  if (templateKey.startsWith("consulting-s")) {
    const spec = getTemplate(templateKey);
    const fields = spec?.fields ?? ["项目名称", "行业场景", "本步核心问题"];
    lines.push(`${fields[0] ?? "项目名称"}: ${projectTitle}`);
    lines.push(`${fields[1] ?? "行业场景"}: ${industryLabel}`);
    lines.push(`${fields[2] ?? "本步核心问题"}: ${stageQuestion}`);
    lines.push("");

    const sectionNames = spec?.sections.map((s) => s.name) ?? [];
    if (templateKey === "consulting-s3-tradeoff") {
      const q1 = stickies.filter((s) => s.impactScore >= 3 && s.riskScore <= 2);
      const q2 = stickies.filter((s) => s.impactScore >= 3 && s.riskScore >= 3);
      const q3 = stickies.filter((s) => s.impactScore <= 2 && s.riskScore <= 2);
      const q4 = stickies.filter((s) => s.impactScore <= 2 && s.riskScore >= 3);
      const buckets = [q1, q2, q3, q4];
      sectionNames.forEach((secName, idx) => {
        lines.push(`## ${secName}`);
        lines.push(
          ...formatBullets(buckets[idx] ?? [], "待补充本象限候选项"),
        );
        lines.push("");
      });
    } else {
      const buckets = [
        painInputs.length > 0 ? painInputs : inputs,
        itOrRisk.length > 0 ? itOrRisk : inputs.slice(1),
        nonAiOrCocreation,
        outputs,
      ];
      sectionNames.forEach((secName, idx) => {
        lines.push(`## ${secName}`);
        lines.push(...formatBullets(buckets[idx] ?? [], "点击上方或右侧补充内容"));
        lines.push("");
      });
    }
  } else if (templateKey === "swot") {
    lines.push("");
    lines.push("## 优势");
    lines.push(
      ...formatBullets(
        outputs.filter((s) => s.status === "accepted"),
        "已验证的现场基线与业务优势",
      ),
    );
    lines.push("");
    lines.push("## 劣势");
    lines.push(...formatBullets(painInputs, "当前一线高频返工与人工瓶颈"));
    lines.push("");
    lines.push("## 机会");
    lines.push(
      ...formatBullets(
        outputs.filter((s) => s.status !== "accepted"),
        "高价值低风险 AI 试点场景",
      ),
    );
    lines.push("");
    lines.push("## 威胁");
    lines.push(...formatBullets(itOrRisk, "系统禁写红线与跨部门顾虑"));
  } else {
    const spec = getTemplate(templateKey);
    const sections = spec?.sections ?? [];
    lines.push("");
    sections.forEach((sec, idx) => {
      lines.push(`## ${sec.name}`);
      const slice =
        stickies.length > 0
          ? [stickies[idx % stickies.length]!]
          : [];
      lines.push(...formatBullets(slice, `${sec.name}待补充`));
      lines.push("");
    });
  }

  lines.push("```");
  return lines.join("\n");
}
