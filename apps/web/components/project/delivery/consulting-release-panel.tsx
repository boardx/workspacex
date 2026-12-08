"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ReleasePacketInput, type ReleaseSignoffInput, type ReleaseOverview, type ReleasePacket, type ReleaseSignoff } from "@repo/contracts/consulting-release";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { ApiError } from "@/lib/api-client";
import { downloadPilotData, withPilotBatch } from "@/lib/live-consulting-pilot";
import { openConsultingRelease, readConsultingRelease, signConsultingRelease } from "@/lib/live-consulting-release";
import { memberLabel, useOrgMemberNames } from "@/lib/use-org-member-names";

const labels = {
  zh: {
    readiness: "放行就绪核对", authorization: "业务与 IT 联合签认", loading: "正在读取放行依据…",
    error: "暂时无法读取放行资料。", reload: "重新读取", empty: "完成 A18 试点复评后，可准备放行资料。",
    pilot: "查看 A18 去留决定", checklist: "查看 A19 就绪核对单", approval: "打开 A19 联合签认",
    candidate: "候选版本", acceptedChecklist: "就绪核对单", next: "查看 A20 灰度与回退", queue: "限定队列", limit: "首批样本上限", it: "选择 IT 签认人", opens: "窗口开始", closes: "窗口结束",
    rollback: "回退凭证编号", prepare: "准备放行方案", save: "发起联合签认", noPacket: "本批次尚未发起联合签认。",
    approve: "同意放行", return: "退回复核", reason: "签认意见", record: "提交签认",
    download: "下载放行决定数据", prior: "历史方案", business: "业务签认", reviewers: "IT 签认",
    pending: "待签认", signed: "已同意", rejected: "已退回", stale: "依据已更新，请重新发起。",
    errorWrite: "未能提交，请核对角色、放行范围和签认窗口。",
    states: { not_started: "待发起", awaiting_signoff: "待联合签认", returned: "已退回", authorized: "联合签认完成", stale: "依据已失效", expired: "窗口已结束" },
    gaps: {
      pilot_not_ready: "需要当前有效的 A18 放行评估决定。",
      candidate_not_accepted: "A11 候选版本需要定版并确认。",
      checklist_not_accepted: "A19 核对单需要在 A18 决定后定版并确认。",
      it_reviewer_missing: "需要一位独立的项目成员担任 IT 签认人。",
    },
  },
  en: {
    readiness: "Release readiness", authorization: "Business and IT sign-off", loading: "Loading release evidence…",
    error: "Unable to load release information.", reload: "Reload", empty: "Complete the A18 pilot review before preparing release evidence.",
    pilot: "View A18 pilot decision", checklist: "View A19 checklist", approval: "Open A19 sign-off",
    candidate: "Candidate version", acceptedChecklist: "Readiness checklist", next: "View A20 rollout and rollback", queue: "Authorized queue", limit: "First-wave sample limit", it: "Select IT reviewer", opens: "Window opens", closes: "Window closes",
    rollback: "Rollback evidence reference", prepare: "Prepare release plan", save: "Request joint sign-off", noPacket: "No joint sign-off has been requested.",
    approve: "Approve release", return: "Return for review", reason: "Review note", record: "Record sign-off",
    download: "Download release decision data", prior: "Prior plans", business: "Business sign-off", reviewers: "IT sign-off",
    pending: "Awaiting sign-off", signed: "Approved", rejected: "Returned", stale: "The basis changed. Request fresh sign-off.",
    errorWrite: "Submission failed. Check the role, release scope and window.",
    states: { not_started: "Ready to request", awaiting_signoff: "Awaiting joint sign-off", returned: "Returned", authorized: "Joint sign-off complete", stale: "Evidence expired", expired: "Window closed" },
    gaps: {
      pilot_not_ready: "A current A18 decision to proceed to release review is required.",
      candidate_not_accepted: "The A11 candidate needs a pinned, accepted version.",
      checklist_not_accepted: "The A19 checklist must be pinned and accepted after the A18 decision.",
      it_reviewer_missing: "A separate project member must be available as the IT reviewer.",
    },
  },
};
type Copy = typeof labels.zh | typeof labels.en;
const field = "h-8 min-w-0 max-w-full rounded-control border border-border bg-background px-2";

export function releaseStateLabel(state: ReleaseOverview["state"], zh: boolean) {
  return labels[zh ? "zh" : "en"].states[state];
}

function toTimestamp(local: string) {
  const date = new Date(local);
  return Number.isNaN(date.valueOf()) ? "" : date.toISOString();
}

