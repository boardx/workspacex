import { useI18n } from "@/lib/i18n/provider";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { Button } from "@/components/ui/button";
import type { GuidedResearchSession } from "@/lib/guided-research-api";
import { cn } from "@/lib/utils";

export type GuidedResearchHomeFilter = "active" | "attention" | "completed";

const STAGE_PRESENTATION: Record<GuidedResearchSession["resumeStage"], {
  label: MessageKey;
  step: number;
  action: MessageKey;
}> = {
  brief: { label: "research.stage.brief", step: 1, action: "research.action.brief" },
  directions: { label: "research.stage.plan", step: 2, action: "research.action.plan" },
  outline: { label: "research.stage.plan", step: 2, action: "research.action.plan" },
  researching: { label: "research.stage.report", step: 3, action: "research.action.generate" },
  report: { label: "research.stage.report", step: 3, action: "research.action.report" },
};

export function guidedResearchHomePresentation(session: GuidedResearchSession, locale: Locale = DEFAULT_LOCALE) {
  const t = (key: MessageKey) => translate(locale, key);
  const stage = STAGE_PRESENTATION[session.resumeStage];
  const completed = session.status === "completed";
  const failed = session.status === "failed";
  const evidenceRequired = session.resumeStage === "researching" || session.resumeStage === "report";
  // Zero sources is the normal start of `researching` while collection runs; only a report with no
  // sources is an evidence gap that needs attention (mod-user-research SKILL, issue #4026).
  const missingEvidence = session.resumeStage === "report" && session.sourceCount === 0;
  return {
    ...stage,
    label: t(stage.label),
    step: completed ? 3 : stage.step,
    action: t(completed ? "research.action.report" : failed ? "research.action.recover" : stage.action),
    missingEvidence,
    attention: failed || missingEvidence,
    attentionLabel: failed ? t("research.status.interrupted") : missingEvidence ? t("research.status.gap") : null,
    statusLabel: t(completed ? "ui.completed" : failed ? "research.status.failed" : stage.label),
    statusTone: "neutral" as const,
    evidenceLabel: missingEvidence
      ? t("research.evidence.missing")
      : !failed && evidenceRequired && session.sourceCount === 0 ? t("research.evidence.collecting")
      : evidenceRequired || completed ? translate(locale, "research.evidence.count", { count: session.sourceCount }) : t("research.evidence.design"),
  };
}

export function guidedResearchMatchesHomeFilter(session: GuidedResearchSession, filter: GuidedResearchHomeFilter | undefined) {
  if (filter === "active") return session.status === "active";
  if (filter === "attention") return guidedResearchHomePresentation(session).attention;
  if (filter === "completed") return session.status === "completed";
  return true;
}

export function GuidedResearchHomeSummary({ sessions, selectedFilter, onFilterChange }: {
  sessions: readonly GuidedResearchSession[];
  selectedFilter?: GuidedResearchHomeFilter;
  onFilterChange: (filter: GuidedResearchHomeFilter | undefined) => void;
}) {
  const { t } = useI18n();
  const active = sessions.filter((session) => guidedResearchMatchesHomeFilter(session, "active")).length;
  const attention = sessions.filter((session) => guidedResearchHomePresentation(session).attention).length;
  const completed = sessions.filter((session) => session.status === "completed").length;
  const items = [
    { id: undefined, label: t("research.summary.all"), count: sessions.length },
    { id: "active", label: t("ui.inProgress"), count: active },
    { id: "attention", label: t("research.summary.attention"), count: attention },
    { id: "completed", label: t("ui.completed"), count: completed },
  ] as const;
  return <section data-testid="research-home-summary" aria-label={t("research.summary.label")} className="flex flex-wrap gap-x-3 sm:gap-x-6">
    {items.map(({ id, label, count }) => <Button
      key={id ?? "all"}
      type="button"
      variant="ghost"
      aria-label={t("research.summary.count", { label, count })}
      aria-pressed={selectedFilter === id}
      onClick={() => onFilterChange(selectedFilter === id ? undefined : id)}
      className={cn("h-11 gap-1 rounded-none border-b-2 border-transparent px-0 text-12 hover:bg-transparent sm:gap-2 sm:text-14",
        selectedFilter === id && "border-primary font-semibold text-card-foreground")}
    >
      {label}<span className="rounded-md bg-muted px-1.5 text-11 text-muted-foreground">{count}</span>
    </Button>)}
  </section>;
}
