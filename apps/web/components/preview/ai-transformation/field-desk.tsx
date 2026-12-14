import { useState } from "react";
import { ArrowDownToLine, ArrowRight, ChevronRight, ClipboardCheck, Play, Plus, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { boards } from "./fieldbook";
import { replay, replayCases } from "./field-replay";
import { applyDesk, canSend, receiptText, stage, workCode, type WorkItem, type DeskAction } from "./desk-model";
import type { Role } from "./model";
import { Block, Modal } from "./parts";

function downloadReceipt(item:WorkItem,slot:number) {
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([receiptText(item,slot)],{type:"text/markdown;charset=utf-8"}));
  link.download=workCode(slot)+"-"+replayCases[item.incident]!.ticket+"-复验记录.md";link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1500);
}

function Capture({save,close}:{save:(item:WorkItem)=>void; close:()=>void}) {
  const [summary,title]=useState("");
  const [observation,note]=useState("");
  const [incident,choose]=useState(1);
  return <Modal title="记录现场问题" description="仅 FDE 可见。选择最接近的合成案例练习复测，文字不会改变规则。请勿输入客户敏感信息。" close={close}>
    <label className="block space-y-2">在哪一步，谁遇到了什么困难？
      <Textarea maxLength={90} data-testid="desk-title" value={summary} onChange={e=>title(e.target.value)} /></label>
    <label className="block space-y-2">观察到的事实与待证假设
      <Textarea maxLength={600} data-testid="desk-note" value={observation} onChange={e=>note(e.target.value)}/></label>
    <div className="flex flex-wrap gap-2">{replayCases.map((c,i)=><Button key={c.ticket}
      data-testid={"match-"+i} variant={incident===i?"primary":"outline"} aria-pressed={incident===i} onClick={()=>choose(i)}>{c.label}</Button>)}</div>
    <Button data-testid="capture-issue" variant="primary" disabled={!summary.trim()||!observation.trim()} onClick={()=>save({
      summary:summary.trim(),observation:observation.trim(),incident,rounds:[]
    })}>加入现场队列</Button>
  </Modal>;
}

function Comparison({item,field}:{item:WorkItem;field:boolean}) {
  const test=replayCases[item.incident]!;
  const before=replay(item.incident,"v1");
  const after=replay(item.incident,"v2");
  const show=field ? !!item.runningVersion : true;
  return <section className="space-y-3" data-testid="desk-compare">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h3 className="font-semibold">预期{test.expected}</h3>
      <span className="text-13 text-muted-foreground">{test.why}</span>
    </div>
    <div className="overflow-hidden rounded-card border border-border">
      <div className="grid grid-cols-3 bg-panel px-3 py-2.5 text-13 font-medium">
        <span>执行步骤</span><span>v1 · 基线</span><span>v2 · 先查冲突</span>
      </div>
      {before.trace.slice(1).map(([key,value],n)=>{
        const updated=after.trace[n+1]![1];
        return <div key={key} className="grid grid-cols-3 gap-1 border-t border-border-subtle px-3 py-2.5 text-13">
          <span className="text-muted-foreground">{key}</span><span>{value}</span>
          <span className={cn(show && updated!==value && "font-medium text-brand-ink")}>{show?updated:"—"}</span>
        </div>;
      })}
      <div className="grid grid-cols-3 gap-1 border-t border-border bg-panel px-3 py-3 font-semibold">
        <span>复演结果</span>
        {[before,after].map((r,i)=><span key={i} data-testid={"version-result-"+i} className={i===1&&!show?"text-muted-foreground":r.status==="符合预期"?"text-success":"text-warning-tint-foreground"}>
          {i===1&&!show?"待复测":r.status}</span>)}
      </div>
    </div>
    {show && <p data-testid="run-next" className="text-13 leading-6">{after.next}</p>}
  </section>;
}

