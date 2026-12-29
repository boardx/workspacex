"use client";

import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime as Runtime } from "@/lib/guided-research-api";
import { researchReportDocument } from "@/lib/research-report-document";
import type { PaperView } from "./research-paper";

export function ResearchViewLinks({ view, count, select }: {
  view: PaperView | null;
  count: number;
  select: (target: PaperView) => void;
}) {
  const { t } = useI18n();
  const choices: [PaperView, string][] = [
    ["output", t("research.canvas.output")],
    ["activity", t("research.notes.activity")],
  ];
  if (count) choices.push(["sources", t("research.canvas.materials")]);
  return <nav aria-label={t("research.canvas.view")} className="research-view-links flex flex-wrap items-center gap-1">
    {choices.map(([target, label]) => <button key={target} type="button" aria-pressed={view === target}
      aria-label={t("research.reader.progress", { view: label })} aria-controls="research-activity"
      className="min-h-10 rounded-full px-3 text-sm transition-colors hover:bg-muted aria-pressed:bg-accent aria-pressed:font-medium"
      onClick={() => select(target)}>{label}</button>)}
  </nav>;
}

// Old summaries often came back as one very long paragraph. Add whitespace
// only for plain sentences, leaving Markdown structure and links untouched.
export function readableSummary(summary: string) {
  if (summary.length < 180) return summary;
  const prose = summary.replace(/\[\d+\]\(#research-reference-\d+\)/gu, "");
  if (/[\n`*_~<>[\]]|https?:\/\//u.test(prose)) return summary;
  return summary.replace(/。(?=[\p{L}\p{N}])/gu, "。\n\n");
}

export function ReportChangePreview({ state, proposed, regenerate }: {
  state: Runtime;
  proposed: NonNullable<Runtime["report"]>;
  regenerate: boolean;
}) {
  const { t } = useI18n();
  if (regenerate) return <p>{t("research.reader.regeneration")}</p>;
  if (!state.report) return null;
  // Compare the same projected, numbered text the reader sees. Never expose
  // internal source identifiers in the preview.
  const original = researchReportDocument(state.report, state.sources, state.outline);
  const next = researchReportDocument(proposed, state.sources, state.outline);
  const changes = [
    [t("research.reader.reportTitle"), original.title, next.title],
    [next.headings?.summary, original.summary, next.summary],
    [next.headings?.introduction, original.introduction, next.introduction],
    ...next.sections.map(section => [section.title, original.sections.find(current => current.sectionId === section.sectionId)?.body, section.body]),
    ...original.sections.filter(current => !next.sections.some(section => section.sectionId === current.sectionId)).map(current => [current.title, current.body, ""]),
    [next.headings?.conclusion, original.conclusion, next.conclusion],
  ].filter(([, before, after]) => before !== after);
  return <div className="space-y-3 break-words" data-testid="report-change-preview">
    {changes.map(([label, before, after], index) => <div key={index}>
      <strong>{label}</strong>
      {before && <p className="mt-1 whitespace-pre-wrap"><span className="mr-2 text-muted-foreground">{t("research.reader.before")}</span><del>{before}</del></p>}
      {after && <p className="mt-1 whitespace-pre-wrap"><span className="mr-2 text-muted-foreground">{t("research.reader.after")}</span><ins>{after}</ins></p>}
    </div>)}
    {JSON.stringify(original.references) !== JSON.stringify(next.references) && <p>{t("research.reader.citationChanges")}</p>}
  </div>;
}
