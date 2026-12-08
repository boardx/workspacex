"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PilotDecisionInput, type PilotAssessment, type PilotDecision, type PilotDecisionChoice } from "@repo/contracts/consulting-pilot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { ApiError } from "@/lib/api-client";
import { downloadPilotData, readPilotAssessment, recordPilotDecision, withPilotBatch } from "@/lib/live-consulting-pilot";
import { memberLabel, useOrgMemberNames } from "@/lib/use-org-member-names";

const copy = {
  zh: {
    assessment: "试点复评依据", decision: "试点去留决定", loading: "正在读取试点复评…", error: "暂时无法读取试点复评。",
    empty: "完成 A16 隔离试点审批后，可在这里查看复评依据。", isolated: "数据来自隔离批次的处置记录。",
    ledgers: "查看 A17 回执", report: "查看 A18 成效报告", decisionLink: "打开 A18 去留决定单",
    registered: "已登记", confirmed: "确认草稿", manual: "已转人工", closed: "已完成人工处置", pending: "待处置",
    reportAccepted: "已确认的成效报告", noDecision: "本批次尚未登记去留决定。", latest: "最近决定", history: "历史决定",
    reason: "决定依据", select: "决定", submit: "登记决定", reload: "重新读取", download: "下载试点决定数据",
    stale: "依据已更新，需重新评审", stopped: "批次已停止", archived: "历史批次",
    releaseReview: "打开 A19 放行评估", stopHint: "停止后，本批次保留回执，但无法再登记或处置样本。",
    needReviewer: "由 A16 指定评审人登记决定。", submitError: "未能登记决定，请重试。",
    changedError: "证据、授权或批次状态已变更。请核对最新依据后再提交。",
    labels: { submit_release_review: "提交 A19 放行评估", collect_evidence: "补证后复评", stop: "停止试点" },
    gaps: { samples_missing: "需要至少一条已确认草稿的样本。", dispositions_open: "仍有样本待处置。", report_not_accepted: "A18 成效报告需要定版并确认，确认时间须晚于最新回执。" },
  },
  en: {
    assessment: "Pilot review evidence", decision: "Pilot continuation decision", loading: "Loading pilot review…", error: "Unable to load the pilot review.",
    empty: "Evidence will appear here after the A16 isolated pilot is approved.", isolated: "Data comes from the isolated batch disposition ledger.",
    ledgers: "View A17 receipts", report: "View A18 outcomes", decisionLink: "Open A18 decision card",
    registered: "Registered", confirmed: "Drafts confirmed", manual: "Routed manually", closed: "Manually resolved", pending: "Pending",
    reportAccepted: "Accepted outcomes report", noDecision: "No continuation decision recorded for this batch.", latest: "Latest decision", history: "Prior decisions",
    reason: "Decision rationale", select: "Decision", submit: "Record decision", reload: "Reload", download: "Download decision data",
    stale: "Evidence changed. Review again.", stopped: "Batch stopped", archived: "Past batch",
    releaseReview: "Open A19 release assessment", stopHint: "Stopping keeps receipts and closes this batch to new intake and dispositions.",
    needReviewer: "The A16 designated reviewer records the decision.", submitError: "Unable to record the decision. Try again.",
    changedError: "Evidence, authorization or batch status changed. Check the latest evidence and submit again.",
    labels: { submit_release_review: "Submit for A19 release assessment", collect_evidence: "Collect evidence and reassess", stop: "Stop pilot" },
    gaps: { samples_missing: "At least one sample with a confirmed draft is required.", dispositions_open: "Some sample dispositions are open.", report_not_accepted: "The A18 outcomes report needs a pinned version accepted after the latest receipts." },
  },
};

type Copy = typeof copy.zh | typeof copy.en;

export function pilotDecisionText(choice: PilotDecisionChoice, zh: boolean) {
  return (zh ? copy.zh : copy.en).labels[choice];
}

