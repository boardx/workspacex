"use client";
import * as React from "react";
import type { MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import type { InterviewMarkdownEnvelope } from "@/lib/interview-markdown-api";
import { loadInterviewMarkdown, reviewInterviewMarkdownReport } from "@/lib/interview-markdown-api";
import { Button } from "@/components/ui/button";

/** Review metadata never rewrites or silently approves the canonical report body. */
export function InterviewSourceReportReview({ source, onSaved }: {
  source: InterviewMarkdownEnvelope; onSaved: (source: InterviewMarkdownEnvelope) => void;
}) {
  const { t } = useI18n();
  const [note, setNote] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState<MessageKey | null>(null);
  const requestId = React.useRef<string | null>(null);
  const document = source.documents.find((item) => item.step === "report");
  async function requestChanges() {
    if (!document || !source.revisionId || pending) return;
    setPending(true); setErrorKey(null);
    try {
      requestId.current ??= crypto.randomUUID();
      await reviewInterviewMarkdownReport(source.interviewId, {
        expectedVersion: source.version, requestId: requestId.current,
        revisionId: source.revisionId, documentId: document.documentId,
        documentVersion: document.version, contentHash: document.contentHash,
        status: "changes_requested", note: note.trim() || null,
      });
      onSaved(await loadInterviewMarkdown(source.interviewId));
      requestId.current = null;
    } catch { setErrorKey("studioSuite.itv.review.submitFailed"); }
    finally { setPending(false); }
  }
  async function refreshVersion() {
    setPending(true);
    try { onSaved(await loadInterviewMarkdown(source.interviewId)); requestId.current = null; setErrorKey(null); }
    catch { setErrorKey("studioSuite.itv.review.reloadFailed"); }
    finally { setPending(false); }
  }
  if (!document) return null;
  const reviewStatus = source.review?.status === "changes_requested"
    ? t("studioSuite.itv.review.statusChangesRequested")
    : t("studioSuite.itv.review.statusUnapproved");
  return <section className="mt-5 rounded-xl border border-border p-5 print:hidden" aria-label={t("studioSuite.itv.review.regionAria")}>
    <h3 className="font-semibold">{t("studioSuite.itv.review.heading", { status: reviewStatus })}</h3>
    {source.review && <p className="mt-2 text-sm">{t("studioSuite.itv.review.currentNote", { note: source.review.note ?? t("studioSuite.itv.review.noNote") })}</p>}
    <label className="mt-4 block text-sm">{t("studioSuite.itv.review.noteLabel")}<textarea className="mt-2 block min-h-24 w-full rounded-lg border border-input bg-background p-3" maxLength={1000} value={note} disabled={pending} onChange={(event) => { setNote(event.target.value); requestId.current = null; }} /></label>
    <p className="my-3 text-sm text-muted-foreground">{document.evidenceMode === "simulated" ? t("studioSuite.itv.review.simulatedNotice") : t("studioSuite.itv.review.missingQualityNotice")}</p>
    {errorKey && <div className="mb-3"><p role="alert" className="text-sm text-destructive">{t(errorKey)}</p><Button variant="outline" disabled={pending} onClick={() => void refreshVersion()}>{t("studioSuite.itv.review.reloadKeepNote")}</Button></div>}
    <div className="flex gap-3"><Button variant="outline" disabled={pending} onClick={() => void requestChanges()}>{t("studioSuite.itv.review.statusChangesRequested")}</Button><Button disabled>{t("studioSuite.itv.review.approveReport")}</Button></div>
  </section>;
}
