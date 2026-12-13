import { createHash } from "node:crypto";
import {
  formatTimestampLabel,
  type TranscriptSegment,
  type TranscriptSummaryResult,
} from "./transcript-summary-engine";

export const CANVAS_TEMPLATE_IDS = [
  "mind_map",
  "affinity_diagram",
  "swot",
  "customer_journey",
  "action_board",
  "flowchart",
] as const;

export type TranscriptCanvasTemplateId = (typeof CANVAS_TEMPLATE_IDS)[number];

export interface TranscriptSkillCatalogEntry {
  skillId: string;
  name: string;
  orgId: string;
  keywords: string[];
  enabled: boolean;
}

export interface RecommendedTranscriptSkill {
  skillId: string;
  name: string;
  score: number;
  matchedKeywords: string[];
}

export interface TranscriptCanvasNode {
  id: string;
  label: string;
  group: string;
  x: number;
  y: number;
  sourceSegmentId?: string;
}

export interface TranscriptCanvasEdge {
  from: string;
  to: string;
}

export interface GeneratedTranscriptCanvas {
  templateId: TranscriptCanvasTemplateId;
  title: string;
  nodes: TranscriptCanvasNode[];
  edges: TranscriptCanvasEdge[];
  mermaid: string;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d{1,3}[-\s]?)?\d{3,4}[-\s]?\d{3,4}[-\s]?\d{3,4}/g;