export default function ConsultingReleasePanel({
  projectId, batchId, mode, zh, readOnly, pilotHref, checklistHref, decisionHref, rolloutHref, onOverview,
}: {
  projectId: string; batchId?: string; mode: "checklist" | "decision"; zh: boolean; readOnly: boolean;
  pilotHref: string; checklistHref: string; decisionHref: string; rolloutHref: string; onOverview: (view: ReleaseOverview) => void;
}) {
  const t = zh ? labels.zh : labels.en;
  const session = useOptionalSession()?.session;
  const names = useOrgMemberNames(session?.currentOrgId);
  const actor = (id: string) => memberLabel(id, session?.userId, names);
  const [view, setView] = useState<ReleaseOverview | null>(null);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void readConsultingRelease(projectId, batchId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setFailed(false);
      setView(result);
      onOverview(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [projectId, batchId, reload, onOverview]);

  async function write(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof ApiError && failure.reasonCode === "release_stale" ? t.stale : t.errorWrite);
    } finally {
      setReload(value => value + 1);
      setBusy(false);
    }
  }

  const title = mode === "checklist" ? t.readiness : t.authorization;
  const batch = view?.batch;
  const packet = view?.packet;
  const available = !busy && !failed && !readOnly;
  const viewerRole = view?.viewerRole;
  return <section aria-label={title} className="space-y-3 rounded-control border border-border p-3 text-13">
    <h3 className="text-14 font-semibold">{title}</h3>
    {failed && <div className="flex flex-wrap items-center gap-2">
      <p role="alert">{t.error}</p><Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>{t.reload}</Button>
    </div>}
    {!view && !failed && <p role="status">{t.loading}</p>}
    {view && !batch && <p>{t.empty}</p>}
    {view && batch && <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={view.state === "authorized" ? "success" : "neutral"}>{t.states[view.state]}</Badge>
        <Link className="text-primary underline" href={withPilotBatch(pilotHref, batch.id)}>{t.pilot}</Link>
        <Link className="text-primary underline" href={withPilotBatch(mode === "checklist" ? decisionHref : checklistHref, batch.id)}>
          {mode === "checklist" ? t.approval : t.checklist}
        </Link>
      </div>
      {view.evidence && <div className="flex flex-wrap gap-3">
        <p>{t.candidate} · v{view.evidence.candidate.version}</p>
        <p>{t.acceptedChecklist} · v{view.evidence.checklist.version}</p>
      </div>}
      {view.gaps.length > 0 && <ul className="list-disc ps-5 text-muted-foreground">
        {view.gaps.map(gap => <li key={gap}>{t.gaps[gap]}</li>)}
      </ul>}
      {mode === "decision" && <>
        {packet ? <>
          <PacketDetails packet={packet} signoffs={view.signoffs} t={t} actor={actor} zh={zh} />
          <Button size="sm" variant="outline" onClick={() => downloadPilotData("A19-D02.json", {
            state: view.state, packet, signoffs: view.signoffs,
          })}>{t.download}</Button>
          {view.state === "authorized" && <Link className="ml-2 text-primary underline" href={withPilotBatch(rolloutHref, batch.id)}>{t.next}</Link>}
          {viewerRole && view.state === "awaiting_signoff" && !view.signoffs.some(row => row.role === viewerRole) && !readOnly &&
            <SignoffForm key={packet.id} t={t} available={available} onSubmit={input =>
              write(() => signConsultingRelease(projectId, batch.id, packet.id, { ...input, packetDigest: packet.packetDigest }))} />}
        </> : <p>{t.noPacket}</p>}
        {view.canOpen && view.evidence && !readOnly && <details open={!packet}>
          <summary className="cursor-pointer font-medium">{t.prepare}</summary>
          <ReleaseForm t={t} available={available} view={view} nameOf={id => names.get(id) ?? id}
            onSubmit={input => write(() => openConsultingRelease(projectId, batch.id, input))} />
        </details>}
        {view.history.length > 0 && <details>
          <summary className="cursor-pointer">{t.prior}</summary>
          <ul className="space-y-2">{view.history.map(item => <li key={item.packet.id}>
            <PacketDetails packet={item.packet} signoffs={item.signoffs} t={t} actor={actor} zh={zh} />
          </li>)}</ul>
        </details>}
      </>}
      {error && <p role="alert">{error}</p>}
    </>}
  </section>;
}

