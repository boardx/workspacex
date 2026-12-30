import { useI18n } from "@/lib/i18n/provider";
import type { ReactNode } from "react";
import { researchStageMessageKeys, savedChapterCount, activeReportStep } from "./guided-research-runtime-progress";
import { researchReportDocument } from "@/lib/research-report-document";
import { GuidedResearchReportDocument } from "./guided-research-report-document";
import { researchReportPreview } from "@/lib/research-report-preview";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
export function GuidedResearchReportPreview({ state, submitting = false, interrupted = false, moreActions, onRegenerate }: { state: GuidedResearchRuntime; submitting?: boolean; interrupted?: boolean; moreActions?: ReactNode; onRegenerate?: () => void }) {
  const { t } = useI18n();
  const preview = researchReportPreview(state.reportStream?.text ?? "");
  const saved = state.reportCheckpoint?.chapters ?? [];
  const savedCount = savedChapterCount(state);
  const sections = [...saved, ...preview.sections.filter((section) => section.body.trim() && !saved.some((chapter) => chapter.sectionId === section.sectionId))];
  const document = researchReportDocument({ ...preview, title: preview.title || state.brief.topic, sections }, state.sources, state.outline, { provisional: true, aliases: state.reportSourceAliases });
  // The first busy snapshot can still contain the previous attempt's failed stream.
  const failed = interrupted || (!state.busy && (state.reportStream?.status === "failed" || Boolean(state.errorCode)));
  const paused = state.controlStatus === "paused";
  const validating = !paused && !failed && activeReportStep(state)?.stage === "validation";
  const hasCheckpoint = state.reportCheckpoint || (savedCount ?? 0) > 0;
  if (!preview.summary && !preview.introduction && !preview.conclusion && !sections.some(section => section.body)) {
    const status = submitting ? "research.preview.submitting" : paused ? "research.preview.paused"
      : failed ? (state.reportStream?.status === "failed" && !hasCheckpoint ? "research.preview.failedEmpty" : "research.preview.empty")
      : "research.preview.organizing";
    return <div className="rounded-xl border border-border bg-card p-5 text-12 text-muted-foreground" data-testid="research-report-preview-empty">
      {preview.title && <h2 className="mb-2 break-words text-base font-semibold text-foreground">{preview.title}</h2>}
      <p role="status">{t(status)}</p>
    </div>;
  }
  const status = submitting ? "research.preview.submitting" : paused ? "research.preview.paused"
    : failed ? (hasCheckpoint ? "research.preview.interruptedSaved" : "research.preview.interrupted")
    : validating ? "research.preview.validating" : "research.preview.running";
  const progress = state.progress;
  const currentPhase = progress && (progress.executionVersion === undefined || progress.executionVersion === state.version);
  return <section className="space-y-5 py-4" data-testid="research-report-preview" aria-busy={submitting || (!failed && !paused)}>
    <p role="status" className="text-12 text-muted-foreground">{t(status)}</p>
    {!submitting && <p className="text-12 text-muted-foreground" data-testid="research-report-validation-status">
      {savedCount !== undefined ? t("research.preview.savedChapters", { saved: savedCount, count: state.outline.filter(section => section.enabled).length })
        : t("research.preview.displayedChapters", { count: sections.length })}
      {!validating && t("research.preview.validation")}
    </p>}
    {!submitting && !state.reportTimeline?.length && currentPhase && <p className="text-12 font-medium">{t("research.preview.stage", { stage: t(researchStageMessageKeys[progress.stage]) })}</p>}
    {Boolean(document.unresolvedReferences) && <p role="status" className="text-12 text-muted-foreground" data-testid="research-preview-citations-pending">{t("research.preview.citations", { count: document.unresolvedReferences! })}</p>}
    <GuidedResearchReportDocument document={document} provisional compact moreActions={moreActions} onRegenerate={onRegenerate} regenerateDisabled={submitting || (state.busy && !interrupted)} />
  </section>;
}
