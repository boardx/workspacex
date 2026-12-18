import { useState } from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import type { ReportDocument } from "@/lib/research-report-document";
import { createTask } from "@/lib/live-tasks";
import { buildResearchDeck } from "@/lib/research-slides";
import { Button } from "@/components/ui/button";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";

export function ReportHandoff({ report, projectId }: {report: ReportDocument; projectId: string | null}) {
  const {t, locale} = useI18n();
  const isZh = locale === "zh-CN";
  const optSession = useOptionalSession()?.session;
  const userId = optSession?.userId;
  const [title, edit] = useState("");
  const [pending, setPending] = useState(false);
  const [message, show] = useState("");
  const [distilling, setDistilling] = useState(false);
  const [distilledCount, setDistilledCount] = useState<number | null>(null);
  async function deliver(task: boolean) {
    if (pending) return;
    setPending(true);
    show("");
    try {
      if (task) {
        if (!userId || !projectId || !title.trim()) return;
        await createTask({title:title.trim(), projectId, ownerUserId:userId});
        edit("");
        show(t("research.handoff.created"));
      } else {
        const deck = await buildResearchDeck(report);
        await deck.writeFile({fileName:report.title.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80) + ".pptx"});
      }
    } catch { show(t(task ? "research.handoff.check" : "research.handoff.failed")); }
    finally { setPending(false); }
  }
  return <div className="flex flex-wrap items-start justify-end gap-3 text-sm">
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-testid="research-report-distill-brain"
      disabled={distilling || pending}
      onClick={() => {
        setDistilling(true);
        const fullText = [report.summary, ...report.sections.map((s) => `${s.title}: ${s.body}`)].filter(Boolean).join("\n");
        void distillModuleInsightsToBrain({
          sourceKind: "attachment",
          sourceRef: `research-${report.title.slice(0, 32)}`,
          sourceTitle: report.title,
          text: fullText,
          sessionToken: optSession?.sessionToken ?? null,
        })
          .then((res) => {
            if (res.ok) setDistilledCount(res.claimsWritten);
          })
          .finally(() => setDistilling(false));
      }}
    >
      {distilling
        ? (isZh ? "沉淀至大脑中…" : "Saving to Brain…")
        : distilledCount !== null
          ? (isZh ? `已沉淀 ${distilledCount} 条研究结论` : `Saved ${distilledCount} Findings`)
          : (isZh ? "沉淀结论至知识大脑" : "Save Findings to Brain")}
    </Button>
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void deliver(false)}>{t("research.handoff.deck")}</Button>
    {userId && projectId && <details className="rounded-md border border-border bg-card px-3 py-1.5">
      <summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("research.handoff.follow")}</summary>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className="min-w-0 flex-1 rounded-md border border-border bg-background p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" maxLength={120} value={title} disabled={pending}
          onChange={e => { edit(e.target.value); show(""); }} aria-label={t("research.handoff.title")} placeholder={t("research.handoff.title")}/>
        <Button type="button" variant="primary" size="sm" disabled={pending || !title.trim()} onClick={() => void deliver(true)}>{t("research.handoff.assign")}</Button>
      </div>
    </details>}
    {(pending || message) && <p role="status" className="self-center text-12 text-muted-foreground">{pending ? t("research.handoff.busy") : message}</p>}
  </div>;
}
