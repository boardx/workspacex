"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { FollowthroughInput, type FollowthroughAction, type FollowthroughEvent, type ReleaseOverview } from "@repo/contracts/consulting-release";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { downloadPilotData, withPilotBatch } from "@/lib/live-consulting-pilot";
import { readConsultingRelease, recordConsultingFollowthrough } from "@/lib/live-consulting-release";
import { memberLabel, useOrgMemberNames } from "@/lib/use-org-member-names";

const copy = {
  zh: {
    title: "阶段交接记录", loading: "正在读取交接…", error: "暂时无法读取项目交接。", reload: "重新读取",
    prerequisite: "请先完成 A19 业务与 IT 联合签认。", release: "查看 A19 签认依据", awaiting: "等待当前阶段负责人或前序确认。",
    evidenceChanged: "依据或项目成员已变化。需要核对后才能继续。", required: "需确认的固定版",
    receipt: "凭证编号或确认说明", rollback: "已签认的回退凭证编号", samples: "首批实际样本数", receiver: "选择客户接手人",
    decisions: { continue: "提交下一轮范围评审", hold: "暂缓扩围", close: "结束本轮" },
    choose: "选择决定", save: "保存交接记录", failed: "记录未保存，请核对权限、版本和凭证。",
    timeline: "已记录的交接", output: "导出交接记录", next: "打开下一步",
    labels: { start: "登记灰度已开始", pause: "登记暂停", rollback: "登记已回退", verify_recovery: "确认恢复", stabilize: "确认首批观察结果", assign: "指定客户接手人", takeover: "客户确认接管", accept: "确认验收与移交", review: "提交价值复盘", decide: "确认续约和扩围决定" },
  },
  en: {
    title: "Stage handoff record", loading: "Loading handoff…", error: "Could not read the project handoff.", reload: "Reload",
    prerequisite: "Complete business and IT sign-off in A19 first.", release: "View A19 sign-off", awaiting: "Waiting for the stage owner or a prior confirmation.",
    evidenceChanged: "Evidence or project membership changed. Review the basis before continuing.", required: "Pinned versions awaiting acceptance",
    receipt: "Receipt reference or confirmation note", rollback: "Approved rollback reference", samples: "Actual first-wave sample count", receiver: "Choose the customer operator",
    decisions: { continue: "Submit the next scope for review", hold: "Hold expansion", close: "Close this cycle" },
    choose: "Choose the decision", save: "Save handoff record", failed: "Could not save. Check your role, versions and receipt.",
    timeline: "Recorded handoffs", output: "Export handoff records", next: "Open next step",
    labels: { start: "Record rollout start", pause: "Record pause", rollback: "Record rollback", verify_recovery: "Confirm recovery", stabilize: "Accept first-wave results", assign: "Assign customer operator", takeover: "Confirm customer takeover", accept: "Confirm acceptance and transfer", review: "Submit value review", decide: "Confirm renewal and expansion decision" },
  },
};
type Copy = typeof copy[keyof typeof copy];
export const followthroughStages = {
  "A20-T20": ["start", "pause", "rollback", "verify_recovery", "stabilize"],
  "A21-T21": ["assign", "takeover"], "A22-D03": ["accept"], "A23-T23": ["review"], "A24-D03": ["decide"],
} as const satisfies Record<string, readonly FollowthroughAction[]>;
type StageCode = keyof typeof followthroughStages;
export function isFollowthroughStage(code: string): code is StageCode {
  return Object.hasOwn(followthroughStages, code);
}
export function followthroughLabel(action: FollowthroughAction, zh: boolean) {
  return copy[zh ? "zh" : "en"].labels[action];
}

const nextStage: Partial<Record<FollowthroughAction, StageCode>> = {
  stabilize: "A21-T21", takeover: "A22-D03", accept: "A23-T23", review: "A24-D03",
};