function ReviewStep({item,role,act,slot}:{slot:number;item:WorkItem;role:Role;act:(action:DeskAction)=>void}) {
  const [message,edit]=useState("");
  const [send,setSend]=useState(false);
  const current=item.rounds.at(-1);
  const field=role==="fde";
  const test=replayCases[item.incident]!;
  const canReply=!!current && current.phase===role && (role==="ops"||role==="it");
  const open=field && (!current || current.phase==="returned");
  const recorded=current?.phase==="recorded";
  return <section data-testid="desk-actions" className="space-y-3">
    {open && !item.runningVersion && <Button data-testid="desk-run" variant="primary" onClick={()=>act({kind:"run"})}>
      <Play className="size-4"/>运行 v2 复测</Button>}
    {open && canSend(item) && <Button data-testid="desk-invite" variant="primary" onClick={()=>setSend(true)}>
      请客户独立复验<ArrowRight className="size-4"/></Button>}
    {send && open && <Modal title={"准备复验单 · " + test.ticket} close={()=>setSend(false)}
      description="仅在本页模拟共享。项目参与人将看到合成输入、两版结果和下方说明，不含私人观察或其他画布。">
      <p>{test.label} · {test.why}</p>
      <label className="block space-y-2">请客户验证的动作与预期
        <Textarea data-testid="desk-request" value={message} maxLength={800} placeholder="例如：独立复测冲突单，确认无草稿，再请值班主管接手。" onChange={e=>edit(e.target.value)}/></label>
      <Button data-testid="desk-confirm" variant="primary" disabled={!message.trim()} onClick={()=>{act({kind:"send",message});setSend(false);}}>确认交给客户 IT</Button>
    </Modal>}
    {current && <div className="space-y-2 rounded-card bg-panel p-4 text-13 leading-6">
      <p className="font-semibold">客户复验单 R{current.revision}　·　{test.ticket} / v2</p>
      <p className="break-words">{current.request}</p>
      {current.it && <p className="break-words">IT　{current.it}</p>}
      {current.ops && <p className="break-words">运营　{current.ops}</p>}
      {current.correction && <p className="break-words text-warning-tint-foreground">退回意见　{current.correction}</p>}
      {current.phase==="it" && <p>下一步由客户 IT 独立复跑。可切换上方演示身份。</p>}
      {current.phase==="ops" && <p>下一步由客户运营演示本岗位如何接手。</p>}
      {recorded && <p data-testid="receipt-done" className="font-semibold text-success">已取得两项模拟回执。仍需业务验证及独立放行评审。</p>}
    </div>}
    {canReply && <div className="space-y-3">
      {role==="it" && !current.it && <Button data-testid="desk-retest" variant="primary" onClick={()=>act({kind:"retest"})}><Play className="size-4" />独立复跑 v2</Button>}
      <label className="block space-y-2 font-medium">{role==="it"?"记录核对结果、证据缺口或退回原因":"无提示演练后记录接手动作、替补或退回原因"}
        <Textarea data-testid="desk-feedback" value={message} maxLength={800} onChange={e=>edit(e.target.value)}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button data-testid="desk-record" variant="primary" disabled={!message.trim() || (role==="it"&&!current.it)}
          onClick={()=>act({kind:"record",message})}>{role==="it"?"记录结果，交运营演练":"记录岗位演练"}</Button>
        <Button data-testid="desk-return" variant="outline" disabled={!message.trim()} onClick={()=>act({kind:"return",message})}>退回 FDE</Button>
      </div>
    </div>}
    {field && (item.runningVersion || current) && <Button data-testid="desk-export" variant="outline" onClick={()=>downloadReceipt(item,slot)}>
      <ArrowDownToLine className="size-4"/>导出复验记录</Button>}
  </section>;
}
export function FieldDesk({role,items,update,index,pick,openBoard,openMethod}:{
  role:Role;items:WorkItem[];update:(items:WorkItem[])=>void;
  index:number;pick:(i:number)=>void;openBoard:(board:number,slot:number)=>void;openMethod:(i:number)=>void;
}) {
  const [capturing,capture]=useState(false);
  const field=role==="fde";
  const visible=items.map((item,i)=>({item,i})).filter(({item})=>field || item.rounds.length);
  const active=visible.find(x=>x.i===index) ?? visible[0];
  const item=active?.item;
  const i=active?.i ?? 0;
  const current=item?.rounds.at(-1);
  const paths:[number,string][] = [[0,"原因还不清楚"],[3,"谁来接手有争议"],[4,"接口与范围待核对"],[5,"担心一线误用"],[6,"客户准备接管"]];
  function act(action:DeskAction) {
    update(items.map((w,n)=>n===i ? applyDesk(w,role,action):w));
  }
  return <div className="space-y-6" data-testid="field-desk">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="mb-2 flex items-center gap-2 text-12 text-muted-foreground">海岚精工<ChevronRight className="size-3"/>售后服务 AI 转型<ChevronRight className="size-3"/>隔离演练</p>
        <h1 className="text-24 font-semibold tracking-tight sm:text-30">{field?"今日驻场":"客户复验"}</h1>
        <p className="mt-1.5 text-13 leading-6 text-muted-foreground">{field?"本周目标 · 普通工单处理中位时长从 12 降至 9 分钟以内，复开率不升。":"仅展示已提交的复验单。工程复验、岗位演练和正式放行分别记录。"}</p>
      </div>
      {field && <Button data-testid="desk-capture" variant="primary" onClick={()=>capture(true)}><Plus className="size-4"/>记录现场问题</Button>}
    </div>
    {item?<div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-5">
        <article className="min-w-0 space-y-4 rounded-container border border-border p-4 sm:p-6" data-testid="desk-item">
          <div className="flex flex-wrap items-center justify-between gap-2 text-13">
            <span className="flex items-center gap-2 font-semibold text-brand-ink"><Wrench className="size-4"/> {workCode(i)}　/　{replayCases[item.incident]!.ticket}　·　合成工单</span>
            <span data-testid="desk-stage" aria-live="polite" className="rounded-control bg-accent px-2 py-1 font-medium text-accent-foreground">
              {stage(field?item:{...item,runningVersion:undefined})}</span>
          </div>
          <div className="space-y-2">
            <h2 className="break-words text-20 font-semibold">{field?item.summary:replayCases[item.incident]!.label}</h2>
            {field && <p data-testid="desk-observation" className="break-words text-13 leading-6 text-muted-foreground">仅自己可见　{item.observation}</p>}
          </div>
          <Comparison item={item} field={field}/>
          <ReviewStep key={role+"-"+i+"-"+item.rounds.length+"-"+current?.phase} item={item} role={role} act={act} slot={i}/>
          <p className="text-12 leading-5 text-muted-foreground">本地模拟 · 无模型调用、系统写回或外发。复验记录不改变项目放行状态。刷新会清空。</p>
        </article>
        <div className="flex flex-wrap items-center justify-between gap-2 text-13">
          <span className="flex items-center gap-2"><ClipboardCheck className="size-4 text-brand-ink"/>工程复验之外，还要确认经营效果。</span>
          <Button data-testid="desk-validation" variant="outline" onClick={()=>openMethod(6)}>查看试点验证<ArrowRight className="size-4"/></Button>
        </div>
      </div>
      <div className="min-w-0 space-y-6">
        <Block title={field?"现场队列":"已共享的复验单"} testId="desk-queue" aside={<span className="text-13 text-muted-foreground">{visible.length} 件</span>}>
          <div className="space-y-1">{visible.map(({item:other,i:n})=>
            <Button key={n} data-testid={"desk-item-"+n} aria-pressed={n===i} variant="ghost"
              className={cn("h-auto w-full justify-between gap-2 whitespace-normal px-3 py-3 text-left",n===i && "bg-accent text-accent-foreground hover:bg-accent")}
              onClick={()=>pick(n)}>
              <span className="min-w-0 break-words"><span className="block text-12 font-normal text-muted-foreground">
                {workCode(n)}　·　{stage(field?other:{...other,runningVersion:undefined})}</span>
                <span className="mt-1 block">{field?other.summary:replayCases[other.incident]!.label+" · R"+other.rounds.length}</span></span>
              <ChevronRight className="size-4 shrink-0"/></Button>
          )}</div>
        </Block>
        <Block title="按需要选工具" testId="desk-methods">
          <div className="divide-y divide-border-subtle">{paths.map(([n,hint])=>
            <Button variant="ghost" className="flex h-auto w-full flex-wrap justify-between gap-2 whitespace-normal px-1 py-3 text-13"
              data-testid={"desk-board-"+n} key={n} onClick={()=>openBoard(n,i)}>
              <span className="text-muted-foreground">{hint}</span>
              <span className="flex items-center gap-1">{boards[n]!.name}<ArrowRight className="size-3.5"/></span>
            </Button>)}</div>
        </Block>
        <p className="text-13 leading-6 text-muted-foreground">技术搭档　陈越 · 客户 IT<br/>接管负责人　方晴 · 运营<br/>业务责任人　林夏 · 售后</p>
      </div>
    </div>:<p data-testid="desk-empty" className="rounded-card bg-panel p-5">暂无复验单。FDE 确认共享后，客户技术搭档可在这里独立复验。</p>}
    {capturing && field && <Capture close={()=>capture(false)} save={next=>{update([...items,next]);pick(items.length);capture(false);}}/>}
  </div>;
}