export default function ConsultingPilotAssessmentPanel({
  projectId, batchId, zh, readOnly, mode, ledgerHref, reportHref, decisionHref, releaseHref, onAssessment,
}: {
  projectId: string; batchId?: string; zh: boolean; readOnly: boolean; mode: "report" | "decision";
  ledgerHref: string; reportHref: string; decisionHref: string; releaseHref: string;
  onAssessment: (assessment: PilotAssessment | null) => void;
}) {
  const t = zh ? copy.zh : copy.en;
  const session = useOptionalSession()?.session;
  const names = useOrgMemberNames(session?.currentOrgId);
  const [data, setData] = useState<PilotAssessment | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [reload, setReload] = useState(0);
  const [choice, setChoice] = useState<PilotDecisionChoice>("collect_evidence");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void readPilotAssessment(projectId, batchId, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      setData(value);
      setLoadError(false);
      onAssessment(value);
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [projectId, batchId, reload, onAssessment]);

  const batch = data?.batch;
  const evidence = data?.evidence;
  const decisions = data?.decisions ?? [];
  const current = decisions[0];
  const gaps = data?.releaseReviewGaps ?? [];
  const ready = batch?.canDecide && !readOnly && !busy && !loadError && (choice !== "submit_release_review" || !gaps.length);
  const title = mode === "decision" ? t.decision : t.assessment;

  async function submit() {
    if (!ready || !batch || !evidence) return;
    const input = PilotDecisionInput.safeParse({ choice, reason, evidenceDigest: evidence.digest });
    if (!input.success) return;
    setBusy(true);
    setSubmitError("");
    try {
      await recordPilotDecision(projectId, batch.id, input.data);
      setReason("");
    } catch (error) {
      setSubmitError(error instanceof ApiError && error.status === 409 ? t.changedError : t.submitError);
    } finally {
      setReload(n => n + 1);
      setBusy(false);
    }
  }

  return <section aria-label={title} className="space-y-4 rounded-control border border-border p-3 text-13">
    <h3 className="text-14 font-semibold">{title}</h3>
    {loadError && <div className="flex flex-wrap items-center gap-2">
      <p role="alert">{t.error}</p><Button variant="outline" size="sm" onClick={() => setReload(n => n + 1)}>{t.reload}</Button>
    </div>}
    {!data && !loadError && <p role="status">{t.loading}</p>}
    {data && !batch && <p>{t.empty}</p>}
    {batch && evidence && <>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">{batch.queue}</span>
        {(batch.stopped || !batch.active) && <Badge tone="neutral">{batch.stopped ? t.stopped : t.archived}</Badge>}
        <Link className="text-primary underline underline-offset-2" href={withPilotBatch(ledgerHref, batch.id)}>{t.ledgers}</Link>
        <Link className="text-primary underline underline-offset-2" href={withPilotBatch(mode === "report" ? decisionHref : reportHref, batch.id)}>
          {mode === "report" ? t.decisionLink : t.report}
        </Link>
      </div>
      <p className="text-muted-foreground">{t.isolated}</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[[t.registered, evidence.registered], [t.confirmed, evidence.draftsConfirmed],
          [t.manual, evidence.manualRequired], [t.closed, evidence.manualResolved], [t.pending, evidence.pending]].map(([label, value]) =>
          <div key={label} className="rounded-control bg-muted px-2 py-1.5"><dt className="text-muted-foreground">{label}</dt><dd className="text-16 font-semibold">{value}</dd></div>)}
      </dl>
      {evidence.report && <p>{t.reportAccepted} · v{evidence.report.version}</p>}
      {gaps.length > 0 && <ul className="list-disc space-y-1 ps-5 text-muted-foreground">{gaps.map(gap => <li key={gap}>{t.gaps[gap]}</li>)}</ul>}
      {mode === "decision" && <>
        {current ? <div className="space-y-2 border-t border-border pt-3">
          <p className="font-semibold">{t.latest}</p>
          <DecisionLine value={current} t={t} actor={memberLabel(current.decidedBy, session?.userId, names)} />
          {current.evidence.digest !== evidence.digest && <p role="status" className="text-muted-foreground">{t.stale}</p>}
          <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => downloadPilotData("A18-D02.json", current)}>{t.download}</Button>
            {current.choice === "submit_release_review" && batch.active && !batch.stopped && current.evidence.digest === evidence.digest &&
              <Link className="text-primary underline underline-offset-2" href={withPilotBatch(releaseHref, batch.id)}>{t.releaseReview}</Link>}
          </div>
          {decisions.length > 1 && <details>
            <summary className="cursor-pointer">{t.history}</summary>
            <ul className="space-y-2 pt-2">{decisions.slice(1).map(previous => <li key={previous.id}>
              <DecisionLine value={previous} t={t} actor={memberLabel(previous.decidedBy, session?.userId, names)} />
            </li>)}</ul>
          </details>}
        </div> : <p>{t.noDecision}</p>}
        {!batch.canDecide && batch.active && !batch.stopped && <p className="text-muted-foreground">{t.needReviewer}</p>}
        {batch.canDecide && !readOnly && <form className="space-y-2 border-t border-border pt-3" onSubmit={event => {
          event.preventDefault();
          void submit();
        }}>
          <label className="flex flex-col gap-1">{t.select}
            <select aria-label={t.select} className="h-8 rounded-control border border-border bg-background px-2" value={choice}
              onChange={event => setChoice(event.currentTarget.value as PilotDecisionChoice)} disabled={busy}>
              <option value="collect_evidence">{t.labels.collect_evidence}</option>
              <option value="submit_release_review" disabled={gaps.length > 0}>{t.labels.submit_release_review}</option>
              <option value="stop">{t.labels.stop}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">{t.reason}
            <textarea className="rounded-control border border-border bg-background p-2" value={reason} required rows={2}
              maxLength={1000} onChange={event => setReason(event.currentTarget.value)} disabled={busy} />
          </label>
          {choice === "stop" && <p className="text-muted-foreground">{t.stopHint}</p>}
          {submitError && <p role="alert">{submitError}</p>}
          <Button size="sm" type="submit" disabled={!ready || !reason.trim()}>{t.submit}</Button>
        </form>}
      </>}
    </>}
  </section>;
}

function DecisionLine({ value, t, actor }: { value: PilotDecision; t: Copy; actor: string }) {
  return <div className="space-y-1">
    <p><Badge tone={value.choice === "stop" ? "attention" : "neutral"}>{t.labels[value.choice]}</Badge></p>
    <p className="break-words whitespace-pre-wrap">{value.reason}</p>
    <p className="text-muted-foreground">{actor} · {new Date(value.decidedAt).toLocaleString()}</p>
  </div>;
}