export default function ConsultingFollowthroughPanel({ projectId, batchId, code, zh, readOnly, href, onView }: {
  projectId: string; batchId?: string; code: StageCode; zh: boolean; readOnly: boolean;
  href: (code: string) => string; onView: (view: ReleaseOverview) => void;
}) {
  const t = copy[zh ? "zh" : "en"];
  const session = useOptionalSession()?.session;
  const names = useOrgMemberNames(session?.currentOrgId);
  const actorLabel = (id: string) => memberLabel(id, session?.userId, names);
  const [view, setView] = useState<ReleaseOverview | null>(null);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<FollowthroughAction | null>(null);
  useEffect(() => {
    const request = new AbortController();
    void readConsultingRelease(projectId, batchId, request.signal).then(data => {
      if (request.signal.aborted) return;
      setFailed(false);
      setView(data);
      onView(data);
    }).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [projectId, batchId, onView, reload]);

  const packet = view?.packet;
  const ledger = view?.followthrough;
  const allowed: readonly FollowthroughAction[] = followthroughStages[code];
  const actions = ledger?.actions.filter(action => allowed.includes(action)) ?? [];
  const last = ledger?.events.at(-1);
  const next = last && nextStage[last.action];
  async function save(input: FollowthroughInput) {
    if (!packet) return;
    setBusy(true);
    setError(false);
    try {
      await recordConsultingFollowthrough(projectId, packet.batchId, packet.id, input);
      setSelected(null);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setReload(value => value + 1);
    }
  }

  return <section aria-label={t.title} className="space-y-3 rounded-control border border-border p-3 text-13">
    <h3 className="text-14 font-semibold">{t.title}</h3>
    {failed && <div><p role="alert">{t.error}</p><Button variant="outline" size="sm" onClick={() => setReload(value => value + 1)}>{t.reload}</Button></div>}
    {!view && !failed && <p role="status">{t.loading}</p>}
    {view && <Link className="text-primary underline" href={view.batch ? withPilotBatch(href("A19-D02"), view.batch.id) : href("A19-D02")}>{t.release}</Link>}
    {view && !packet && <p>{t.prerequisite}</p>}
    {packet && ledger && <>
      {ledger.evidenceChanged && <p role="status" className="font-medium">{t.evidenceChanged}</p>}
      {ledger.missingDeliverables.length > 0 && <div><p>{t.required}</p><ul className="list-disc ps-5">{ledger.missingDeliverables.map(item =>
        <li key={item}><Link className="text-primary underline" href={withPilotBatch(href(item), packet.batchId)}>{item}</Link></li>)}</ul></div>}
      <div className="flex flex-wrap gap-2">
        {!readOnly && actions.map(action => <Button key={action} size="sm" type="button" aria-pressed={selected === action}
          disabled={failed || busy} onClick={() => setSelected(action)}>{t.labels[action]}</Button>)}
        {last && next && !ledger.evidenceChanged && <Link className="text-primary underline" href={withPilotBatch(href(next), packet.batchId)}>{t.next} {next}</Link>}
      </div>
      {!actions.length && !next && !ledger.evidenceChanged && <p>{view.state === "authorized" || last ? t.awaiting : t.prerequisite}</p>}
      {selected && actions.includes(selected) && !readOnly && <HandoffForm key={`${packet.id}:${selected}`} action={selected} packet={packet}
        candidates={ledger.receiverCandidates} t={t} actorLabel={actorLabel} saving={busy || failed} save={save} />}
      {error && <p role="alert">{t.failed}</p>}
      {ledger.events.length > 0 && <>
        <h4 className="font-medium">{t.timeline}</h4>
        <ol className="space-y-2">{ledger.events.map(event => <EventItem key={event.id} event={event} t={t} actorLabel={actorLabel} />)}</ol>
        <Button variant="outline" size="sm" onClick={() => downloadPilotData(`${code}-handoff.json`, {
          packet, signoffs: view.signoffs, followthrough: ledger.events,
        })}>{t.output}</Button>
      </>}
    </>}
  </section>;
}

function EventItem({ event, t, actorLabel }: { event: FollowthroughEvent; t: Copy; actorLabel: (id: string) => string }) {
  return <li className="rounded-control border border-border p-2">
    <p><b>{t.labels[event.action]}</b> · {actorLabel(event.actorId)} · <time dateTime={event.recordedAt}>{new Date(event.recordedAt).toLocaleString()}</time></p>
    <p className="break-words">{event.receiptRef}</p>
    {event.receiverId && <p>{t.receiver} · {actorLabel(event.receiverId)}</p>}
    {event.sampleCount !== null && <p>{t.samples} · {event.sampleCount}</p>}
    {event.decision && <p>{t.decisions[event.decision]}</p>}
    {event.evidence.length > 0 && <p className="text-muted-foreground">{event.evidence.map(row => `${row.code} · v${row.version}`).join(" / ")}</p>}
  </li>;
}

const field = "h-8 rounded-control border border-border bg-background px-2";
function HandoffForm({ action, packet, candidates, t, actorLabel, saving, save }: {
  action: FollowthroughAction; packet: NonNullable<ReleaseOverview["packet"]>; candidates: string[]; t: Copy;
  actorLabel: (id: string) => string; saving: boolean; save: (input: FollowthroughInput) => Promise<void>;
}) {
  const [receiptRef, setReceipt] = useState(action === "rollback" ? packet.rollbackRef : "");
  const [sampleCount, setSampleCount] = useState("");
  const [receiverId, setReceiver] = useState("");
  const [decision, setDecision] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const parsed = FollowthroughInput.safeParse({ action, requestId, packetDigest: packet.packetDigest, receiptRef,
    ...(action === "start" ? { sampleCount: Number(sampleCount) } : action === "assign" ? { receiverId } : action === "decide" ? { decision } : {}),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (parsed.success && !saving) void save(parsed.data);
  }
  return <form className="grid gap-2" onSubmit={submit}>
    <label className="grid gap-1">{action === "rollback" ? t.rollback : t.receipt}<input className={field} maxLength={200}
      value={receiptRef} onChange={event => setReceipt(event.currentTarget.value)} required readOnly={action === "rollback"} /></label>
    {action === "start" && <label className="grid gap-1">{t.samples}<input className={field} type="number" min={1}
      max={packet.firstWaveLimit} value={sampleCount} onChange={event => setSampleCount(event.currentTarget.value)} required /></label>}
    {action === "assign" && <label className="grid gap-1">{t.receiver}<select className={field} value={receiverId} onChange={event => setReceiver(event.currentTarget.value)} required>
      <option value="">{t.receiver}</option>{candidates.map(id => <option key={id} value={id}>{actorLabel(id)}</option>)}
    </select></label>}
    {action === "decide" && <label className="grid gap-1">{t.choose}<select className={field} value={decision} onChange={event => setDecision(event.currentTarget.value)} required>
      <option value="">{t.choose}</option>{Object.entries(t.decisions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>}
    <Button type="submit" size="sm" className="justify-self-start" disabled={saving || !parsed.success}>{t.save}</Button>
  </form>;
}
