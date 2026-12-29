import { research as C } from "@repo/contracts";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchSession } from "@/lib/research-guest-runtime";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Brief = GuidedResearchSession["brief"];

// Persist optional deliverables alongside the user's own focus text so
// they travel with the existing brief and remain editable on return.
export function ResearchDeliverables({ focus, change }: { focus: string; change: (value: string) => void }) {
  const { t } = useI18n();
  const lines = focus.split("\n");
  return <fieldset className="flex flex-wrap gap-x-5 text-sm">
    <legend className="text-xs text-muted-foreground">{t("research.intake.deliverables")}</legend>
    {(["citations", "gaps"] as const).map(key => {
      const request = t(`research.intake.${key}` as const);
      const checked = lines.includes(request);
      const next = focus ? focus + "\n" + request : request;
      return <label key={key} className="inline-flex min-h-10 items-center gap-2">
        <input type="checkbox" checked={checked}
          disabled={!checked && next.length > C.GuidedResearchBrief.shape.focus.maxLength!}
          onChange={event => change(event.target.checked ? next : lines.filter(line => line !== request).join("\n"))} />
        {request}
      </label>;
    })}
  </fieldset>;
}

export function ResearchScopeEditor({ brief, change, disabled }: {
  brief: Brief;
  change: (value: Brief) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  return <details className="mt-3 text-sm">
    <summary className="cursor-pointer py-2 text-muted-foreground">{t("research.intake.details")}</summary>
    <fieldset className="grid gap-3 sm:grid-cols-2" disabled={disabled}>
      {(["topic", "timeRange", "region"] as const).map(key =>
        <label className="space-y-1" key={key}>
          <span>{t(`research.intake.${key}` as const)}</span>
          <Input value={brief[key]} required={key === "topic"}
            maxLength={C.GuidedResearchBrief.shape[key].maxLength!}
            onChange={event => change({ ...brief, [key]: event.target.value })} />
        </label>)}
      <label className="space-y-1 sm:col-span-2">
        <span>{t("research.intake.focus")}</span>
        <Textarea value={brief.focus} maxLength={C.GuidedResearchBrief.shape.focus.maxLength!}
          onChange={event => change({ ...brief, focus: event.target.value })} />
      </label>
      <div className="sm:col-span-2"><ResearchDeliverables focus={brief.focus} change={focus => change({ ...brief, focus })} /></div>
    </fieldset>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">{t("research.intake.boundary")}</p>
  </details>;
}

export function ResearchPlanScope({ brief }: { brief: Brief }) {
  const { t } = useI18n();
  return <details className="my-2 space-y-2 rounded-2xl bg-card/70 px-4 py-3 text-sm">
    <summary className="cursor-pointer break-words font-medium">
      {t("research.plan.scope")}<span className="ml-2 text-muted-foreground">{[brief.timeRange, brief.region].filter(Boolean).join(" · ")}</span>
    </summary>
    <p className="text-muted-foreground">{t("research.plan.scopeGuide")}</p>
    <div tabIndex={0} className="max-h-44 overflow-auto whitespace-pre-wrap break-words">{[brief.goal, brief.focus].filter(Boolean).join("\n")}</div>
    <p>{t("research.plan.measure")}</p>
    <p className="break-words text-muted-foreground">{t("research.plan.searchPreview", { keywords: [brief.topic, brief.region].filter(Boolean).join(" ") })}</p>
  </details>;
}