function redactPiiText(text: string): string {
  return text.replace(EMAIL_RE, "[REDACTED_EMAIL]").replace(PHONE_RE, "[REDACTED_PHONE]");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Recommends enabled org-visible WorkspaceX Skills ranked by keyword match against transcript content. */
export function recommendSkillsForTranscript(
  segments: readonly TranscriptSegment[],
  catalog: readonly TranscriptSkillCatalogEntry[],
  options: { orgId: string; limit?: number },
): RecommendedTranscriptSkill[] {
  const fullText = segments.map((s) => s.text).join(" ").toLowerCase();
  const scored: RecommendedTranscriptSkill[] = [];

  for (const skill of catalog) {
    if (!skill.enabled) continue;
    if (skill.orgId !== "platform" && skill.orgId !== options.orgId) continue;
    const matchedKeywords: string[] = [];
    for (const kw of skill.keywords) {
      const clean = kw.trim().toLowerCase();
      if (!clean) continue;
      const hit = /^[a-z0-9_-]+$/i.test(clean)
        ? new RegExp(`\\b${escapeRegExp(clean)}\\b`, "i").test(fullText)
        : fullText.includes(clean);
      if (hit) matchedKeywords.push(kw);
    }
    if (matchedKeywords.length > 0) {
      scored.push({
        skillId: skill.skillId,
        name: skill.name,
        score: matchedKeywords.length * 10,
        matchedKeywords,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.skillId.localeCompare(b.skillId));
  return options.limit !== undefined ? scored.slice(0, options.limit) : scored;
}

/** Builds a token-budgeted, provenance-tagged Skill invocation payload from transcript & summary. */
export function buildTranscriptSkillInvocationPack(params: {
  orgId: string;
  sessionId: string;
  skillId: string;
  segments: readonly TranscriptSegment[];
  summary: TranscriptSummaryResult;
  maxChars: number;
  redactPii?: boolean;
}): {
  ready: boolean;
  skillId: string;
  promptPayload: string;
  truncated: boolean;
  invocationHash: string;
  provenance: { orgId: string; sessionId: string; segmentCount: number };
} {
  if (params.segments.length === 0) {
    return {
      ready: false,
      skillId: params.skillId,
      promptPayload: "",
      truncated: false,
      invocationHash: createHash("sha256").update("empty").digest("hex").slice(0, 16),
      provenance: { orgId: params.orgId, sessionId: params.sessionId, segmentCount: 0 },
    };
  }

  const rawTranscript = params.segments
    .map((s) => `${formatTimestampLabel(s.timestampMs)} ${s.speaker}: ${s.text}`)
    .join("\n");
  let combined = `Skill: ${params.skillId}\n\n${params.summary.markdown}\n## Transcript\n${rawTranscript}`;
  if (params.redactPii) {
    combined = redactPiiText(combined);
  }

  let truncated = false;
  if (combined.length > params.maxChars) {
    combined = combined.slice(0, Math.max(0, params.maxChars));
    truncated = true;
  }

  const invocationHash = createHash("sha256")
    .update(`${params.orgId}:${params.sessionId}:${params.skillId}:${combined}`)
    .digest("hex")
    .slice(0, 16);

  return {
    ready: true,
    skillId: params.skillId,
    promptPayload: combined,
    truncated,
    invocationHash,
    provenance: {
      orgId: params.orgId,
      sessionId: params.sessionId,
      segmentCount: params.segments.length,
    },
  };
}

function safeMermaidLabel(text: string): string {
  return text.replace(/["[\]()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 64) || "Node";
}

function buildMermaidFromGraph(
  direction: "LR" | "TD",
  nodes: readonly TranscriptCanvasNode[],
  edges: readonly TranscriptCanvasEdge[],
): string {
  const lines = [`flowchart ${direction}`];
  for (const n of nodes) {
    lines.push(`  ${n.id}["${safeMermaidLabel(n.label)}"]`);
  }
  for (const e of edges) {
    lines.push(`  ${e.from} --> ${e.to}`);
  }
  return lines.join("\n");
}

/** Transforms a transcript summary into a non-overlapping 2D Canvas/Whiteboard layout + Mermaid diagram. */
export function generateCanvasTemplateFromTranscript(
  templateId: TranscriptCanvasTemplateId,
  title: string,
  summary: TranscriptSummaryResult,
): GeneratedTranscriptCanvas {
  const cleanTitle = title.trim() || "Transcript Board";
  if (!summary.hasContent || summary.bullets.length === 0) {
    const root: TranscriptCanvasNode = { id: "n0", label: cleanTitle, group: "root", x: 0, y: 0 };
    return {
      templateId,
      title: cleanTitle,
      nodes: [root],
      edges: [],
      mermaid: buildMermaidFromGraph("LR", [root], []),
    };
  }

  const nodes: TranscriptCanvasNode[] = [];
  const edges: TranscriptCanvasEdge[] = [];

  if (templateId === "mind_map") {
    nodes.push({ id: "root", label: cleanTitle, group: "root", x: 0, y: 0 });
    summary.bullets.slice(0, 8).forEach((b, idx) => {
      const id = `b${idx + 1}`;
      nodes.push({ id, label: b.text, group: "branch", x: 320, y: (idx - 3) * 110, sourceSegmentId: b.segmentId });
      edges.push({ from: "root", to: id });
    });
    return { templateId, title: cleanTitle, nodes, edges, mermaid: buildMermaidFromGraph("LR", nodes, edges) };
  }

  if (templateId === "affinity_diagram") {
    const groups: Array<{ key: string; heading: string; x: number; items: typeof summary.bullets }> = [
      { key: "decisions", heading: "Decisions", x: 0, items: summary.decisions },
      { key: "actions", heading: "Action Items", x: 320, items: summary.actionItems },
      { key: "risks", heading: "Risks & Pain Points", x: 640, items: summary.risks },
    ];
    for (const g of groups) {
      const headId = `col_${g.key}`;
      nodes.push({ id: headId, label: g.heading, group: g.key, x: g.x, y: 0 });
      g.items.forEach((item, idx) => {
        const nid = `${g.key}_${idx + 1}`;
        nodes.push({ id: nid, label: item.text, group: g.key, x: g.x, y: (idx + 1) * 120, sourceSegmentId: item.segmentId });
        edges.push({ from: headId, to: nid });
      });
    }
    return { templateId, title: cleanTitle, nodes, edges, mermaid: buildMermaidFromGraph("TD", nodes, edges) };
  }

  if (templateId === "action_board") {
    nodes.push({ id: "col_todo", label: "To Do", group: "kanban", x: 0, y: 0 });
    nodes.push({ id: "col_done", label: "Completed", group: "kanban", x: 340, y: 0 });
    summary.actionItems.forEach((a, idx) => {
      const id = `act_${idx + 1}`;
      nodes.push({
        id,
        label: `[${a.owner ?? "Unassigned"}] ${a.text}`,
        group: "actions",
        x: 0,
        y: (idx + 1) * 110,
        sourceSegmentId: a.segmentId,
      });
      edges.push({ from: "col_todo", to: id });
    });
    return { templateId, title: cleanTitle, nodes, edges, mermaid: buildMermaidFromGraph("TD", nodes, edges) };
  }

  if (templateId === "swot") {
    const quads = [
      { id: "q_s", label: "Strengths", x: 0, y: 0 },
      { id: "q_w", label: "Weaknesses", x: 360, y: 0 },
      { id: "q_o", label: "Opportunities", x: 0, y: 300 },
      { id: "q_t", label: "Threats", x: 360, y: 300 },
    ];
    for (const q of quads) nodes.push({ ...q, group: "swot" });
    summary.decisions.forEach((d, idx) => {
      const id = `s_${idx + 1}`;
      nodes.push({ id, label: d.text, group: "opportunities", x: 0, y: 400 + idx * 90, sourceSegmentId: d.segmentId });
      edges.push({ from: "q_o", to: id });
    });
    summary.risks.forEach((r, idx) => {
      const id = `t_${idx + 1}`;
      nodes.push({ id, label: r.text, group: "threats", x: 360, y: 400 + idx * 90, sourceSegmentId: r.segmentId });
      edges.push({ from: "q_t", to: id });
    });
    return { templateId, title: cleanTitle, nodes, edges, mermaid: buildMermaidFromGraph("TD", nodes, edges) };
  }

  // customer_journey or flowchart: sequential connected stages
  const steps = summary.bullets.slice(0, 8);
  steps.forEach((b, idx) => {
    const id = `step_${idx + 1}`;
    nodes.push({ id, label: b.text, group: templateId, x: idx * 280, y: 0, sourceSegmentId: b.segmentId });
    if (idx > 0) edges.push({ from: `step_${idx}`, to: id });
  });
  return { templateId, title: cleanTitle, nodes, edges, mermaid: buildMermaidFromGraph("LR", nodes, edges) };
}

function sanitizeCsvCell(raw: string): string {
  let text = raw;
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** Exports extracted transcript action items to UTF-8 BOM formula-safe CSV with optional PII redaction. */
export function exportTranscriptActionsCsv(
  summary: TranscriptSummaryResult,
  options?: { redactPii?: boolean },
): string {
  const lines = ["segment_id,timestamp,owner,action"];
  for (const a of summary.actionItems) {
    const rawAction = a.text.replace(/^(?:action|todo|next step|待办|行动项)\s*[:：]\s*/i, "");
    const action = options?.redactPii ? redactPiiText(rawAction) : rawAction;
    lines.push(
      [
        a.segmentId,
        formatTimestampLabel(a.timestampMs),
        a.owner ?? "Unassigned",
        action,
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

/** Exports full transcript synthesis (YAML frontmatter + summary + speakers + optional Mermaid canvas). */
export function exportTranscriptSynthesisMarkdown(params: {
  title: string;
  sessionId: string;
  summary: TranscriptSummaryResult;
  canvas?: GeneratedTranscriptCanvas;
  redactPii?: boolean;
}): string {
  const bodyLines: string[] = [
    "---",
    `title: ${params.title}`,
    `sessionId: ${params.sessionId}`,
    `template: ${params.summary.templateId}`,
    "---",
    "",
    params.summary.markdown.trim(),
  ];

  if (params.summary.speakers.length > 0) {
    bodyLines.push("", "## Speakers");
    for (const s of params.summary.speakers) {
      bodyLines.push(`- **${s.speaker}**: ${s.turns} turns (${s.sharePct}%)`);
    }
  }

  if (params.canvas) {
    bodyLines.push("", `## Canvas View (${params.canvas.templateId})`, "```mermaid", params.canvas.mermaid, "```");
  }

  const raw = `${bodyLines.join("\n")}\n`;
  return params.redactPii ? redactPiiText(raw) : raw;
}
