"use client";

import {
  extractMermaidBlocks,
  getTemplate,
  registerTemplate,
  templateToModel,
  type TemplateSpec,
} from "@repo/fabric-markdown";
import {
  formatTranscriptTimestamp,
  type CitedTranscriptInsightItem,
  type GeneratedTranscriptCanvas,
  type PersonalTranscriptionSynthesisOutput,
  type TranscriptCanvasTemplateId,
} from "./transcript-local-synthesis";

const REC_WORKSHOP_SPECS: readonly TemplateSpec[] = [
  {
    key: "rec-affinity",
    title: "录音洞察亲和图 · Transcript Affinity Workshop",
    footer: "WorkspaceX Recording Studio · 固定 4:3 便签聚类 · 原话时间锚点溯源",
    fields: ["录音主题", "发言角色", "定稿原声"],
    headerRect: { x: 820, y: 108, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 196, h: 147, perRow: 3 },
    sectionColors: [2, 3, 1, 0],
    sections: [
      {
        name: "核心拍板决策",
        x: 430,
        y: 350,
        w: 740,
        h: 350,
        stickyColor: "#bbf7d0",
      },
      {
        name: "关键行动待办",
        x: 1210,
        y: 350,
        w: 740,
        h: 350,
        stickyColor: "#fef08a",
      },
      {
        name: "风险与阻塞痛点",
        x: 430,
        y: 730,
        w: 740,
        h: 350,
        stickyColor: "#fbcfe8",
      },
      {
        name: "HMW 机会与待澄清",
        x: 1210,
        y: 730,
        w: 740,
        h: 350,
        stickyColor: "#e9d5ff",
      },
    ],
  },
  {
    key: "rec-action-board",
    title: "会后执行看板 · RACI Action & Decision Kanban",
    footer: "WorkspaceX Recording Studio · 责任人/优先级/截止窗口可执行看板",
    fields: ["录音主题", "关键责任人", "治理核验"],
    headerRect: { x: 820, y: 108, w: 1520, h: 72 },
    fieldsPerRow: 3,
    sticky: { w: 204, h: 144, perRow: 2 },
    sectionColors: [1, 3, 2],
    sections: [
      {
        name: "立即推进 P0",
        x: 315,
        y: 520,
        w: 486,
        h: 640,
        stickyColor: "#fbcfe8",
      },
      {
        name: "计划跟进 P1-P2",
        x: 820,
        y: 520,
        w: 486,
        h: 640,
        stickyColor: "#fef08a",
      },
      {
        name: "已拍板共识基线",
        x: 1325,
        y: 520,
        w: 486,
        h: 640,
        stickyColor: "#bbf7d0",
      },
    ],
  },
];

let recSpecsRegistered = false;

export function ensureTranscriptFabricTemplatesRegistered(): void {
  if (recSpecsRegistered) return;
  for (const spec of REC_WORKSHOP_SPECS) {
    if (!getTemplate(spec.key)) {
      registerTemplate(spec);
    }
  }
  recSpecsRegistered = true;
}

export function canMountInteractiveFabricCanvas(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext?.("2d"));
  } catch {
    return false;
  }
}

function cleanText(raw: string, maxLen = 44): string {
  const stripped = raw
    .replace(
      /^(?:decision|decided|agreed|action|action item|todo|next step|risk|blocker|concern|pain point|issue|dependency|assumption|结论|决策|决议|待办|行动项|风险|风险提示|阻塞|痛点|问题)(?:\s*[（(][^）)]*[）)])?\s*[:：]\s*/i,
      "",
    )
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return "待补充要点";
  return stripped.length > maxLen ? `${stripped.slice(0, maxLen - 1)}…` : stripped;
}

