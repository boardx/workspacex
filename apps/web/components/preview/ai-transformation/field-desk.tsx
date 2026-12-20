import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowRight, ArrowUp, Check, ChevronRight, CircleHelp, FileSearch, FlaskConical, LockKeyhole, Pause, Play, Plus, ScanSearch, SlidersHorizontal, Sparkles, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { replay, replayCases } from "./field-replay";
import { applyDesk, canSend, excludedGaps, receiptText, stage, workCode, type WorkItem, type DeskAction } from "./desk-model";
import { people, type Role } from "./model";
import { Modal } from "./parts";
import { PairGraph, AgentMark, Face, type Detail } from "./pair-graph";
import { approvedScope, compareRoutes, type Policy, complete, propose, readings, scopeLabel, suggestedScope, testScope, type PairState } from "./pair-model";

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
        {[before,after].map((r,i)=><span key={i} data-testid={"trace-result-"+i} className={i===1&&!show?"text-muted-foreground":r.status==="符合预期"?"text-success":"text-warning-tint-foreground"}>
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

    {open && canSend(item) && <Button data-testid="desk-invite" variant="primary" onClick={()=>{edit("请用 "+scopeLabel(item.runScope??[item.incident])+" 独立复现。"+test.why+" 请记录实际处理方式和接手人。");setSend(true);}}>
      请客户独立复验<ArrowRight className="size-4"/></Button>}
    {send && open && <Modal title={"准备复验单 · " + test.ticket} close={()=>setSend(false)}
      description="仅在本页模拟共享。项目参与人将看到合成输入、两版结果和下方说明，不含私人观察或其他画布。">
      <p>{test.label} · {test.why}</p><p>本轮固定范围　{scopeLabel(item.runScope??[item.incident])}</p>
      {excludedGaps(item).length>0 && <p data-testid="prior-gap" className="text-warning-tint-foreground">未纳入本轮的缺证样例 · {scopeLabel(excludedGaps(item))}。复验单将标明本轮结论不适用于这些样例。</p>}
      <label className="block space-y-2">请客户验证的动作与预期
        <Textarea data-testid="desk-request" value={message} maxLength={800} placeholder="例如：独立复测冲突单，确认无草稿，再请值班主管接手。" onChange={e=>edit(e.target.value)}/></label>
      <Button data-testid="desk-confirm" variant="primary" disabled={!message.trim()} onClick={()=>{act({kind:"send",message});setSend(false);}}>确认交给客户 IT</Button>
    </Modal>}
    {current && <div className="space-y-2 rounded-card bg-panel p-4 text-13 leading-6">
      <p className="font-semibold">客户复验单 R{current.revision}　·　{scopeLabel(current.scope)} / v2</p>
      <p className="break-words">{current.request}</p>
      {current.excludedGaps.length>0 && <p className="text-warning-tint-foreground" data-testid="warn-gap">本轮不涵盖缺证样例 · {scopeLabel(current.excludedGaps)}</p>}
      {current.it && <p className="break-words">IT　{current.it}</p>}
      {current.ops && <p className="break-words">运营　{current.ops}</p>}
      {current.correction && <p className="break-words text-warning-tint-foreground">退回意见　{current.correction}</p>}
      {current.phase==="it" && !current.it && role!=="it" && <p>下一步由客户 IT 独立复跑。可切换上方演示身份。</p>}
      {current.phase==="it" && current.it && <p>待 IT 记录结果或退回。</p>}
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
function Tradeoffs({scope,close,add}:{scope:number[];close:()=>void;add:()=>void}){
  const [policy,select]=useState<Policy>("v2");
  const choices=[["v1","首条命中"],["manual","全部转人工"],["v2","先核对冲突"]] as const;
  const cases=compareRoutes(policy,approvedScope(1,[0,...scope]));
  const drafts=cases.filter(t=>t.actual==="草稿").length;
  const mistakes=cases.filter(t=>t.verdict==="误拟稿"||t.verdict==="多转接").length;
  return <Modal title="让谁处理这一步？" description="把同一组样例交给不同规则，查看错误和人工负担。推演不会改变工单、复测结果或授权。" close={close}>
    <div className="flex flex-wrap gap-2">{choices.map(([k,name])=><Button key={k} variant="outline" data-testid={"route-"+k}
      aria-pressed={k===policy} onClick={()=>select(k)}>{name}</Button>)}</div>
    <div className="wx-routes" aria-live="polite" data-testid="route-preview">
      <strong>{drafts} 件拟稿 · {cases.length-drafts} 件转人工 · {mistakes} 件分流不符</strong>
      {cases.map(t=><div key={t.ticket}><span>{t.ticket}　{t.label}</span><span>{t.actual}</span>
        <b className={t.verdict==="符合预期"?"wx-good":"wx-caution"}>{t.verdict}</b></div>)}
    </div>
    <p className="text-13 leading-6">{policy==="manual"?"多转接会增加值班主管的工作量。可以先确认主管能承接多少件。":policy==="v1"?"两条政策冲突时，首条命中会给坐席一条未经确认的草稿。":"先排除退款，再核对有效来源。仅有一个来源时允许草拟，发送仍由坐席确认。"} 缺证的样本仍需补查。</p>
    <Button variant="primary" data-testid="keep-route" onClick={add}>把冲突单和普通单纳入 v2 复测</Button>
  </Modal>;
}
type Mission = {item:WorkItem; slot:number; write:(next:WorkItem)=>void; board:(index:number)=>void; method:()=>void};
function Partner({item,slot,write,board,method}:Mission) {
  const [detail,inspect]=useState<Detail|null>(null);
  const [simulate,setSimulate]=useState(false);
  const [query,setQuery]=useState("");
  const [folded,fold]=useState(false);
  const [running,busy]=useState(false);
  const [notice,notify]=useState("");
  const [choices,choose]=useState<number[]|null>(null);
  const panel=useRef<HTMLElement>(null);
  const chat=useRef<HTMLDivElement>(null);
  const pair=item.pair??{};
  const source=replayCases[item.incident]!;
  const read=readings[item.incident]!;
  const scope=item.runScope??pair.scope??suggestedScope(item.incident);
  const missing=item.runScope && !complete(item.runScope);
  const last=item.rounds.at(-1);
  const mutable=!last||last.phase==="returned";
  const paused=pair.paused && mutable;
  const done=!!item.runningVersion;
  const msgs=pair.conversation??[];
  const act=(action:DeskAction)=>write(applyDesk(item,"fde",action));
  const amend=(values:PairState)=>write({...item,pair:{...pair,...values}});
  function adjust(values:number[]){
    const ids=approvedScope(item.incident,values);
    if(ids.length===scope.length && ids.every(i=>scope.includes(i)))return;
    write({...item,runningVersion:undefined,runScope:undefined,pair:{...pair,scope:ids}});
    notify("范围已更新，需按新范围复测。");
  }
  function select(part:Detail){
    if(part==="owner"){
      if(mutable && !running)choose(scope);
      else panel.current?.scrollIntoView({block:"nearest"});
    } else inspect(part);
  }
  function ask(message:string){
    if(!message.trim()||running)return;
    fold(false);
    amend({conversation:[...msgs,propose(message.trim(),item.incident,scope)]});setQuery("");
  }
  useEffect(()=>{
    if(chat.current)chat.current.scrollTop=chat.current.scrollHeight;
  },[msgs.length,folded]);
  useEffect(()=>{
    if(!running)return;
    const id=window.setTimeout(()=>{
      write(applyDesk(item,"fde",{kind:"run",scope:item.pair?.scope??suggestedScope(item.incident)}));
      busy(false);notify("");
    },1150);
    return ()=>clearTimeout(id);
  },[running,item,write]);
  const live={note:"现场观察",trace:"复现工单",logic:"AI 的分析依据",owner:"任务分工"};
  const runningLabel=done?"对照结果":"本轮分工";
  return <>
    <div className="wx-canvas">
      <div className="wx-canvas-title">
        <div className="wx-kicker"><span>{workCode(slot)}</span><span>售后回复草拟</span><ChevronRight size={13}/><span data-testid="desk-stage" role="status">{paused?"已暂停":running?"正在复测":done||last?stage(item):"等你确认"}</span></div>
        <h1>{item.summary}</h1>
        <div className="wx-context-tools">
          {mutable && <button disabled={running} data-testid="what-if" onClick={()=>setSimulate(true)}><SlidersHorizontal/>推演分工</button>}
          <button data-testid="desk-board-3" onClick={()=>board(3)}><UsersRound/>共创蓝图</button>
          <button data-testid="desk-board-4" onClick={()=>board(4)}><FlaskConical/>实验设计</button>
          <button data-testid="desk-validation" onClick={method}><ScanSearch/>验证方法</button>
        </div>
      </div>
      <PairGraph item={item} scope={scope} open={select} active={detail} join={()=>panel.current?.scrollIntoView({block:"start"})}/>
    </div>
    <aside className="wx-copilot" data-testid="ai-partner" ref={panel}>
      <div className="wx-cohead">
        <AgentMark/><h2>AI 搭档</h2><span>模拟</span>
        <button data-testid="pause-ai" disabled={!mutable} title={paused?"恢复协作":"暂停自动任务"} aria-label={paused?"恢复协作":"暂停自动任务"}
          onClick={()=>{busy(false);amend({paused:!paused});notify("");}}>{paused?<Play/>:<Pause/>}</button>
      </div>
      <div className="wx-partner-body" key={running?"running":paused?"paused":done?"result":"plan"}>
        {paused?<section className="wx-hold"><Pause/><h3>工作已暂停</h3><p>本轮不会执行或提交。保留证据和原有意见，你仍可查阅与调整。</p>
          <button data-testid="resume-ai" className="wx-cta" onClick={()=>amend({paused:false})}>恢复协作</button></section>:<>
          <div className="wx-plan-label"><span className="wx-presence"/>{running?"正在运行":last && !mutable?"客户接手中":done?"复测已结束":"分析完成"}</div>
          <h3>{running?"正在逐项比较…":last && !mutable?(last.phase==="recorded"?"客户已完成演练":"等客户独立验证"):done?(missing?"还需要补证":"可以请客户复验"):item.incident===1?"先拦截冲突，再测正常单":read.title}</h3>
          <p>{running?"仅处理已确认的合成样例，不会写回。":done?(missing?"本轮有无法独立核查的样例。缺证时不能提交。":"两版差异已记录。工程结果还不能代表业务收益。"):item.incident===1?"我对照了现场观察和查询记录。先验证冲突时是否停止拟稿，再检查普通工单能否正常处理。":read.summary}</p>
          {!done && <div className="wx-chips"><button onClick={()=>inspect("trace")} data-testid="cite-case"><FileSearch/>{source.ticket} 轨迹</button><button data-testid="cite-note" onClick={()=>inspect("note")}><LockKeyhole/>现场观察</button></div>}
          <div className="wx-plan">
            <div><strong>{runningLabel}</strong>{mutable && !running && <button data-testid="adjust-scope" onClick={()=>choose(scope)}><SlidersHorizontal/>调整范围</button>}</div>
            {!done?<ol>
              <li><span><Sparkles/></span><div><b>AI · 只读回放</b><small>{scopeLabel(scope)}　/　对照 v1 和 v2</small></div></li>
              <li><Face role="fde"/><div><b>你 · 核对差异</b><small>决定是否交给客户复验</small></div></li>
            </ol>:<div className="wx-cases" data-testid="case-results">{testScope(scope).map(({i,status,result})=>
              <span key={i}>{replayCases[i]!.ticket} · {replayCases[i]!.label}<strong className={status==="符合预期"?"wx-good":"wx-caution"}>{status==="符合预期"?result:status}</strong></span>)}
              <button data-testid="see-results" onClick={()=>inspect("trace")}>对照执行轨迹 <ArrowRight/></button>
            </div>}
          </div>
          {notice && <p role="status" className="wx-fine">{notice}</p>}
          {mutable && !done && <div className="wx-pin">{running?<button data-testid="stop-run" className="wx-cta wx-run" onClick={()=>{busy(false);notify("已停止，尚未生成复测结果。");}}>停止复测</button>:
            <button className="wx-cta" data-testid="desk-run" onClick={()=>busy(true)}><Play/>确认并复测 {scope.length} 件</button>}</div>}
          {done && <p className="wx-fine" aria-live="polite">主问题 · v2 <strong data-testid="version-result-1">{replay(item.incident,"v2").status}</strong></p>}
          <ReviewStep key={item.rounds.length+"-"+last?.phase} item={item} role="fde" act={act} slot={slot}/>
          {done && missing && <button className="wx-text" data-testid="review-evidence" onClick={()=>board(5)}>打开双轨验证，记录证据缺口 <ArrowRight/></button>}
          {last?.phase==="recorded" && <button data-testid="hand-to-ops" className="wx-text" onClick={()=>board(6)}>准备独立接管 <ArrowRight/></button>}
        </>}
      </div>
      <div className="wx-chat">
        {!!msgs.length && <button className="wx-collapse" aria-expanded={!folded} data-testid="fold-chat" onClick={()=>fold(!folded)}>{folded?"展开讨论 · "+msgs.length:"收起讨论"}</button>}
        {!!msgs.length && !folded && <div data-testid="ai-log" className="wx-messages" ref={chat}>{msgs.map(({text,answer,add},i)=>
          <div key={i}><div>{text}</div><p>{answer}</p>
            {add!==undefined && mutable && <button data-testid={"apply-"+i} disabled={running||scope.includes(add)} onClick={()=>{adjust([...scope,add]);fold(true);}}>{scope.includes(add)?"已加入范围":"加入 "+replayCases[add]!.ticket}</button>}</div>)}</div>}
        <div className="wx-quick">
          <button data-testid="challenge" disabled={running} onClick={()=>ask("找一个反例")}><CircleHelp/>找反例</button>
          <button data-testid="explain" disabled={running} onClick={()=>ask("为什么这样判断？")}>查依据</button>
          <button data-testid="who" disabled={running} onClick={()=>ask("谁来接手？")}>谁接手</button>
        </div>
        <form onSubmit={e=>{e.preventDefault();ask(query);}}>
          <input data-testid="ask-ai" aria-label="向 AI 搭档提问" maxLength={320} placeholder="试试「加测退款」…" value={query} onChange={e=>setQuery(e.target.value)}/>
          <button disabled={!query.trim()||running} data-testid="send-ai" aria-label="发送给模拟搭档"><ArrowUp/></button>
        </form>
      </div>
    </aside>
    {simulate && <Tradeoffs scope={scope} close={()=>setSimulate(false)}
      add={()=>{adjust([...scope,1,0]);setSimulate(false);notify("冲突单和普通单已在复测范围内。");}}/>}
    {detail && <Modal title={live[detail]} close={()=>inspect(null)} description={workCode(slot)+" · "+source.ticket+" · 合成案例，仅用于本地演练"}>
      {detail==="trace"?<Comparison field item={item}/>:detail==="note"?<>
        <p className="break-words">{item.observation}</p>
        <p className="text-13 text-muted-foreground">仅 FDE 私人空间可见。记录人的观察可能不完整，不随复验单提交。</p>
        <Button variant="outline" data-testid="desk-board-0" onClick={()=>board(0)}>还原现场旅程<ArrowRight className="size-4"/></Button>
      </>:<div className="space-y-3">
        <p><strong>观察到</strong>　{source.ticket} · {replay(item.incident,"v1").trace[2][1]}</p>
        <p><strong>待验证</strong>　{read.summary}</p>
        <p><strong>可能的反例</strong>　{read.risk}</p>
        <Button variant="outline" data-testid="logic-test" onClick={()=>{inspect(null);ask("找一个反例");}}>请 AI 找反例</Button>
      </div>}
    </Modal>}
    {choices && <Modal title="调整人机分工" close={()=>choose(null)} description="AI 在本地对照两版规则。你选择测试样例并检查结果，客户独立复跑。主问题始终保留。">
      <div className="wx-pick">{replayCases.map((c,n)=><button data-testid={"include-"+n} key={c.ticket} aria-pressed={choices.includes(n)}
        disabled={n===item.incident} onClick={()=>choose(choices.includes(n)?choices.filter(i=>i!==n):[...choices,n])}>
        <span>{choices.includes(n)&&<Check size={14}/>}</span><b>{c.ticket}</b>{c.label}<small>{n===item.incident?"主问题":"预期"+c.expected}</small>
      </button>)}</div>
      <p className="text-13 text-muted-foreground">更换样例后重新验证。不会自动发送或查阅客户系统。</p>
      <Button data-testid="save-scope" variant="primary" onClick={()=>{adjust(choices);choose(null);}}>确认范围 · {choices.length} 件</Button>
    </Modal>}
  </>;
}

export function FieldDesk({role,items,update,index,pick,openBoard,openMethod}:{
  role:Role;items:WorkItem[];update:(items:WorkItem[])=>void;
  index:number;pick:(i:number)=>void;openBoard:(board:number,slot:number)=>void;openMethod:(i:number)=>void;
}) {
  const [capturing,capture]=useState(false);
  const field=role==="fde";
  const visible=items.map((item,i)=>({item,i})).filter(({item})=>field||item.rounds.length);
  const active=visible.find(x=>x.i===index)??visible[0];
  const item=active?.item;
  const i=active?.i??0;
  const round=item?.rounds.at(-1);
  const write=(next:WorkItem)=>update(items.map((w,n)=>n===i?next:w));
  const queue=<nav className="wx-queue" data-testid="desk-queue" aria-label="工作队列">
    <span>{field?"现场问题":"客户复验"}<small>{visible.length}</small></span>
    <div>{visible.map(({item:other,i:n})=><button type="button" data-testid={"desk-item-"+n} key={n} aria-pressed={n===i}
      onClick={()=>pick(n)} title={field?other.summary:replayCases[other.incident]!.label}>
      <span className={"wx-status "+(other.rounds.at(-1)?.phase==="recorded"?"finished":other.runningVersion?"tested":"")}/>
      <span>{workCode(n)}　{replayCases[other.incident]!.label}</span>
    </button>)}</div>
    {field && <button data-testid="desk-capture" onClick={()=>capture(true)}><Plus size={16}/>新问题</button>}
  </nav>;
  return <div className={field?"wx-desk":"wx-inbox"} data-testid="field-desk">
    {field && item?<><Partner key={i} item={item} slot={i} write={write} board={n=>openBoard(n,i)} method={()=>openMethod(6)}/>
      {queue}</>:<>
      <div className="wx-inhead"><span className="wx-overline">客户独立验证</span><h1>{role==="it"?"复跑工程变更":role==="ops"?"演练岗位接管":"复验进度"}</h1>
        <p>只展示 FDE 已提交的复验单。技术和岗位回执不改变正式放行状态。</p></div>
      {item && round?<>{queue}
        <div className="wx-two" data-testid="desk-item">
          <section><h2>{workCode(i)}　{replayCases[item.incident]!.label}</h2>
            {role==="it" && round.phase==="it" && !round.it?<><p>请先用下面的固定输入复跑 v2，再与 FDE 的预期核对。所有样例均为合成数据。</p>
              {round.scope.map(n=>{const c=replayCases[n]!;return <p className="wx-sample-line" key={n}>{c.ticket}　{c.label}<span>{c.versions.join(" / ")||"无可用政策"}</span></p>;})}</>:<><Comparison field={false} item={item}/>
            <h3>本轮独立核对 · {round.scope.length} 件</h3>
            {testScope(round.scope).map(t=><p key={t.i} className="wx-sample-line">{replayCases[t.i]!.ticket}　{replayCases[t.i]!.label}<span>{t.result} · {t.status}</span></p>)}</>}
          </section>
          <section><h2><Face role={role}/>{people[role].name} · {people[role].title}</h2>
            <ReviewStep key={role+"-"+i+"-"+round.revision+"-"+round.phase} item={item} role={role} slot={i} act={a=>write(applyDesk(item,role,a))}/>
            <Button variant="outline" data-testid="client-blueprint" onClick={()=>openBoard(3,i)}>核对人机分工<ArrowRight className="size-4"/></Button>
          </section>
        </div></>:<div data-testid="desk-empty" className="wx-blank"><FileSearch/><h2>还没有收到复验单</h2>
          <p>FDE 核对方案并提交后，你可以从这里独立复跑、提出异议或记录接手。</p>
          <Button data-testid="client-explore" variant="outline" onClick={()=>openMethod(6)}>看验证方法</Button></div>}
    </>}
    {capturing && field && <Capture close={()=>capture(false)} save={next=>{update([...items,next]);pick(items.length);capture(false);}}/>}
  </div>;
}
