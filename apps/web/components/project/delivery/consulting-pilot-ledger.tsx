"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PilotCommand, type PilotEvent, type PilotLedger } from "@repo/contracts/consulting-pilot";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useOptionalSession } from "@/components/session/session-provider";
import { memberLabel, useOrgMemberNames } from "@/lib/use-org-member-names";
import { ApiError } from "@/lib/api-client";
import { readPilotLedger, recordPilotEvent } from "@/lib/live-consulting-pilot";
import { scopedWorkflowHref } from "@/lib/workflow-navigation";

const copy = {
  zh: {
    title: "隔离试点记录", loading: "正在读取试点记录…", failed: "未能读取试点记录。", reload: "重新读取",
    empty: "完成 A16 审批后，这里会显示隔离试点批次。", openScope: "查看 A16 授权",
    batch: "样本", scope: "查看批次审批", download: "下载回执数据", history: "历史批次", noSamples: "本批次还没有样本。",
    add: "登记合成样本", sampleId: "合成样本编号", policy: "政策编号（可空）", risk: "风险",
    routine: "常规", high: "高风险", register: "登记样本", review: "确认草稿", manual: "登记人工处置",
    resolution: "复核或处置凭证编号", timeline: "查看处置记录",
    limit: "本批次已达到样本上限。", changed: "批次授权已变更，请重新读取。", conflict: "该样本已有不同的记录。",
    unauthorized: "本批次的指定评审人可以提交处置结果。", fallback: "提交未成功，请检查输入或重新读取。",
    status: { awaiting_review: "待复核", manual_required: "已转人工", draft_confirmed: "草稿已确认", manual_closed: "人工处置完成" },
    reason: { policy_available: "已登记政策编号", missing_policy: "缺少政策编号", high_risk: "高风险", review_confirmed: "人工已复核", manual_completed: "人工已登记凭证" },
  },
  en: {
    title: "Isolated pilot ledger", loading: "Loading pilot records…", failed: "Unable to load pilot records.", reload: "Reload",
    empty: "An isolated batch will appear here after A16 approval.", openScope: "View A16 authorization",
    batch: "Samples", scope: "View batch approval", download: "Download receipt data", history: "Past batch", noSamples: "This batch has no samples yet.",
    add: "Register a synthetic sample", sampleId: "Synthetic sample ID", policy: "Policy code (optional)", risk: "Risk",
    routine: "Routine", high: "High risk", register: "Register sample", review: "Confirm draft", manual: "Record manual resolution",
    resolution: "Review or resolution reference", timeline: "View disposition history",
    limit: "The batch has reached its sample limit.", changed: "The batch authorization changed. Reload the ledger.",
    conflict: "This sample already has a different record.",
    unauthorized: "The designated reviewer can submit disposition results.", fallback: "Submission failed. Check the input or reload.",
    status: { awaiting_review: "Awaiting review", manual_required: "Routed to manual review", draft_confirmed: "Draft confirmed", manual_closed: "Manual resolution recorded" },
    reason: { policy_available: "Policy code recorded", missing_policy: "Missing policy code", high_risk: "High risk", review_confirmed: "Reviewed by a person", manual_completed: "Resolution reference recorded" },
  },
};

type PilotCopy = typeof copy.zh | typeof copy.en;
const fieldStyle = "h-8 max-w-full rounded-control border border-border bg-background px-2";
const resolved = new Set<PilotEvent["kind"]>(["draft_confirmed", "manual_closed"]);

