import { useState } from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import type { ReportDocument } from "@/lib/research-report-document";
import { createTask } from "@/lib/live-tasks";
import { buildResearchDeck } from "@/lib/research-slides";

export function ReportHandoff({ report, projectId }: {report: ReportDocument; projectId: string | null}) {
  const {t} = useI18n();
  const userId = useOptionalSession()?.session?.userId;
  const [title, edit] = useState("");
  const [pending, setPending] = useState(false);
  const [message, show] = useState("");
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
    <button type="button" disabled={pending} className="rounded-md border px-3 py-2" onClick={() => void deliver(false)}>{t("research.handoff.deck")}</button>
    {userId && projectId && <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer">{t("research.handoff.follow")}</summary>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className="min-w-0 flex-1 rounded border bg-background p-2" maxLength={120} value={title} disabled={pending}
          onChange={e => { edit(e.target.value); show(""); }} aria-label={t("research.handoff.title")} placeholder={t("research.handoff.title")}/>
        <button type="button" className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:bg-disabled disabled:text-disabled-foreground" disabled={pending || !title.trim()} onClick={() => void deliver(true)}>{t("research.handoff.assign")}</button>
      </div>
    </details>}
    {(pending || message) && <p role="status">{pending ? t("research.handoff.busy") : message}</p>}
  </div>;
}
