import * as React from "react";
import { research as C } from "@repo/contracts";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchSession } from "@/lib/research-guest-runtime";

type Draft = { name: string; brief: GuidedResearchSession["brief"] };

// Explicit opt-in. Text only, no material references, file contents outside
// the edited goal, credentials or cross-tab storage.
export function IntakeDraft({ storageKey, value, restore, disabled, canSave }: {
  storageKey: string;
  value: Draft;
  restore: (draft: Draft) => void;
  disabled: boolean;
  canSave: boolean;
}) {
  const { t } = useI18n();
  const [saved, setSaved] = React.useState<Draft | null>(null);
  const [error, setError] = React.useState(false);
  React.useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Draft;
      if (typeof parsed.name === "string" && parsed.name.length <= C.GuidedResearchMetadata.shape.title.maxLength!
        && typeof parsed.brief.topic === "string" && C.GuidedResearchBrief.safeParse({ ...parsed.brief, topic: parsed.brief.topic || C.DEFAULT_RESEARCH_NAME }).success) {
        setSaved(parsed);
      }
    } catch { setError(true); }
  }, [storageKey]);
  function persist(next: Draft | null) {
    try {
      if (next) window.sessionStorage.setItem(storageKey, JSON.stringify(next));
      else window.sessionStorage.removeItem(storageKey);
      setSaved(next);
      setError(false);
    } catch { setError(true); }
  }
  const dirty = Boolean(value.brief.goal || value.name || value.brief.topic || value.brief.timeRange || value.brief.region || value.brief.focus);
  const same = saved?.name === value.name && JSON.stringify(saved.brief) === JSON.stringify(value.brief);
  if (!dirty && !saved) return null;
  return <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
    <span aria-live="polite">{t(error ? "research.intake.draftFailed" : same ? "research.intake.draftSaved" : dirty ? "research.intake.unsaved" : "research.intake.draftFound")}</span>
    {!same && dirty && <button type="button" className="min-h-9 underline" disabled={disabled || !canSave || !value.brief.goal.trim()} onClick={() => persist(value)}>{t("research.intake.saveDraft")}</button>}
    {!same && saved && !dirty && <button type="button" className="min-h-9 underline" disabled={disabled} onClick={() => restore(saved)}>{t("research.intake.restoreDraft")}</button>}
    {saved && <button type="button" className="min-h-9 underline" disabled={disabled} onClick={() => persist(null)}>{t("research.intake.clearDraft")}</button>}
  </div>;
}
