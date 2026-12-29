import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import * as C from "./research";
import type { z } from "zod";
type GuidedResearchRuntime = z.infer<typeof C.GuidedResearchRuntime>;

type Source = GuidedResearchRuntime["sources"][number];
export type ReportContent = { title: string; summary: string; introduction?: string; conclusion?: string; sections: { sectionId: string; body: string; sourceIds?: string[] }[] };
export type ReportReference = { number: number; title: string; url: string };
export type ReportDocument = { title: string; summary: string; introduction?: string; conclusion?: string; headings?: ReturnType<typeof C.guidedResearchReportFraming>["headings"]; sections: { sectionId: string; title: string; body: string }[]; references: ReportReference[]; unresolvedReferences?: number };
const reportMarkdown = unified().use(remarkParse).use(remarkGfm);
type MarkdownNode = { type: string; identifier?: string; value?: string; alt?: string | null; children?: MarkdownNode[] };

function markdownText(node: MarkdownNode): string {
  if (node.type === "html") return "";
  return node.value ?? node.alt ?? node.children?.map(markdownText).join("") ?? "";
}

export function researchReportCharacterCount(markdown: string): number {
  const definitions = new Map<string, MarkdownNode>();
  const referenced = new Set<string>();
  function visibleLength(node: MarkdownNode): number {
    if (node.type === "html") return 0;
    if (node.type === "footnoteDefinition" && node.identifier) {
      if (!definitions.has(node.identifier)) definitions.set(node.identifier, node);
      return 0;
    }
    if (node.type === "footnoteReference" && node.identifier) referenced.add(node.identifier);
    const text = node.value ?? node.alt;
    if (text !== undefined && text !== null) return Array.from(text).length;
    return node.children?.reduce((length, child) => length + visibleLength(child), 0) ?? 0;
  }
  let length = visibleLength(reportMarkdown.parse(markdown));
  for (const identifier of referenced) {
    for (const child of definitions.get(identifier)?.children ?? []) length += visibleLength(child);
  }
  return length;
}

export function reportSectionHeadings(markdown: string) {
  const headings: { index: number; title: string }[] = [];
  function visit(node: MarkdownNode) {
    if (node.type === "footnoteDefinition") return;
    if (node.type === "heading") {
      headings.push({ index: headings.length, title: markdownText(node).trim() });
      return;
    }
    node.children?.forEach(visit);
  }
  visit(reportMarkdown.parse(markdown));
  return headings;
}
// Citation-like examples inside inline/fenced code remain literal Markdown.
export function transformReportOutsideCode(text: string, transform: (part: string) => string): string {
  const code = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))|(`+)[^\n]*?\2/gm;
  let cursor = 0; let output = "";
  for (const match of text.matchAll(code)) {
    output += transform(text.slice(cursor, match.index)) + match[0]; cursor = match.index! + match[0].length;
  }
  return output + transform(text.slice(cursor));
}
export const citationHref = (number: number) => `#research-reference-${number}`;

/** Match ingestion normalization: canonical HTTP URL, no credentials or fragment. */
export function researchReferenceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    return url.toString();
  } catch { return null; }
}

