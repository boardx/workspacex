"use client";

import { useEffect, useState } from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { listDeliveryReviews, requestDeliveryReview, decideDeliveryReview, type DeliveryReview, type DeliveryDecision } from "@/lib/live-delivery-reviews";
import { listNonWorkshopMembers, type ListNonWorkshopMembersOut } from "@/lib/live-project-collaborators";

import { DeliveryVerificationAction } from "./delivery-verification-action";

const copy = {
  zh: {
    title: "固定版评审", history: "历史评审", none: "当前固定版待发起评审。", loading: "正在读取评审…",
    reviewer: "评审人", choose: "选择项目协作者", request: "发起评审", note: "评审意见", accept: "确认成果",
    changes: "退回补充", waiting: "待评审", accepted: "已确认", changes_requested: "待补充",
    unavailable: "评审暂时不可用，请重试。", changed: "固定版或评审状态已更新，请刷新成果后重试。",
    retry: "重新读取", noReviewer: "邀请项目协作者后可指定评审人。",
  },
  en: {
    title: "Pinned version review", history: "Review history", none: "This version is ready to request review.", loading: "Loading review…",
    reviewer: "Reviewer", choose: "Choose a project collaborator", request: "Request review", note: "Review note", accept: "Accept deliverable",
    changes: "Request changes", waiting: "Awaiting review", accepted: "Accepted", changes_requested: "Changes requested",
    unavailable: "Review is unavailable. Try again.", changed: "The version or review changed. Refresh this deliverable and try again.",
    retry: "Reload review", noReviewer: "Invite a project collaborator to assign a reviewer.",
  },
};

export default function DeliveryClientReview({ projectId, deliveryCode, bindingId, zh, readOnly }: {
  projectId: string;
  deliveryCode: string;
  bindingId: string;
  zh: boolean;
  readOnly: boolean;
}) {
  const t = zh ? copy.zh : copy.en;
  const userId = useOptionalSession()?.session?.userId;
  const [members, setMembers] = useState<ListNonWorkshopMembersOut["members"]>([]);
  const [reviews, setReviews] = useState<DeliveryReview[] | null>(null);
  const [reviewer, setReviewer] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"load" | "changed" | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void listDeliveryReviews({ projectId, deliveryCode }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setReviews(result.reviews); })
      .catch(() => { if (!controller.signal.aborted) setError("load"); });
    void listNonWorkshopMembers(projectId).then(result => {
      if (!controller.signal.aborted) setMembers(result.members);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [projectId, deliveryCode, reload]);

  const active = reviews?.find(row => row.bindingId === bindingId);
  const history = reviews?.filter(row => row.bindingId !== bindingId) ?? [];
  const isOwner = members.some(member => member.userId === userId && member.role === "owner");
  const candidates = members.filter(member => member.role === "collaborator");
  const label = (id: string) => members.find(member => member.userId === id)?.displayName ?? t.reviewer;

  async function submit(decision?: DeliveryDecision) {
    setBusy(true);
    setError(null);
    try {
      const scope = { projectId, deliveryCode, bindingId };
      const result = decision
        ? await decideDeliveryReview({ ...scope, decision, ...(note.trim() ? { note: note.trim() } : {}) })
        : await requestDeliveryReview({ ...scope, reviewerId: reviewer });
      setReviews(current => [result, ...(current ?? []).filter(row => row.bindingId !== result.bindingId)]);
    } catch (failure) {
      setError(failure instanceof ApiError && failure.reasonCode === "VERSION_CHANGED" ? "changed" : "load");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={t.title} className="space-y-3 rounded-control border border-border p-3">
      <h3 className="text-14 font-semibold">{t.title}</h3>
      {error && <div className="space-y-2">
        <p role="alert" className="text-13 text-muted-foreground">{error === "changed" ? t.changed : t.unavailable}</p>
        <Button size="sm" variant="outline" onClick={() => { setError(null); setReload(key => key + 1); }}>{t.retry}</Button>
      </div>}
      {reviews === null && !error && <p role="status" className="text-13 text-muted-foreground">{t.loading}</p>}
      {reviews && !active && <p className="text-13 text-muted-foreground">{t.none}</p>}
      {reviews && !active && isOwner && !readOnly && !error && (candidates.length ? <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={event => { event.preventDefault(); if (reviewer && !busy) void submit(); }}
      >
        <label className="flex min-w-0 flex-col gap-1 text-13">{t.reviewer}
          <select className="h-8 max-w-full rounded-control border border-border bg-background px-2" value={reviewer}
            disabled={busy} onChange={event => setReviewer(event.currentTarget.value)}>
            <option value="">{t.choose}</option>
            {candidates.map(member => <option key={member.userId} value={member.userId}>{member.displayName}</option>)}
          </select>
        </label>
        <Button size="sm" type="submit" disabled={!reviewer || busy}>{t.request}</Button>
      </form> : <p className="text-13 text-muted-foreground">{t.noReviewer}</p>)}
      {active && <div aria-live="polite" className="space-y-1 text-13">
        <p className="font-medium">{t[active.decision ?? "waiting"]} · {label(active.reviewerId)}</p>
        {active.note && <p className="whitespace-pre-wrap break-words text-muted-foreground">{active.note}</p>}
      </div>}
      {active?.reviewerId === userId && active && !active.decision && !readOnly && !error && <div className="space-y-2">
        <label className="flex flex-col gap-1 text-13">{t.note}
          <textarea rows={2} maxLength={2000} value={note} onChange={event => setNote(event.currentTarget.value)}
            className="rounded-control border border-border bg-background p-2" disabled={busy} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => void submit("accepted")}>{t.accept}</Button>
          <Button size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => void submit("changes_requested")}>{t.changes}</Button>
        </div>
      </div>}
      {isOwner && active?.decision === "accepted" && !readOnly && !error && <DeliveryVerificationAction
        key={bindingId} scope={{ projectId, deliveryCode, bindingId }} zh={zh} />}
      {isOwner && active?.decision === "accepted" && !readOnly && !error && deliveryCode === "A16-T16" &&
        <DeliveryVerificationAction key={`pilot-${bindingId}`} scope={{ projectId, deliveryCode, bindingId }} zh={zh} pilot />}
      {history.length > 0 && <details>
        <summary className="cursor-pointer text-13 font-medium">{t.history}</summary>
        <ul className="space-y-2 pt-2 text-13">
          {history.map(row => <li key={row.bindingId}>
            <p>{row.artifactTitle} · v{row.artifactVersion} · {t[row.decision ?? "waiting"]}</p>
            {row.note && <p className="whitespace-pre-wrap break-words text-muted-foreground">{row.note}</p>}
          </li>)}
        </ul>
      </details>}
    </section>
  );
}