function PacketDetails({ packet, signoffs, t, actor, zh }: {
  packet: ReleasePacket; signoffs: ReleaseSignoff[]; t: Copy; actor: (id: string) => string; zh: boolean;
}) {
  const format = (value: string) => new Date(value).toLocaleString(zh ? "zh-CN" : "en-US");
  return <div className="space-y-2 border-t border-border pt-2">
    <p>{t.queue} {packet.queue} · {t.limit} {packet.firstWaveLimit}</p>
    <p>{format(packet.opensAt)} – {format(packet.closesAt)}</p>
    <p>{t.rollback} {packet.rollbackRef}</p>
    <ul className="space-y-1">
      {([["business", t.business, packet.businessReviewerId], ["it", t.reviewers, packet.itReviewerId]] as const).map(([role, label, id]) => {
        const signed = signoffs.find(row => row.role === role);
        return <li key={role}>
          <p>{label} · {actor(id)} · {signed ? signed.decision === "approve" ? t.signed : t.rejected : t.pending}</p>
          {signed && <p className="whitespace-pre-wrap break-words text-muted-foreground">{format(signed.signedAt)} {signed.reason}</p>}
        </li>;
      })}
    </ul>
  </div>;
}

function ReleaseForm({ t, available, view, nameOf, onSubmit }: {
  t: Copy; available: boolean; view: ReleaseOverview; nameOf: (id: string) => string;
  onSubmit: (input: ReleasePacketInput) => void;
}) {
  const [itReviewerId, setReviewer] = useState("");
  const [firstWaveLimit, setLimit] = useState("");
  const [opensAt, setOpens] = useState("");
  const [closesAt, setCloses] = useState("");
  const [rollbackRef, setRollback] = useState("");
  const parsed = ReleasePacketInput.safeParse({
    evidenceDigest: view.evidence?.digest, itReviewerId, firstWaveLimit: Number(firstWaveLimit),
    opensAt: toTimestamp(opensAt), closesAt: toTimestamp(closesAt), rollbackRef,
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (available && parsed.success) onSubmit(parsed.data);
  }
  return <form onSubmit={submit} className="grid gap-2 py-2 sm:grid-cols-2">
    <label className="flex flex-col gap-1">{t.it}
      <select className={field} value={itReviewerId} onChange={event => setReviewer(event.currentTarget.value)} required>
        <option value="">{t.it}</option>
        {view.itCandidates.map(member => <option value={member.userId} key={member.userId}>{nameOf(member.userId)}</option>)}
      </select>
    </label>
    <label className="flex flex-col gap-1">{t.limit}<input className={field} type="number" min={1} max={view.batch?.sampleLimit}
      value={firstWaveLimit} onChange={event => setLimit(event.currentTarget.value)} required /></label>
    <label className="flex flex-col gap-1">{t.opens}<input className={field} type="datetime-local" value={opensAt}
      onChange={event => setOpens(event.currentTarget.value)} required /></label>
    <label className="flex flex-col gap-1">{t.closes}<input className={field} type="datetime-local" value={closesAt}
      onChange={event => setCloses(event.currentTarget.value)} required /></label>
    <label className="flex flex-col gap-1">{t.rollback}<input className={field} value={rollbackRef} maxLength={60}
      onChange={event => setRollback(event.currentTarget.value)} required /></label>
    <div className="flex items-end"><Button size="sm" type="submit" disabled={!available || !parsed.success}>{t.save}</Button></div>
  </form>;
}

function SignoffForm({ t, available, onSubmit }: {
  t: Copy; available: boolean; onSubmit: (input: Omit<ReleaseSignoffInput, "packetDigest">) => void;
}) {
  const [decision, setDecision] = useState<ReleaseSignoffInput["decision"]>("approve");
  const [reason, setReason] = useState("");
  const valid = decision === "approve" || Boolean(reason.trim());
  return <form className="grid gap-2 border-t border-border pt-2" onSubmit={event => {
    event.preventDefault();
    if (available && valid) onSubmit({ decision, reason: reason.trim() || undefined });
  }}>
    <label className="flex flex-col gap-1">{t.record}
      <select className={field} value={decision} onChange={event => setDecision(event.currentTarget.value === "return" ? "return" : "approve")}>
        <option value="approve">{t.approve}</option><option value="return">{t.return}</option>
      </select>
    </label>
    <label className="flex flex-col gap-1">{t.reason}<input className={field} value={reason} maxLength={1000}
      onChange={event => setReason(event.currentTarget.value)} required={decision === "return"} /></label>
    <Button size="sm" type="submit" className="justify-self-start" disabled={!available || !valid}>{t.record}</Button>
  </form>;
}