/** One numbering pass shared by final rendering, provisional rendering and export. */
export function researchReportDocument(report: ReportContent, sources: Source[], outline: GuidedResearchRuntime["outline"], options: { provisional?: boolean; aliases?: { alias: string; sourceId: string }[]; brief?: GuidedResearchRuntime["brief"] } = {}): ReportDocument {
  // Repair only the old deterministic framing, never rewrite authored report prose.
  if (options.brief && report.title === "尚未验证的研究草稿 / Unverified research draft") {
    const framing = C.guidedResearchReportFraming(options.brief);
    const zh = C.guidedResearchReportFraming({ topic: "主题", goal: "", focus: "" });
    const en = C.guidedResearchReportFraming({ topic: "Topic", goal: "", focus: "" });
    report = { ...report, title: framing.title, sections: report.sections.map((section) => ({ ...section, body: section.body
      .replaceAll(zh.gap + en.gap, framing.gap)
      .replaceAll("待核实问题 / Unanswered question: ", framing.questionPrefix)
      .replaceAll("…[问题摘录，余文省略 / remainder omitted]", framing.omitted) })) };
    for (const field of ["summary", "introduction", "conclusion"] as const) {
      if (report[field] === zh[field] + en[field]) report[field] = framing[field];
    }
  }
  const framing = C.guidedResearchReportFraming(options.brief ?? { topic: report.title, goal: report.summary, focus: report.introduction ?? "" });
  const chinese = framing.language === "Chinese";
  const unavailable = chinese ? "〔来源不可用〕" : "[Source unavailable]";
  const accepted = new Map(sources.filter((source) => source.decision === "accepted").map((source) => [source.id, source]));
  const aliases = new Map<string, string | null>();
  for (const item of options.provisional ? options.aliases ?? [] : []) {
    aliases.set(item.alias, aliases.has(item.alias) && aliases.get(item.alias) !== item.sourceId ? null : item.sourceId);
  }
  let unresolvedReferences = 0;
  const references: ReportReference[] = [];
  const byUrl = new Map<string, ReportReference>();
  function reference(id: string): ReportReference | null {
    const source = accepted.get(id) ?? accepted.get(aliases.get(id) ?? ""); const url = source && researchReferenceUrl(source.url);
    if (!source || !url) return null;
    let item = byUrl.get(url);
    if (!item) { item = { number: references.length + 1, title: source.title, url }; references.push(item); byUrl.set(url, item); }
    return item;
  }
  function content(body: string, fallback: string[] = []): string {
    let markers = false;
    let text = C.mapGuidedResearchCitations(body, (id) => {
      markers = true; const item = reference(id);
      if (item) return `[${item.number}](${citationHref(item.number)})`;
      unresolvedReferences++;
      return options.provisional ? "" : unavailable;
    }, () => { unresolvedReferences++; return options.provisional ? "" : unavailable; });
    if (!markers && fallback.length) {
      const used = new Set<number>(); const links: string[] = [];
      let missing = 0;
      for (const id of new Set(fallback)) {
        const item = reference(id);
        if (!item) { missing++; continue; }
        if (!used.has(item.number)) { used.add(item.number); links.push(`[${item.number}](${citationHref(item.number)})`); }
      }
      unresolvedReferences += missing;
      if (missing && !options.provisional) links.push(unavailable);
      if (links.length) text += `\n\n${chinese ? "本节来源" : "Section sources"} ${links.join(" ")}`;
    }
    return text;
  }
  const summary = content(report.summary);
  const introduction = report.introduction ? content(report.introduction) : undefined;
  const sections = report.sections.map((section) => ({ sectionId: section.sectionId, title: outline.find((item) => item.id === section.sectionId)?.title ?? (chinese ? "研究章节" : "Research chapter"), body: content(section.body, section.sourceIds) }));
  const conclusion = report.conclusion ? content(report.conclusion) : undefined;
  const headings = framing.headings;
  return { title: report.title, summary, headings, ...(introduction ? { introduction } : {}), ...(conclusion ? { conclusion } : {}), sections, references, ...(unresolvedReferences ? { unresolvedReferences } : {}) };
}

// The reader and exported files use the report language and a stable time
// zone, independent of the browser/server locale and the export worker host.
export function researchReportStamp(state: Pick<GuidedResearchRuntime, "version" | "brief" | "reportTimeline" | "reportEditedAt">) {
  const zh = C.guidedResearchReportFraming(state.brief).language === "Chinese";
  const validation = state.reportTimeline?.find(step => step.stage === "validation" && step.status === "completed");
  const labels = [(zh ? "工作区 v" : "Workspace v") + state.version];
  for (const [label, value] of [[zh ? "生成于" : "Generated", validation?.finishedAt], [zh ? "修改于" : "Edited", state.reportEditedAt]] as const) {
    if (!value || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) continue;
    const instant = Date.parse(value);
    if (!Number.isFinite(instant)) continue;
    const time = new Date(instant + (zh ? 8 : 0) * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
    labels.push(label + " " + time + (zh ? " UTC+8" : " UTC"));
  }
  return labels.join(" · ");
}

function escapeMarkdown(text: string): string { return text.replace(/[\\`*_[\]<>]/g, "\\$&").replace(/[\r\n]+/g, " "); }
export function researchReportMarkdown(document: ReportDocument & { stamp?: string }, _partial = false, _excludedEvidenceBatches = 0): string {
  const footnotes = (text: string) => transformReportOutsideCode(text, (part) => part.replace(/\[(\d+)\]\(#research-reference-\1\)/g, (_match, number: string) => `[^${number}]`));
  const blocks = [`# ${escapeMarkdown(document.title)}`];
  if (document.stamp) blocks.push(escapeMarkdown(document.stamp));
  const headings = document.headings ?? C.guidedResearchReportFraming({ topic: document.title, goal: document.summary, focus: document.introduction ?? "" }).headings;
  if (document.summary) blocks.push(`## ${headings.summary}`, footnotes(document.summary));
  if (document.introduction) blocks.push(`## ${headings.introduction}`, footnotes(document.introduction));
  document.sections.forEach((section, index) => blocks.push(`## ${index + 1}. ${escapeMarkdown(section.title)}`, footnotes(section.body)));
  if (document.conclusion) blocks.push(`## ${headings.conclusion}`, footnotes(document.conclusion));
  if (document.references.length) {
    blocks.push(`## ${headings.references}`);
    for (const reference of document.references) blocks.push(`[^${reference.number}]: [${escapeMarkdown(reference.title)}](<${reference.url.replace(/[<>]/g, encodeURIComponent)}>)`);
  }
  return `${blocks.join("\n\n")}\n`;
}
