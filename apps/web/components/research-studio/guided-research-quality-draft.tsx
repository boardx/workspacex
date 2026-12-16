import { useI18n } from "@/lib/i18n/provider";
import type { ReactNode } from "react";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { researchReportDocument } from "@/lib/research-report-document";
import { GuidedResearchReportDocument } from "./guided-research-report-document";

export function GuidedResearchQualityDraft({ state, actions, moreActions, onRegenerate }: { state: GuidedResearchRuntime; actions?: ReactNode; moreActions?: ReactNode; onRegenerate?: () => void }) {
  const { t } = useI18n();
  if (state.report || !state.reportDraft) return null;
  const document = researchReportDocument(state.reportDraft, state.sources, state.outline, { brief: state.brief, provisional: true, aliases: state.reportSourceAliases });
  const executing = state.busy && (!state.leaseUntil || Date.parse(state.leaseUntil) > Date.now());
  return <section className="space-y-4" data-testid="research-quality-draft">
    {!!document.unresolvedReferences && <p role="status" className="text-sm text-muted-foreground">{t("research.preview.citations", { count: document.unresolvedReferences })}</p>}
    <GuidedResearchReportDocument document={document} provisional title={t("studioSuite.research.qualityDraft.title")} actions={actions} moreActions={moreActions} onRegenerate={onRegenerate} regenerateDisabled={executing} />
  </section>;
}
