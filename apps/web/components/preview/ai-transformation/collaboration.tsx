import { useState } from "react";
import { BookOpen, ChevronRight, CircleCheck, CircleDashed, MessageSquareText, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { people, operational, estimate, roles, type TimelineEntry, type Role, type Scene } from "./model";
import { Block, Modal, Person } from "./parts";

export function SceneSummary({ scene, close, openReview, openValue }: {
  scene: Scene; close: () => void; openReview: () => void; openValue: () => void;
}) {
  return <Modal title={scene.name} description={scene.owner + " 负责 · " + scene.next} close={close}>
    <div className="space-y-4 break-words leading-6">
      <p>{scene.problem}</p>
      <div className="space-y-2 rounded-card bg-panel p-4"><h3 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4" />人与 AI 的边界</h3><p>{scene.boundary}</p></div>
      <p className="text-13 text-muted-foreground">{scene.source}</p>
    </div>
    {scene.id === "reply" && <Button data-testid="open-review" variant="primary" onClick={openReview}>进入放行评审</Button>}
    {scene.id === "search" && <Button data-testid="open-value" variant="primary" onClick={openValue}>查看客户运营账</Button>}
  </Modal>;
}

export type Task = { name: string; owner: Role; date: string; receipt?: string };
export const sampleTasks: Task[] = [
  { name:"核对智能分派的错分样本",owner:"ops",date:"12 月 15 日" },
  { name:"补充退款争议的人工处置规则",owner:"business",date:"12 月 17 日" },
  { name:"整理一线岗位培训材料",owner:"advisor",date:"12 月 18 日" },
  { name:"确认影子环境禁用写回",owner:"it",date:"12 月 12 日",receipt:"只读验证 IT-12" },
];
export function Tasks({ role, tasks, update }: { role: Role; tasks: Task[]; update: (tasks: Task[]) => void }) {
  const [selected,setSelected] = useState<number | null>(null);
  const [mine,filter] = useState(false);
  const [receipt,setReceipt] = useState("");
  const task = selected === null ? null : tasks[selected];
  return <Block title="联合行动" testId="tasks" aside={<button data-testid="my-tasks" aria-pressed={mine} className="wx-toggle" onClick={()=>filter(!mine)}>{mine?"显示全部":"只看我的"} · {tasks.filter(t=>t.owner===role).length}</button>}>
    <div className="divide-y divide-border-subtle border-y border-border-subtle">
      {mine && !tasks.some(t=>t.owner===role) && <p className="p-4 text-muted-foreground">你没有被指派行动，可查看团队进展。</p>}
      {tasks.map((t,i) => mine && t.owner!==role ? null : <Button data-testid={"task-" + i} key={t.name} variant="ghost" onClick={() => {setReceipt("");setSelected(i);}}
        className="h-auto w-full justify-start gap-3 whitespace-normal px-1 py-3 text-left text-card-foreground">
        {t.receipt ? <CircleCheck className="size-4 shrink-0 text-success" /> : <CircleDashed className="size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1">{t.name}</span><Person who={t.owner}/><span className="text-12 font-normal text-muted-foreground">{people[t.owner].name}　{t.receipt ? "已完成" : t.date}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </Button>)}
    </div>
    {task && <Modal close={() => setSelected(null)} title={task.name} description={people[task.owner].name + " 负责，截止 " + task.date}>
      {task.receipt ? <p className="break-words">结果　{task.receipt}</p> : role === task.owner ? <>
        <label className="space-y-2">结果或回执编号<Textarea value={receipt} maxLength={200} data-testid="task-receipt" onChange={e => setReceipt(e.target.value)} /></label>
        <Button disabled={!receipt.trim()} variant="primary" data-testid="finish-task" onClick={() => {
          update(tasks.map((item,i) => selected === i ? {...item,receipt:receipt.trim()} : item));setSelected(null);
        }}>登记完成</Button>
      </> : <p>仅负责人可以登记本项结果。可在共同讨论中补充意见。</p>}
    </Modal>}
  </Block>;
}

export function Discussion({ role, notes, update }: { role: Role; notes: TimelineEntry[]; update: (notes: TimelineEntry[]) => void }) {
  const [draft,setDraft] = useState("");
  return <Block title="共同讨论" testId="discussion">
    <div className="space-y-4 rounded-container border border-border bg-card p-4">
      {notes.map((n,i) => <div key={i} className="flex items-start gap-3 text-13">
        <Person who={n.actor} /><p className="min-w-0 break-words"><strong className="mb-1 block">{people[n.actor].name}</strong>{n.message}</p>
      </div>)}
      <Textarea aria-label="共同讨论内容" placeholder="向双方项目成员补充背景…" data-testid="comment" value={draft} maxLength={400} onChange={e => setDraft(e.target.value)} />
      <div className="flex items-center justify-between gap-2"><span className="text-12 text-muted-foreground">项目成员可见</span>
        <Button data-testid="post" variant="primary" disabled={!draft.trim()} onClick={() => {update([...notes,{actor:role,message:draft.trim()}]);setDraft("");}}>
          <MessageSquareText className="size-4" />添加意见</Button>
      </div>
    </div>
  </Block>;
}

export function ValueView() {
  const { used,eligible,minutes,rate,model,service,setup } = operational;
  const [count,setCount] = useState(String(used));
  const [time,setTime] = useState(String(minutes));
  const valid = Number.isInteger(Number(count)) && count.trim() !== "" && Number(count) >= 0 && Number(count) <= eligible &&
    time.trim() !== "" && Number(time) >= 0 && Number(time) <= 60;
  const { net, hours, costs } = estimate(Number(count),Number(time));
  const changed = Number(count) !== used || Number(time) !== minutes;
  return <Block title="维修知识检索 · 30 天复盘" testId="value">
    <div className="space-y-5 rounded-container border border-border bg-card p-5">
      <p className="text-13 text-muted-foreground">客户运营人方晴已接管。以下为独立运行样例，与回复草拟试点分开核算。</p>
      <div className="grid grid-cols-2 gap-4 text-13">
        <label className="space-y-2">采用单量 / {eligible}<Input type="number" min={0} max={eligible} value={count} data-testid="value-count" onChange={e => setCount(e.target.value)} /></label>
        <label className="space-y-2">单件净省分钟<Input type="number" min={0} max={60} value={time} data-testid="value-time" onChange={e => setTime(e.target.value)} /></label>
      </div>
      {!valid ? <p className="text-destructive" role="alert" data-testid="err-form">采用单量应为 0 至 {eligible} 的整数，分钟数应在 0 至 60 之间。</p> :
        <div className="wx-estimate space-y-2 rounded-card bg-panel p-4">
          <p className="text-13">{changed ? "假设情景" : "运营样例"} · 30 天净价值估算</p>
          <p className="text-30 font-semibold tabular-nums" data-testid="net-value">¥ {net.toLocaleString("zh-CN",{maximumFractionDigits:2})}</p>
          <p className="text-13">采用率 {(Number(count) / eligible * 100).toFixed(1)}%　释放 {Number(hours.toFixed(2))} 小时</p>
          <div className="wx-meter" data-testid="cost-chart">
            <label>折算工时价值 · ¥{(hours*rate).toLocaleString("zh-CN",{maximumFractionDigits:2})}
              <progress aria-label="折算工时价值" max={Math.max(hours*rate,costs)} value={hours*rate}/></label>
            <label>投入 · ¥{costs.toLocaleString("zh-CN")}
              <progress aria-label="投入" max={Math.max(hours*rate,costs)} value={costs}/></label>
          </div>
          <p className="text-12 text-muted-foreground">工时按每小时 {rate} 元折算，扣除 {costs} 元成本。估算不代表已节省现金。</p>
        </div>}
      <p className="text-13 leading-6">模型 {model} 元，运营 {service} 元，实施摊销 {setup} 元。复核时间已计入单件净节省。扩围前还需核实返工率和一线反馈。</p>
      <div className="flex flex-wrap gap-2">
        <Button data-testid="stress-value" variant="outline" onClick={()=>setCount(String(Math.floor(used/2)))}>试算采用量减半</Button>
        <Button data-testid="reset-value" variant="outline" onClick={() => {setCount(String(used));setTime(String(minutes));}}>恢复运营样例</Button></div>
    </div>
  </Block>;
}
export function TeamDetails({ close }: { close: () => void }) {
  return <Modal close={close} title="成员与协作边界" description="海岚精工授权知行咨询在本期项目内协作，至 2027 年 1 月 31 日。">
    {roles.map(r => <div key={r} className="flex items-center gap-3"><Person who={r} />
      <div><strong>{people[r].name}　{people[r].title}</strong><p className="text-13 text-muted-foreground">{people[r].duty}</p></div></div>)}
    <p className="rounded-card bg-panel p-4 text-13">双方共享场景、行动与经确认的摘要。原始工单留在海岚精工，内部经营资料留在知行咨询。到期后客户保留已接收版本。</p>
  </Modal>;
}
export function PrivateSpace({ close }: { close: () => void }) {
  return <Modal title="顾问内部工作区" description="仅知行咨询可见，客户评审包不会包含此页。" close={close}>
    <h3 className="font-semibold">本周专家投入</h3><p>海岚精工需要 1 人日 IT 评审支持，澜川物流需要 2 人日分析，青禾零售需要 3 人日带教。业务负责人尚未同意扩围，暂不预订实施资源。</p>
    <h3 className="flex items-center gap-2 font-semibold"><BookOpen className="size-4" />可复用的服务模板</h3>
    <p>客服试点 v3 包含问题访谈提纲、人工接手检查表、空白对照试验和接管演练。禁止带出客户样本、身份和业务数据。</p>
  </Modal>;
}
export function AdvisorTip({ add }: { add: () => void }) {
  return <div className="rounded-card bg-ai-tint p-4 text-13 text-ai-tint-foreground">
    <p className="flex items-center gap-2 font-semibold"><Sparkles className="size-4" />AI 顾问建议 · 示例</p>
    <p className="mt-2 leading-6">试点报告 v2 中 4 件例外均转人工。建议在扩大范围前演练一次缺政策时的人工接手。</p>
    <Button variant="ai" className="mt-3" onClick={add} data-testid="ai-suggest">查看演练建议</Button>
  </div>;
}