function formatStickyBullet(
  item: CitedTranscriptInsightItem,
  colorTag: "#green" | "#yellow" | "#pink" | "#purple" | "#blue" | "#gray",
  includeOwner = false,
): string {
  const ts = formatTranscriptTimestamp(item.timestampMs);
  const owner = includeOwner && item.owner ? `@${item.owner} ` : "";
  const due = includeOwner && item.dueWindow ? `（${item.dueWindow}）` : "";
  const body = cleanText(item.text, 40).replace(/#/g, "");
  return `- ${ts} ${owner}${body}${due} ${colorTag}`;
}

function safeMindmapToken(raw: string, maxLen = 30): string {
  const cleaned = cleanText(raw, maxLen)
    .replace(/[()[\]{}"'`#:;|\\<>]/g, " ")
    .replace(/^[-+*]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "议题节点";
}

function safeFlowchartLabel(raw: string, maxLen = 42): string {
  const cleaned = cleanText(raw, maxLen)
    .replace(/["[\](){}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "流程节点";
}

export interface TranscriptFabricMarkdownBundle {
  readonly fenceLang: "canvas" | "mermaid";
  readonly templateKey?: string;
  readonly markdown: string;
  readonly engineBadgeZh: string;
  readonly engineBadgeEn: string;
}

/**
 * Converts a synthesized transcript into a live `@repo/fabric-markdown` document:
 * - Workshop boards (`swot`, `affinity_diagram`, `action_board`, `customer_journey`) use interactive 4:3 sticky-note ```` ```canvas ```` templates.
 * - Structural diagrams (`mind_map`, `flowchart`) use interactive ```` ```mermaid ```` diagrams rendered on Fabric.js.
 */
export function buildTranscriptFabricMarkdown(params: {
  readonly templateId: TranscriptCanvasTemplateId;
  readonly title: string;
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly isZh: boolean;
}): TranscriptFabricMarkdownBundle {
  ensureTranscriptFabricTemplatesRegistered();

  const { templateId, synthesis, isZh } = params;
  const cleanTitle = params.title.trim() || (isZh ? "录音智能画布" : "Transcript Canvas");
  const decisions = synthesis.decisions;
  const actions = synthesis.actionItems;
  const risks = synthesis.risks;
  const hmw = synthesis.hmwQuestions;
  const questions = synthesis.openQuestions;
  const bullets = synthesis.bullets;

  if (templateId === "swot") {
    const strengths = (decisions.length > 0 ? decisions : bullets.slice(0, 2))
      .slice(0, 4)
      .map((item) => formatStickyBullet(item, "#green"));
    const weaknesses = (risks.length > 0 ? risks : bullets.slice(2, 4))
      .slice(0, 4)
      .map((item) => formatStickyBullet(item, "#yellow"));
    const opportunities = (hmw.length > 0 ? hmw : actions.slice(0, 3))
      .slice(0, 4)
      .map((item) => formatStickyBullet(item, "#purple"));
    const threats = (questions.length > 0 ? questions : risks.slice(1, 4))
      .slice(0, 4)
      .map((item) => formatStickyBullet(item, "#pink"));

    const lines = [
      "```canvas",
      "模板: swot",
      "",
      "## 优势",
      ...(strengths.length > 0 ? strengths : [`- ${isZh ? "已达成核心议题共识基线" : "Aligned core baseline"} #green`]),
      "",
      "## 劣势",
      ...(weaknesses.length > 0 ? weaknesses : [`- ${isZh ? "待消解跨团队协作摩擦点" : "Pending workflow friction"} #yellow`]),
      "",
      "## 机会",
      ...(opportunities.length > 0 ? opportunities : [`- ${isZh ? "高杠杆优化与提效窗口" : "High-leverage opportunity"} #purple`]),
      "",
      "## 威胁",
      ...(threats.length > 0 ? threats : [`- ${isZh ? "需跟进外部依赖与边界风险" : "External dependency watch"} #pink`]),
      "```",
    ];
    return {
      fenceLang: "canvas",
      templateKey: "swot",
      markdown: lines.join("\n"),
      engineBadgeZh: "fabric-markdown 工作坊画布 · 4:3 便签可拖拽/双击改字",
      engineBadgeEn: "fabric-markdown Workshop Canvas · Draggable 4:3 Stickies",
    };
  }

  if (templateId === "affinity_diagram") {
    const speakerNames =
      synthesis.speakers.length > 0
        ? synthesis.speakers
            .slice(0, 3)
            .map((s) => s.speaker)
            .join(" / ")
        : isZh
          ? "参会发言人"
          : "Speakers";
    const decLines = (decisions.length > 0 ? decisions : bullets.slice(0, 2))
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#green"));
    const actLines = (actions.length > 0 ? actions : bullets.slice(1, 3))
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#yellow", true));
    const riskLines = (risks.length > 0 ? risks : questions.slice(0, 2))
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#pink"));
    const hmwLines = [...hmw.slice(0, 3), ...questions.slice(0, 2)]
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#purple"));

    const lines = [
      "```canvas",
      "模板: rec-affinity",
      `录音主题: ${cleanText(cleanTitle, 28)}`,
      `发言角色: ${cleanText(speakerNames, 28)}`,
      `定稿原声: ${synthesis.segments.length} 段（100% 锚定）`,
      "",
      "## 核心拍板决策",
      ...(decLines.length > 0 ? decLines : [`- ${isZh ? "暂无显式拍板句，可双击补充" : "Double-click to add decision"} #green`]),
      "",
      "## 关键行动待办",
      ...(actLines.length > 0 ? actLines : [`- ${isZh ? "双击或点＋便签补齐责任项" : "Add owned action sticky"} #yellow`]),
      "",
      "## 风险与阻塞痛点",
      ...(riskLines.length > 0 ? riskLines : [`- ${isZh ? "暂无高危阻塞项" : "No critical blockers"} #pink`]),
      "",
      "## HMW 机会与待澄清",
      ...(hmwLines.length > 0 ? hmwLines : [`- ${isZh ? "围绕核心议题探索改进机会" : "Explore HMW opportunities"} #purple`]),
      "```",
    ];
    return {
      fenceLang: "canvas",
      templateKey: "rec-affinity",
      markdown: lines.join("\n"),
      engineBadgeZh: "fabric-markdown 工作坊画布 · 4:3 便签可拖拽/换色/编辑",
      engineBadgeEn: "fabric-markdown Affinity Canvas · Interactive Stickies",
    };
  }

  if (templateId === "action_board") {
    const p0Items = actions.filter((a) => a.priority === "P0");
    const otherActions = actions.filter((a) => a.priority !== "P0");
    const colP0 = (p0Items.length > 0 ? p0Items : actions.slice(0, 2))
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#pink", true));
    const colPlan = (otherActions.length > 0 ? otherActions : bullets.slice(0, 3))
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#yellow", true));
    const colAgreed = (decisions.length > 0 ? decisions : hmw.slice(0, 2))
      .slice(0, 5)
      .map((it) => formatStickyBullet(it, "#green"));
    const owners = Array.from(new Set(actions.map((a) => a.owner).filter(Boolean)))
      .slice(0, 3)
      .join(" / ");

    const lines = [
      "```canvas",
      "模板: rec-action-board",
      `录音主题: ${cleanText(cleanTitle, 28)}`,
      `关键责任人: ${owners || (isZh ? "待指派责任人" : "Pending Owners")}`,
      `治理核验: #${synthesis.governance.transcriptSha256.slice(0, 8)}`,
      "",
      "## 立即推进 P0",
      ...(colP0.length > 0 ? colP0 : [`- ${isZh ? "暂无 P0 紧急阻塞待办" : "No urgent P0 actions"} #pink`]),
      "",
      "## 计划跟进 P1-P2",
      ...(colPlan.length > 0 ? colPlan : [`- ${isZh ? "按时间窗推进常规行动项" : "Scheduled follow-up items"} #yellow`]),
      "",
      "## 已拍板共识基线",
      ...(colAgreed.length > 0 ? colAgreed : [`- ${isZh ? "会议确认的验收标准与共识" : "Confirmed baseline decisions"} #green`]),
      "```",
    ];
    return {
      fenceLang: "canvas",
      templateKey: "rec-action-board",
      markdown: lines.join("\n"),
      engineBadgeZh: "fabric-markdown 行动看板 · 拖拽卡片调整优先级泳道",
      engineBadgeEn: "fabric-markdown Kanban · Drag Stickies Across Lanes",
    };
  }

  if (templateId === "customer_journey") {
    const phaseTitles = Array.from({ length: 5 }, (_, idx) => {
      const chap = synthesis.chapters[idx];
      if (chap) return cleanText(chap.title, 14);
      const stageLabelsZh = ["背景触发", "痛点暴露", "方案对齐", "执行落地", "复盘验收"];
      const stageLabelsEn = ["Trigger", "Friction", "Alignment", "Execution", "Verification"];
      return isZh ? stageLabelsZh[idx]! : stageLabelsEn[idx]!;
    });

    const lines: string[] = [
      "```canvas",
      "模板: journey-map",
      ...phaseTitles.map((p, idx) => `阶段${idx + 1}: ${p}`),
      "",
    ];

    for (let i = 0; i < 5; i++) {
      const phaseNum = i + 1;
      const seg = bullets[i] ?? bullets[bullets.length - 1];
      const riskItem = risks[i];
      const oppItem = actions[i] ?? decisions[i] ?? hmw[i % Math.max(1, hmw.length)];

      if (seg) {
        lines.push(`## 行为 · 阶段${phaseNum}`);
        lines.push(formatStickyBullet(seg, "#blue"));
        lines.push("");
        lines.push(`## 触点 · 阶段${phaseNum}`);
        lines.push(`- ${seg.owner ?? "Speaker"} ${formatTranscriptTimestamp(seg.timestampMs)} #yellow`);
        lines.push("");
      }
      if (riskItem) {
        lines.push(`## 痛点 · 阶段${phaseNum}`);
        lines.push(formatStickyBullet(riskItem, "#pink"));
        lines.push("");
      }
      if (oppItem) {
        lines.push(`## 机会 · 阶段${phaseNum}`);
        lines.push(formatStickyBullet(oppItem, "#green", true));
        lines.push("");
      }
    }
    lines.push("```");

    return {
      fenceLang: "canvas",
      templateKey: "journey-map",
      markdown: lines.join("\n"),
      engineBadgeZh: "fabric-markdown 用户旅程泳道 · 5 阶段 × 4 维交互画布",
      engineBadgeEn: "fabric-markdown Journey Swimlanes · 5 Phases × 4 Lanes",
    };
  }

  if (templateId === "mind_map") {
    const rootTitle = safeMindmapToken(cleanTitle, 24);
    const decBranch = (decisions.length > 0 ? decisions : bullets.slice(0, 2)).slice(0, 3);
    const actBranch = (actions.length > 0 ? actions : bullets.slice(2, 4)).slice(0, 3);
    const riskBranch = (risks.length > 0 ? risks : questions.slice(0, 2)).slice(0, 3);
    const topicBranch = synthesis.chapters.slice(0, 3);

    const lines = [
      "```mermaid",
      "mindmap",
      `  root((${rootTitle}))`,
    ];

    if (decBranch.length > 0) {
      lines.push(`    ${isZh ? "核心拍板决策" : "Decisions"}`);
      for (const d of decBranch) {
        lines.push(`      ${safeMindmapToken(d.text, 28)}`);
      }
    }
    if (actBranch.length > 0) {
      lines.push(`    ${isZh ? "行动责任矩阵" : "Action Items"}`);
      for (const a of actBranch) {
        const prefix = a.owner ? `${safeMindmapToken(a.owner, 10)} ` : "";
        lines.push(`      ${safeMindmapToken(`${prefix}${a.text}`, 28)}`);
      }
    }
    if (riskBranch.length > 0) {
      lines.push(`    ${isZh ? "风险与痛点" : "Risks"}`);
      for (const r of riskBranch) {
        lines.push(`      ${safeMindmapToken(r.text, 28)}`);
      }
    }
    if (topicBranch.length > 0) {
      lines.push(`    ${isZh ? "议题脉络" : "Chapters"}`);
      for (const c of topicBranch) {
        lines.push(`      ${safeMindmapToken(c.title, 26)}`);
      }
    }
    lines.push("```");

    return {
      fenceLang: "mermaid",
      markdown: lines.join("\n"),
      engineBadgeZh: "fabric-markdown 交互脑图 · 选中节点按 Tab/Enter 扩展分支",
      engineBadgeEn: "fabric-markdown Mindmap · Tab/Enter to Extend Branches",
    };
  }

  // Default / `flowchart`: rich business process & decision sequence flowchart
  const flowLines: string[] = ["```mermaid", "flowchart LR"];
  const rootLabel = safeFlowchartLabel(cleanTitle, 32);
  flowLines.push(`  start(["${rootLabel}"])`);

  const seqItems = synthesis.chapters.length > 1
    ? synthesis.chapters.slice(0, 4).map((c, idx) => ({
        id: `stage_${idx + 1}`,
        label: `${formatTranscriptTimestamp(c.startMs)} ${safeFlowchartLabel(c.title, 28)}`,
      }))
    : bullets.slice(0, 4).map((b, idx) => ({
        id: `stage_${idx + 1}`,
        label: `${formatTranscriptTimestamp(b.timestampMs)} ${safeFlowchartLabel(b.text, 30)}`,
      }));

  let prevId = "start";
  for (const st of seqItems) {
    flowLines.push(`  ${st.id}["${st.label}"]`);
    flowLines.push(`  ${prevId} --> ${st.id}`);
    prevId = st.id;
  }

  decisions.slice(0, 2).forEach((d, idx) => {
    const id = `dec_${idx + 1}`;
    flowLines.push(`  ${id}{{"${isZh ? "拍板" : "Decision"}: ${safeFlowchartLabel(d.text, 30)}"}}`);
    flowLines.push(`  ${prevId} --> ${id}`);
  });

  actions.slice(0, 3).forEach((a, idx) => {
    const id = `act_${idx + 1}`;
    const ownerPrefix = a.owner ? `@${safeFlowchartLabel(a.owner, 12)} · ` : "";
    flowLines.push(`  ${id}["${ownerPrefix}${safeFlowchartLabel(a.text, 30)}"]`);
    const fromNode = decisions.length > 0 ? `dec_${Math.min(idx + 1, Math.min(2, decisions.length))}` : prevId;
    flowLines.push(`  ${fromNode} --> ${id}`);
  });

  risks.slice(0, 2).forEach((r, idx) => {
    const id = `risk_${idx + 1}`;
    flowLines.push(`  ${id}["${isZh ? "风险门控" : "Risk"}: ${safeFlowchartLabel(r.text, 28)}"]`);
    flowLines.push(`  ${prevId} -.-> ${id}`);
  });

  flowLines.push("```");
  return {
    fenceLang: "mermaid",
    markdown: flowLines.join("\n"),
    engineBadgeZh: "fabric-markdown 交互流程图 · 自由拖拽节点/连线/双击编辑",
    engineBadgeEn: "fabric-markdown Flowchart · Drag Nodes, Connect & Double-Click Edit",
  };
}

function mapHexToCanvasGroup(colorHex: string | undefined, role: string | undefined): string {
  if (role === "section" || role === "header" || role === "title") return "root";
  const c = (colorHex ?? "").toLowerCase();
  if (c.includes("bbf7d0") || c.includes("dcfce7") || c.includes("green")) return "decisions";
  if (c.includes("fbcfe8") || c.includes("fee2e2") || c.includes("pink")) return "risks";
  if (c.includes("e9d5ff") || c.includes("ede9fe") || c.includes("purple")) return "hmw";
  if (c.includes("fef08a") || c.includes("fef3c7") || c.includes("yellow")) return "actions";
  return "branch";
}

/**
 * Extracts a positioned `GeneratedTranscriptCanvas` from the user's live (potentially edited)
 * `fabric-markdown` source so standalone Board materialization / insertion preserves in-place edits!
 */
export function extractCanvasFromFabricMarkdown(params: {
  readonly fabricMarkdown?: string;
  readonly templateId: TranscriptCanvasTemplateId;
  readonly title: string;
  readonly fallbackCanvas: GeneratedTranscriptCanvas;
}): GeneratedTranscriptCanvas {
  ensureTranscriptFabricTemplatesRegistered();

  const raw = params.fabricMarkdown?.trim();
  if (!raw) return params.fallbackCanvas;

  const blocks = extractMermaidBlocks(raw);
  const block = blocks[0];
  const code = block ? block.code : raw;
  const lang = block ? block.lang : /^\s*模板\s*[:：]/m.test(raw) ? "canvas" : "mermaid";

  if (lang === "canvas") {
    try {
      const model = templateToModel(code);
      const contentNodes = model.nodes.filter((n) => {
        const role = (n.data as { role?: string } | undefined)?.role;
        return (role === "sticky" || role === "section") && n.label.trim().length > 0;
      });
      if (contentNodes.length > 0) {
        const minX = Math.min(...contentNodes.map((n) => n.x));
        const minY = Math.min(...contentNodes.map((n) => n.y));
        const nodes: GeneratedTranscriptCanvas["nodes"] = contentNodes.map((n, idx) => {
          const data = n.data as { role?: string; color?: string } | undefined;
          const isSection = data?.role === "section";
          return {
            id: n.id || `fm_${idx + 1}`,
            label: isSection ? `【${n.label.trim()}】` : n.label.trim(),
            group: mapHexToCanvasGroup(data?.color, data?.role),
            x: Math.round((n.x - minX) * 0.88),
            y: Math.round((n.y - minY) * 0.88),
          };
        });
        return {
          templateId: params.templateId,
          title: params.title,
          nodes,
          edges: [],
          mermaid: raw,
        };
      }
    } catch {
      return params.fallbackCanvas;
    }
  }

  // Parse edited `mindmap` or `flowchart` lines if user modified nodes in-place
  const lines = code
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/g, ""))
    .filter((l) => l.trim().length > 0);

  if (lines[0]?.trim().startsWith("mindmap") && lines.length > 1) {
    const nodes: GeneratedTranscriptCanvas["nodes"] = [];
    const edges: GeneratedTranscriptCanvas["edges"] = [];
    const depthStack: Array<{ indent: number; id: string }> = [];
    let branchIdx = 0;

    lines.slice(1).forEach((line, idx) => {
      const indent = line.search(/\S/);
      const trimmed = line
        .trim()
        .replace(/^root\(\((.*)\)\)$/, "$1")
        .replace(/^root\[(.*)\]$/, "$1")
        .replace(/^\(\((.*)\)\)$/, "$1")
        .trim();
      if (!trimmed) return;
      const id = idx === 0 ? "mm_root" : `mm_${idx + 1}`;
      while (depthStack.length > 0 && depthStack[depthStack.length - 1]!.indent >= indent) {
        depthStack.pop();
      }
      const depth = depthStack.length;
      if (depth === 1) branchIdx += 1;
      nodes.push({
        id,
        label: trimmed,
        group: depth === 0 ? "root" : depth === 1 ? "decisions" : "actions",
        x: depth * 310,
        y: depth === 0 ? 180 : (idx - 1) * 115 + branchIdx * 20,
      });
      if (depthStack.length > 0) {
        edges.push({ from: depthStack[depthStack.length - 1]!.id, to: id });
      }
      depthStack.push({ indent, id });
    });

    if (nodes.length > 0) {
      return {
        templateId: params.templateId,
        title: params.title,
        nodes,
        edges,
        mermaid: raw,
      };
    }
  }

  if (/^(?:flowchart|graph)\b/i.test(lines[0]?.trim() ?? "")) {
    const nodeMap = new Map<string, { id: string; label: string }>();
    const edges: Array<{ from: string; to: string }> = [];
    for (const line of lines.slice(1)) {
      const trimmed = line.trim();
      for (const m of trimmed.matchAll(/([A-Za-z0-9_]+)\s*(?:\(\["([^"]+)"\]\)|\{\{"([^"]+)"\}\}|\["([^"]+)"\])/g)) {
        const id = m[1]!;
        const label = (m[2] ?? m[3] ?? m[4] ?? id).trim();
        nodeMap.set(id, { id, label });
      }
      const edgeMatch = /^([A-Za-z0-9_]+)\s*(?:-->|-\.->|==>)\s*([A-Za-z0-9_]+)/.exec(trimmed);
      if (edgeMatch) {
        const from = edgeMatch[1]!;
        const to = edgeMatch[2]!;
        if (!nodeMap.has(from)) nodeMap.set(from, { id: from, label: from });
        if (!nodeMap.has(to)) nodeMap.set(to, { id: to, label: to });
        edges.push({ from, to });
      }
    }
    if (nodeMap.size > 0) {
      const entries = Array.from(nodeMap.values());
      const nodes: GeneratedTranscriptCanvas["nodes"] = entries.map((n, idx) => ({
        id: n.id,
        label: n.label,
        group: n.id.startsWith("dec") ? "decisions" : n.id.startsWith("risk") ? "risks" : n.id.startsWith("act") ? "actions" : "root",
        x: (idx % 4) * 310,
        y: Math.floor(idx / 4) * 165,
      }));
      return {
        templateId: params.templateId,
        title: params.title,
        nodes,
        edges,
        mermaid: raw,
      };
    }
  }

  return params.fallbackCanvas;
}