export default function ConsultingPilotLedger({ projectId, batchId, zh, readOnly, authorizationHref, onLedger }: {
  projectId: string;
  batchId?: string;
  zh: boolean;
  readOnly: boolean;
  authorizationHref: string;
  onLedger: (ledger: PilotLedger | null) => void;
}) {
  const t = zh ? copy.zh : copy.en;
  const [ledger, setLedger] = useState<PilotLedger | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sampleId, setSampleId] = useState("");
  const [policy, setPolicy] = useState("");
  const [risk, setRisk] = useState<"routine" | "high">("routine");

  useEffect(() => {
    const controller = new AbortController();
    void readPilotLedger(projectId, batchId, controller.signal).then(view => {
      if (!controller.signal.aborted) {
        setLedger(view);
        setLoadError(false);
        onLedger(view);
      }
    }).catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [batchId, projectId, reload, onLedger]);

  async function submit(input: PilotCommand) {
    if (!ledger?.batch || busy || readOnly) return false;
    setBusy(true);
    setRequestError("");
    try {
      const event = await recordPilotEvent(projectId, ledger.batch.id, input);
      setLedger(view => {
        if (!view || view.events.some(row => row.id === event.id)) return view;
        return { ...view, events: [...view.events, event] };
      });
      setReload(key => key + 1);
      return true;
    } catch (error) {
      const reason = error instanceof ApiError ? error.reasonCode : null;
      setRequestError(reason === "pilot_sample_limit" ? t.limit : reason === "pilot_batch_changed" ? t.changed :
        reason === "pilot_sample_conflict" ? t.conflict : reason === "pilot_not_reviewer" ? t.unauthorized : t.fallback);
      setReload(key => key + 1);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const session = useOptionalSession()?.session;
  const names = useOrgMemberNames(session?.currentOrgId);
  const samples = new Map<string, PilotEvent[]>();
  for (const event of ledger?.events ?? []) {
    const existing = samples.get(event.sampleId);
    if (existing) existing.push(event);
    else samples.set(event.sampleId, [event]);
  }
  const batch = ledger?.batch;
  const command = PilotCommand.safeParse({ action: "register", sampleId, risk, policyRef: policy.trim() || null });
  return <section aria-label={t.title} className="space-y-3 rounded-control border border-border p-3 text-13">
    <h3 className="text-14 font-semibold">{t.title}</h3>
    {loadError && <div className="flex flex-wrap items-center gap-2">
      <p role="alert">{t.failed}</p>
      <Button variant="outline" size="sm" onClick={() => { setLoadError(false); setReload(value => value + 1); }}>{t.reload}</Button>
    </div>}
    {!ledger && !loadError && <p role="status">{t.loading}</p>}
    {ledger && !batch && <p>{t.empty} <Link href={authorizationHref} className="text-primary underline">{t.openScope}</Link></p>}
    {batch && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{batch.queue} · {t.batch} {samples.size}/{batch.sampleLimit} {!batch.active && <Badge tone="neutral">{t.history}</Badge>}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={scopedWorkflowHref(`/workflows/runs/${encodeURIComponent(batch.originRunId)}`, projectId)} className="text-primary underline">{t.scope}</Link>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => downloadLedger(ledger)}>{t.download}</Button>
        </div>
      </div>
      {batch.canRegister && !readOnly && <details>
        <summary className="cursor-pointer py-1 font-medium">{t.add}</summary>
        <form className="flex flex-wrap items-end gap-2 py-2" onSubmit={event => {
          event.preventDefault();
          if (command.success) void submit(command.data).then(ok => { if (ok) { setSampleId(""); setPolicy(""); setRisk("routine"); } });
        }}>
          <label className="flex min-w-0 flex-col gap-1">{t.sampleId}<input required className={fieldStyle} maxLength={60} value={sampleId}
            onChange={event => setSampleId(event.currentTarget.value)} /></label>
          <label className="flex min-w-0 flex-col gap-1">{t.policy}<input className={fieldStyle} maxLength={60} value={policy}
            onChange={event => setPolicy(event.currentTarget.value)} /></label>
          <label className="flex flex-col gap-1">{t.risk}<select value={risk} className={fieldStyle}
            onChange={event => setRisk(event.currentTarget.value === "high" ? "high" : "routine")}>
            <option value="routine">{t.routine}</option><option value="high">{t.high}</option>
          </select></label>
          <Button size="sm" type="submit" disabled={busy || !command.success || samples.size >= batch.sampleLimit}>{t.register}</Button>
        </form>
      </details>}
      {requestError && <p role="alert">{requestError}</p>}
      {!samples.size && <p className="text-muted-foreground">{t.noSamples}</p>}
      <ul className="divide-y divide-border">
        {[...samples].map(([id, events]) => <SampleRow key={id} events={events} t={t}
          canReview={batch.canReview && !readOnly} busy={busy} submit={submit}
          actorName={id => memberLabel(id, session?.userId, names)} />)}
      </ul>
    </>}
  </section>;
}

function SampleRow({ events, t, canReview, busy, submit, actorName }: {
  events: PilotEvent[];
  t: PilotCopy;
  canReview: boolean;
  busy: boolean;
  submit: (command: PilotCommand) => Promise<boolean>;
  actorName: (id: string) => string;
}) {
  const [reference, setReference] = useState("");
  const current = events.at(-1)!;
  const intake = events[0]!;
  const done = resolved.has(current.kind);
  const routine = intake.kind === "awaiting_review";
  const action = routine ? t.review : t.manual;
  const command = PilotCommand.safeParse({
    sampleId: intake.sampleId, action: routine ? "confirm_draft" : "close_manual", resolutionRef: reference,
  });
  return <li className="space-y-2 py-2">
    <div className="flex flex-wrap items-center gap-2">
      <b>{intake.sampleId}</b>
      <Badge tone={done ? "success" : routine ? "neutral" : "attention"}>{t.status[current.kind]}</Badge>
      <p className="text-muted-foreground">{t.reason[intake.reason]} {intake.policyRef}</p>
    </div>
    {canReview && !done && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      if (command.success) void submit(command.data);
    }}>
      <label className="flex min-w-0 flex-col gap-1">{t.resolution}<input required className={fieldStyle} maxLength={60} value={reference}
        onChange={event => setReference(event.currentTarget.value)} /></label>
      <Button size="sm" type="submit" disabled={!command.success || busy}>{action}</Button>
    </form>}
    <details className="text-muted-foreground">
      <summary className="cursor-pointer">{t.timeline}</summary>
      <ol className="space-y-1 pt-1">
        {events.map(event => <li key={event.id}>
          {t.status[event.kind]} · {actorName(event.actorId)} · {new Date(event.recordedAt).toLocaleString()} {event.resolutionRef && `· ${event.resolutionRef}`}
        </li>)}
      </ol>
    </details>
  </li>;
}

function downloadLedger(ledger: PilotLedger | null) {
  if (!ledger?.batch) return;
  const blob = new Blob([JSON.stringify(ledger, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `A17-T17-${ledger.batch.queue}.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
