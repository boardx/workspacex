import type { ReportDocument, ReportReference } from "./research-report-document";

export interface ReportMetrics {
  readonly wordCount: number;
  readonly readingMinutes: number;
  readonly chapterCount: number;
  readonly referenceCount: number;
}

export interface SourceInsights {
  readonly activeCount: number;
  readonly fullTextVerifiedCount: number;
  readonly snippetOnlyCount: number;
  readonly uniqueDomainCount: number;
}

export function extractHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

/** Count words accurately across both CJK characters and Latin/numeric tokens. */
export function countReportWords(text: string): number {
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, " ");
  const latinMatches = nonCjk.match(/[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*/g);
  const latinCount = latinMatches ? latinMatches.length : 0;
  return cjkCount + latinCount;
}

export function computeReportMetrics(document: ReportDocument): ReportMetrics {
  const parts = [
    document.title,
    document.summary,
    document.introduction ?? "",
    ...document.sections.map((s) => `${s.title}\n${s.body}`),
    document.conclusion ?? "",
  ];
  const combined = parts.filter(Boolean).join("\n");
  const wordCount = countReportWords(combined);
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 260));
  return {
    wordCount,
    readingMinutes,
    chapterCount: document.sections.length,
    referenceCount: document.references.length,
  };
}

export function computeSourceInsights(
  sources: ReadonlyArray<{
    url: string;
    decision?: string;
    addedByUser?: boolean;
    document?: unknown;
  }>,
): SourceInsights {
  const active = sources.filter(
    (s) => s.decision !== "excluded" && !s.url.startsWith("https://internal.workspacex.local/"),
  );
  const domains = new Set<string>();
  let fullTextVerifiedCount = 0;
  for (const s of active) {
    if (s.document) fullTextVerifiedCount++;
    const host = extractHostname(s.url);
    if (host) domains.add(host);
  }
  return {
    activeCount: active.length,
    fullTextVerifiedCount,
    snippetOnlyCount: active.length - fullTextVerifiedCount,
    uniqueDomainCount: domains.size,
  };
}

function stripDuplicateChapterHeading(body: string, title: string): string {
  const heading = /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+([^\n]+)(?:\n+|$)/.exec(body);
  return heading && heading[1]!.trim() === title.trim() ? body.slice(heading[0].length).trimStart() : body.trim();
}

export function cleanInlineCitationsForMarkdown(text: string, cited?: Set<number>): string {
  // Local fragment links are useful only inside the report. Keep examples in code intact.
  return text.replace(/`{3}[\s\S]*?`{3}|~~~[\s\S]*?~~~|`[^`\n]*`|\[(\d+)\]\(#research-(?:reference|citation)-\d+\)/g,
    (raw, number?: string) => {
      if (!number) return raw;
      cited?.add(Number(number));
      return "[" + number + "]";
    });
}

/** Produce clean, copy-ready Markdown with canonical section numbers and references (never raw diagnostics). */
export function formatReportAsMarkdown(document: ReportDocument): string {
  const lines: string[] = [];
  if (document.title) lines.push(`# ${document.title}`, "");
  if (document.summary) {
    lines.push("## Executive Summary", "", cleanInlineCitationsForMarkdown(document.summary.trim()), "");
  }
  if (document.introduction) {
    lines.push("## Introduction", "", cleanInlineCitationsForMarkdown(document.introduction.trim()), "");
  }
  document.sections.forEach((section, index) => {
    lines.push(
      `## ${index + 1}. ${section.title}`,
      "",
      cleanInlineCitationsForMarkdown(stripDuplicateChapterHeading(section.body, section.title)),
      "",
    );
  });
  if (document.conclusion) {
    lines.push("## Conclusion", "", cleanInlineCitationsForMarkdown(document.conclusion.trim()), "");
  }
  if (document.references.length > 0) {
    lines.push("## References", "");
    for (const ref of document.references) {
      lines.push(`- [${ref.number}] ${ref.title} — ${ref.url}`);
    }
    lines.push("");
  }
  return `${lines.join("\n").trim()}\n`;
}

function escapeBibtex(value: string): string {
  return value.replace(/[{}]/g, (ch) => `\\${ch}`);
}

/** Format report references as standard BibTeX entries for academic & technical workflows. */
export function formatReferencesBibtex(references: readonly ReportReference[]): string {
  return references
    .map((ref) => [
      `@misc{workspacex_ref_${ref.number},`,
      `  title = {${escapeBibtex(ref.title)}},`,
      `  howpublished = {\\url{${ref.url}}},`,
      `  note = {Verified source via WorkspaceX Deep Research}`,
      `}`,
    ].join("\n"))
    .join("\n\n");
}
