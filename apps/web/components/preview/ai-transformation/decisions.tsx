import { useState } from "react";
import { Check, ChevronRight, CircleDot, ClipboardCheck, FileText, Info, ShieldCheck, Timer, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { people, permitted, phaseLabel, responsible, transition, verbs, type Pilot, type Action, type Role } from "./model";
import { Block, Modal, Person, Row } from "./parts";

const proofs = [
  { name: "人机分工约定", version: "v3", kind: "客服主管与 IT 确认", body: "客服只把脱敏工单和适用的政策片段交给 AI。AI 提供草稿与引用，不接入发信或写回工具。客服核对后在业务系统发送。无匹配政策或涉及退款时转人工。" },
  { name: "试点报告", version: "v2", kind: "20 件配对工单", body: "同一批 20 件售后工单，比较人工与辅助流程，耗时包括查证、改稿和例外处置。两组中位时长分别为 12 和 8 分钟。16 件草稿获确认，2 件缺政策、2 件涉及退款，均由人工处理完毕。样本较小，仅支持限定验证。" },
  { name: "放行核对单", version: "v1", kind: "回退演练已完成", body: "审计摘要 R-17 覆盖全部 20 件试点工单，未授权写回 0 次、外发 0 次。客户 IT 已完成切回人工演练。发现越权、缺少审计或转人工失败时立即暂停，按 RB-07 恢复人工队列。" },
] as const;

export function Proofs() {
  const [open, setOpen] = useState<typeof proofs[number] | null>(null);
  return <Block title="共同确认的依据" testId="proofs" aside={<span className="text-12 text-muted-foreground">仅含授权摘要</span>}>
    <div className="divide-y divide-border-subtle border-y border-border-subtle">{proofs.map((p,i) =>
      <Row title={p.name + " " + p.version} detail={p.kind} onClick={() => setOpen(p)} testId={"proof-" + i} key={p.name} />)}</div>
    {open && <Modal close={() => setOpen(null)} title={open.name + " " + open.version} description={open.kind}>
      <p className="leading-7">{open.body}</p>
      <p className="flex gap-2 rounded-card bg-muted p-3 text-13 text-muted-foreground"><ShieldCheck className="size-4 shrink-0" />双方可读此版本摘要。原始工单保留在客户系统。</p>
    </Modal>}
  </Block>;
}

export function Evidence({ review }: { review?: () => void }) {
  return <Block title="售后回复草拟" testId="evidence" aside={review &&
    <Button variant="ghost" size="sm" onClick={review} data-testid="see-proof">核对证据 <ChevronRight className="size-3.5" /></Button>}>
    <div className="rounded-container border border-border bg-card p-5">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <div className="flex items-center gap-2 text-13 text-muted-foreground"><Timer className="size-4" />单件处理中位时长</div>
          <div className="my-3 flex items-baseline gap-2 tabular-nums">
            <strong className="text-30 tracking-tight">8</strong> 分钟 <span className="ml-1 text-13 font-medium text-success">缩短 33.3%</span>
          </div>
          <div className="space-y-2 text-12 text-muted-foreground">
            {([["人工",12],["目标",9],["试点",8]] as const).map(([key,n],i) =>
              <div key={key} className="flex items-center gap-3"><span>{key}</span>
                <svg viewBox="0 0 120 6" preserveAspectRatio="none" className="h-2 min-w-0 flex-1" aria-hidden>
                  <rect x="0" y="0" rx="2" width="120" height="6" className="fill-muted" />
                  <rect x="0" y="0" rx="2" width={n * 10} height="6" className={["fill-muted-foreground","fill-brand-ink","fill-success"][i]} />
                </svg><span className="w-5 text-right tabular-nums">{n}</span>
              </div>)}
          </div>
        </div>
        <div className="md:border-l md:border-border md:pl-6">
          <div className="flex items-center gap-2 text-13 text-muted-foreground"><ClipboardCheck className="size-4" />草稿确认率</div>
          <div className="my-3 flex items-baseline gap-3"><strong className="text-30">80%</strong><span className="text-13 text-success">达到门槛</span></div>
          <div className="flex gap-1" aria-label="16 件确认、4 件人工处置">{Array.from({length:20},(_,i) =>
            <span key={i} className={cn("h-5 flex-1 rounded-sm", i < 16 ? "bg-success" : "bg-border")} />)}</div>
          <p className="mt-2 text-12 text-muted-foreground">16 件确认，4 件转人工并结清</p>
        </div>
      </div>
      <p className="mt-5 flex gap-2 border-t border-border-subtle pt-3 text-12 text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />20 件配对样本，含复核时间。未授权写回和外发均为 0 次。</p>
    </div>
  </Block>;
}

const requirements: Record<Action, string> = {
  submit: "仅向林夏与陈越发送本次范围和三份已确认摘要。顾问底稿、原始工单不随包发送。",
  approve: "只对本版范围签认。业务与 IT 都同意后，仍需 IT 在窗口内单独启动。",
  return: "另一位评审人将停止签认。顾问修改后需重新发起，旧意见保留。",
  start: "确认在批准窗口内已由 IT 启动。只记录外部执行回执，系统不会发送工单。",
  pause: "暂停新增工单，现有工单转人工处理。请记录异常和处置凭证。",
  rollback: "停止本批 AI 辅助，切回人工队列。恢复前必须重新评估。",
  takeover: "确认已接收值班表和手册，独立验证正常工单、异常接手和回退流程。",
  accept: "确认本场景达到约定交接条件。其他场景继续推进，项目不自动结项。",
};
function DecisionForm({ action, role, pilot, close, commit }: {
  action: Action; role: Role; pilot: Pilot; close: () => void; commit: (next: Pilot) => void;
}) {
  const last = pilot.history.at(-1);
  const [note,setNote] = useState("");
  const [cap,setCap] = useState(String(last?.limit ?? 50));
  const [error,setError] = useState("");
  const submit = action === "submit";
  const explain = submit && pilot.phase === "returned";
  const reason = explain ? "如何处理上版意见" : action === "return" ? "退回原因" : "执行或演练回执";
  const needsNote = explain || !(submit || action === "approve");
  return <Modal title={verbs[action] + " · v" + (pilot.history.length + (submit ? 1 : 0))}
    description={requirements[action] + " 本次仅演示。"} close={close}>
    <div className="space-y-1 rounded-card bg-panel p-4 text-13">
      <strong>售后回复草拟 · 华东普通售后队列</strong>
      <p>12 月 16 日 09:00 至 17:00（上海） · 上限 {cap || "—"} 单</p>
      <p>人工逐单发送，异常切回人工 · 回退方案 RB-07</p>
      <p>{proofs.map(p => p.name + " " + p.version).join("、")}</p>
    </div>
    {explain && <p className="break-words text-warning-tint-foreground">上次退回意见　{last?.reason}</p>}
    {submit && <label className="space-y-2 text-13">首批工单上限（1 至 50）
      <Input data-testid="wave-limit" type="number" min={1} max={50} value={cap} onChange={e => setCap(e.target.value)} />
    </label>}
    {needsNote && <label className="space-y-2 text-13">{reason}（必填）
      <Textarea data-testid="decision-note" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
    </label>}
    {error && <p role="alert" data-testid="err-form" className="text-13 text-destructive">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button data-testid="cancel-decision" variant="outline" onClick={close}>取消</Button>
      <Button variant={action === "rollback" || action === "pause" ? "destructive" : "primary"} data-testid="confirm-decision" onClick={() => {
        const next = transition(pilot,role,action,note,Number(cap));
        if (next === pilot) { setError(needsNote && !note.trim() ? "请填写" + reason : "请填写 1 至 50 的整数。"); return; }
        commit(next); close();
      }}>确认{verbs[action]}</Button>
    </div>
  </Modal>;
}
export function DecisionPanel({ pilot, role, commit, details }: {
  pilot: Pilot; role: Role; commit: (next: Pilot) => void; details?: () => void;
}) {
  const [action,setAction] = useState<Action | null>(null);
  const review = pilot.history.at(-1);
  const actions = permitted(pilot,role);
  const names = responsible(pilot).map(who => people[who].name).join("、");
  const hasVoted = pilot.phase === "waiting" && (role === "it" || role === "business") && review?.votes[role];
  return <section data-testid="decision" className="rounded-container border border-border bg-card p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 text-12">
      <span className="flex items-center gap-1.5 font-semibold"><CircleDot className="size-4 text-brand-ink" />当前决定</span>
      <span data-testid="decision-phase" className="rounded-pill bg-accent px-2.5 py-1 font-medium text-accent-foreground">{phaseLabel[pilot.phase]}</span>
    </div>
    <h2 className="mb-2 mt-5 text-18 font-semibold leading-7">{["ready","waiting","returned"].includes(pilot.phase) ?
      "回复助手可以进入首批 " + (review?.limit ?? 50) + " 单吗？" : "售后回复草拟 · 首批 " + review?.limit + " 单"}</h2>
    <p className="text-13 leading-6 text-muted-foreground">仅限华东普通售后队列。AI 起草，客服逐单审核和发送。</p>
    <div className="my-4 flex flex-col gap-2.5 border-y border-border-subtle py-4 text-13">
      {(["business","it"] as const).map(r => {
        const vote = review?.votes[r];
        return <div className="flex items-center gap-2" key={r}><Person who={r} /><span>{people[r].name}</span>
          <span className="text-12 text-muted-foreground">{people[r].title}</span>
          <span className={cn("ml-auto text-12",vote === "approved" ? "text-success" : "text-muted-foreground")}>
            {vote === "approved" ? "已同意" : vote === "returned" ? "已退回" : pilot.phase === "ready" ? "待送审" : pilot.phase === "returned" ? "已中止" : "待签认"}
          </span></div>;
      })}
    </div>
    {review?.reason && <p className="mb-3 break-words rounded-control bg-warning-tint p-3 text-13 text-warning-tint-foreground">退回意见　{review.reason}</p>}
    {review?.change && <p className="mb-3 break-words text-13">v{review.revision} 修订　{review.change}</p>}
    <p className="mb-3 text-12 text-muted-foreground">{hasVoted ? "你已签认。":""}{names ? "下一步由 " + names + " 处理" : "已停止本批次，保留全部记录"}</p>
    <div className="flex flex-col gap-2">
      {actions.map(a => <Button key={a} variant={a === "return" ? "outline" : "primary"} className="w-full" data-testid={"action-" + a} onClick={() => setAction(a)}>
        {a === "submit" && pilot.phase === "returned" ? "修订并重新送审" : verbs[a]}</Button>)}
      {details && <Button variant="outline" data-testid="decision-detail" onClick={details}><FileText className="size-4" />查看评审依据</Button>}
    </div>
    {action && <DecisionForm action={action} role={role} pilot={pilot} close={() => setAction(null)} commit={commit} />}
  </section>;
}

export function Team({ onOpen }: { onOpen: () => void }) {
  return <Button data-testid="team" variant="ghost" className="w-full justify-start gap-2 px-1" onClick={onOpen}>
    <UsersRound className="size-4" />成员与协作边界<ChevronRight className="ml-auto size-4" />
  </Button>;
}
