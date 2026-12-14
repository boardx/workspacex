import { deliverables } from "./industry-catalog";
import { useState } from "react";
import { ArrowDownToLine, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronRight, CircleDot, ClipboardList, Clock3, FileCheck2, History as HistoryIcon, ListChecks, Pause, PencilRuler, Play, Plus, SearchCheck, ChevronDown, UserRound, UsersRound, Waypoints } from "lucide-react";
import { people, type Role } from "./model";
import { Face, AgentMark } from "./pair-graph";
import { Button } from "@/components/ui/button";
import { Modal } from "./parts";
import { code,spec } from "./sop-catalog";
import { advance,canEdit,current,hours,inputsFor,list,pilotCase,startingCases,type Case,type Task,type Plan } from "./sop-model";
import { Confirm,Editor,History,NewExercise,Participation,Questions,downloadSop,verbs,type EventKind } from "./sop-dialogs";
import "./sop.css";

export const shelf=()=>({projects:startingCases(),index:0});
type Shelf=ReturnType<typeof shelf> & {focus?:string};
type Props={role:Role;store:Shelf;write:(state:Shelf)=>void;asRole:(role:Role)=>void;
  method:(index:number)=>void;board:(index:number)=>void;graph:()=>void};
type Popup="participate"|"new"|"editor"|"history"|"questions"|"export"|EventKind;
const includesRole=(t:Task,r:Role)=>t.owner===r||t.reviewer===r;
function Responsibility({who,me,title}:{who:Role;me:Role;title:string}){
  return <div className="so-person"><Face role={who}/><div><small>{title}</small>
    <strong>{people[who].name}{who===me?" · 我":""}</strong><small>{people[who].title}</small></div></div>;
}
function labelFor(c:Case,t:Task){
  if(c.accepted.some(s=>s.task.id===t.id))return "已接收";
  if(c.stopped)return "已终止";
  if(current(c)?.id!==t.id)return "待前序";
  return c.hold?"已暂停":c.draft?"待确认版本":c.returned?"退回补充":c.handoff?"待接收":"进行中";
}
export function SopRoom({role,store,write,asRole,board,method,graph}:Props) {
  const p=store.projects[store.index]!;
  const tasks=list(p.plan);
  const live=current(p);
  const last=p.stopped?p.accepted.at(-1)!.task:tasks.at(-1)!;
  const [chosen,pick]=useState(store.focus??live?.id??last.id);
  const [mine,filter]=useState(false);
  const [popup,open]=useState<Popup|null>(null);
  const [proposal,propose]=useState<{plan:Plan;reason:string}>();
  const [tip,showTip]=useState(false);
  const task=tasks.find(t=>t.id===chosen)??live??tasks[0]!;
  const mod=spec(task.mod);
  const owns=task.owner===role;
  const receives=task.reviewer===role;
  const active=task.id===live?.id;
  const record=p.accepted.find(s=>s.task.id===task.id);
  const due=p.hold||p.draft?"business":p.handoff?live?.reviewer:live?.owner;
  const myTasks=tasks.filter(t=>includesRole(t,role));
  const inputs=inputsFor(p,task);
  const waiting=p.stopped?[]:myTasks.filter(t=>!p.accepted.some(s=>s.task.id===t.id));
  const visible=mine?myTasks:tasks.filter(t=>t.mod===task.mod);
  const firstOpen=waiting[0]??myTasks[0];
  function choose(id:string){pick(id);showTip(false);}
  function selectModule(id:number){
    filter(false);
    choose((live?.mod===id?live:tasks.find(t=>t.mod===id))!.id);
  }
  function close(){open(null);propose(undefined);}
  function save(next:Case){
    if(next===p)return;
    write({index:store.index,projects:store.projects.map((c,i)=>store.index===i?next:c)});
    close();filter(false);choose(current(next)?.id??next.accepted.at(-1)!.task.id);
  }
  const button=(kind:EventKind,primary=false)=><Button data-testid={"sop-"+kind} variant={primary?"primary":"outline"}
    onClick={()=>open(kind)}>{kind==="receive"&&task.id==="07.3"?"确认继续":verbs[kind]}{primary&&<ArrowRight size={15}/>}</Button>;
  return <div className="so-room" data-testid="sop-room">
    <div className="so-heading">
      <div>
        <div className="so-eyebrow">项目流程 <ChevronRight/> SOP v{p.version}<span>全员可见 · 模拟</span></div>
        <div className="so-name-line"><div className="so-project">
          <h1>{p.name}</h1>
          <select aria-label="切换演示项目" data-testid="sop-project" value={store.index} onChange={e=>write({projects:store.projects,index:+e.target.value})}>
            {store.projects.map((c,i)=><option value={i} key={i}>{c.name}</option>)}
          </select>
          <ChevronDown/>
        </div>
        {canEdit(role)&&<button className="so-new" data-testid="new-exercise" onClick={()=>open("new")}><Plus size={14}/>新建演练</button>}</div>
      </div>
      <div className="so-controls">
        <Button data-testid="open-mandates" variant="ghost" onClick={()=>open("participate")}><UsersRound size={16}/>参与指南</Button>
        <Button data-testid="open-questions" variant="ghost" onClick={()=>open("questions")}><SearchCheck size={16}/>十轮复盘</Button>
        <Button data-testid="open-history" variant="outline" onClick={()=>open("history")}><HistoryIcon size={16}/>记录</Button>
        <Button data-testid="export-sop" variant="outline" onClick={()=>open("export")}><ArrowDownToLine size={16}/>导出</Button>
        {canEdit(role)&&<Button className="so-primary" data-testid="edit-sop" variant="primary" disabled={!!p.handoff||!!p.draft||!!p.hold||!!p.stopped}
          onClick={()=>open("editor")}><PencilRuler size={16}/>组合 SOP</Button>}
      </div>
    </div>
    <section className="so-map" data-testid="sop-map" aria-label="全员项目流程">
      <div className="so-map-top">
        <b><Waypoints/>协作路线</b><span>{p.plan.ids.length} 个 SOP　·　{tasks.length} 步　·　预计 {hours(p.plan)} 人时</span>
        <div><span>{p.accepted.length} / {tasks.length} 已接收</span>
          <button data-testid="to-current" onClick={()=>{filter(false);choose(live?.id??last.id);}}><CircleDot/>{live?"定位当前":"查看结案"}</button>
        </div>
      </div>
      <nav className="so-track" aria-label="选择一个 SOP">
        {p.plan.ids.map(id=>{
          const count=p.accepted.filter(s=>s.task.mod===id).length;
          return <button key={id} className={count===3?"passed":live?.mod===id?"active":""} data-testid={"sop-mod-"+id}
            aria-pressed={task.mod===id} onClick={()=>selectModule(id)}>
            <span>{count===3?<Check/>:code(id)}</span><strong>{spec(id).name}</strong>
            <small>{count===3?"已接收":p.stopped?"已终止":live?.mod===id?labelFor(p,live):"待前序"}</small>
          </button>;
        })}
      </nav>
    </section>
    {p.stopped&&<div className="so-notice" data-testid="sop-stopped"><b>已停止试点，后续流程不再启动</b><p>{p.stopped}</p></div>}
    {(p.draft||p.hold||p.prior)&&<section className="so-notice" data-testid="sop-condition">
      <div>{p.hold?<><b>已暂停 · 等客户业务核实恢复依据</b><p>{p.hold}</p></>:p.draft?<><b>v{p.version+1} 等客户业务确认 · 当前流程暂缓交接</b><p>{people[p.draft.by].name} 提议　{p.draft.reason}</p>
        <p>{p.draft.plan.ids.map(n=>spec(n).name).join(" → ")}</p></>:<p>前置材料　{p.prior}</p>}</div>
      {!p.hold&&p.draft&&role==="business"&&<div className="so-controls">{button("reject")}{button("adopt",true)}</div>}
      {p.hold&&role==="business"&&button("resume",true)}
    </section>}
    <div className="so-grid">
      <aside className="so-menu">
        <div className="so-tabs">
          <button data-testid="all-tasks" aria-pressed={!mine} onClick={()=>filter(false)}><ListChecks/>本阶段</button>
          <button data-testid="mine-tasks" aria-pressed={mine} onClick={()=>{filter(true);if(firstOpen)choose(firstOpen.id);}}><UserRound/>我参与的</button>
        </div>
        <div className="so-group-head"><strong>{mine?people[role].name+" · "+people[role].title:code(mod.id)+"　"+mod.name}</strong>
          <p>{mine?"未结束 "+waiting.length+" 步，包含主责与接收。":mod.trigger}</p></div>
        <div className="so-task-list" data-testid="task-list">
          {visible.map(t=><button key={t.id} data-testid={"sop-step-"+t.id} aria-pressed={task.id===t.id} onClick={()=>choose(t.id)}>
            <span><b>{t.id}</b><small>{labelFor(p,t)}</small></span><strong>{t.title}</strong>
            <small>{mine?(t.owner===role?"我主责":"我接收")+" · "+spec(t.mod).name:people[t.owner].name+" → "+people[t.reviewer].name}</small>
          </button>)}
          {!visible.length&&<p>本项目暂无你的主责或接收任务。仍可查看所有阶段。</p>}
        </div>
        <button className="so-workshop" data-testid="sop-method" onClick={()=>method(mod.id-1)}><BookOpen/>主持脚本与样例<ArrowUpRight/></button>
      </aside>
      <section className="so-detail" data-testid="step-detail">
        <div className="so-info"><b>{task.id}</b><span>{labelFor(p,task)}</span><small><Clock3/>{task.hours} 人时</small></div>
        <h2>{task.title}</h2><p>{task.method}</p>
        {p.plan.industry&&<p data-testid="sector-delivery" className="so-fixed">本阶段交付　{deliverables[p.plan.industry-1]![task.mod-1]}</p>}
        {task.note&&<p className="so-fixed">现场补充　{task.note}</p>}
        <div className="so-io">
          <div data-testid="step-input">
            <h3><ClipboardList/>开始前需要</h3><p>{task.input}</p>
            {inputs.map((ref,i)=><small key={i}>{ref}</small>)}
          </div>
          <ArrowRight className="so-turn"/>
          <div data-testid="step-output">
            <h3><FileCheck2/>{task.output}</h3><p>{task.fields}</p><small>归入《{mod.activity.output}》</small>
          </div>
        </div>
        <div className="so-ai" data-testid="step-ai">
          <AgentMark/><div><h3>{task.manual?"此步由人独立完成":"AI 可协助"}</h3>
          {!task.manual&&<p>{task.ai}</p>}<p className="so-muted">边界　{task.limit}</p>
          {!task.manual&&<button className="so-link" aria-expanded={tip} data-testid="ask-challenge" onClick={()=>showTip(!tip)}>
            {tip?"收起追问":"看看 AI 会追问什么"}<ChevronRight/></button>}
          {tip&&!task.manual&&<div className="so-tip" data-testid="sop-prompt">{mod.activity.ask}<small>模拟提示 · 来自活动 {code(mod.id)}，只作讨论，不改交付物。</small></div>}</div>
        </div>
        <div className="so-controls">
          <Button data-testid="sop-board" variant="outline" onClick={()=>board(mod.boardIndex)}>{mod.board.code}　{mod.board.name}<ArrowUpRight size={15}/></Button>
          {store.index===0&&<Button data-testid="sop-graph" variant="outline" onClick={graph}><Waypoints size={15}/>{role==="fde"?"现场协作图":"客户复验"}</Button>}
        </div>
      </section>
      <aside className="so-receive" data-testid="handoff-card">
        <h3><UsersRound/>本步由谁接手</h3>
        <div className="so-people">
          <Responsibility who={task.owner} me={role} title="主责"/><ArrowRight/>
          <Responsibility who={task.reviewer} me={role} title="独立接收"/>
        </div>
        <p className="so-muted">先征询　{task.consult}</p>
        <div className="so-line">
          <h4>接收条件</h4><p>{task.gate}</p>
          <h4>如果未通过</h4><p>{task.rework}</p>
        </div>
        {record?<p className="so-fixed">已接收 · v{record.version}<br/>{record.receipt}</p>:active?<div className="so-next">
          {p.returned&&<p className="so-warning">退回原因　{p.returned}</p>}
          {p.handoff&&<p className="so-fixed">待接收　{p.handoff}</p>}
          {due&&<p><b>{due===role?"轮到你了":"下一步 · "+people[due].name}</b>　{p.hold?"核实暂停原因":p.draft?"核对流程变更":p.handoff?"独立核验并接收":"交付"+task.output}</p>}
          {!p.draft&&!p.hold&&receives&&p.handoff&&task.id==="07.3"&&button("stop")}
          {!p.draft&&!p.hold&&(owns&&!p.handoff?button("offer",true):receives&&p.handoff?<div className="so-controls">{button("receive",true)}{button("return")}</div>:null)}
          {due&&due!==role&&<Button data-testid="switch-next" variant="outline" onClick={()=>asRole(due)}>模拟切换至{people[due].title}<ArrowRight size={14}/></Button>}
        </div>:p.stopped?<p className="so-fixed">本次决定已停止，无需再执行。</p>:<p className="so-fixed">等待前序接收。{owns?"你将负责这一步。":receives?"届时由你独立核验。":"可以提前准备征询意见。"}</p>}
        {live&&!p.hold&&<button data-testid="pause-sop" className="so-link so-pause" onClick={()=>open("pause")}><Pause/>暂停当前流程</button>}
        {p.hold&&<p className="so-link"><Play/>客户业务确认后恢复</p>}
      </aside>
    </div>
    <p className="so-caption">本地流程演练 · 切换上方头像查看各自职责。仅存本页，刷新前导出。接收步骤不会自动放行或访问客户系统。</p>
    {popup==="participate"?<Participation project={p} role={role} close={close} go={id=>{close();filter(false);choose(id);}}/>:
      popup==="new"?<NewExercise names={store.projects.map(c=>c.name)} close={close} create={(name,n)=>write({projects:[...store.projects,pilotCase(name,n)],index:store.projects.length})}/>:
      popup==="editor"?<Editor project={p} close={close} seed={proposal} preview={v=>{propose(v);open("propose");}}/>:
      popup==="questions"?<Questions mod={task.mod} close={close}/>:popup==="history"?<History project={p} close={close}/>:
      popup==="export"?<Modal title="导出项目 SOP" description="仅含当前生效的流程、责任、项目补充和接收状态。请确认补充内容适合接收者。文件不含历史讨论或交付原件。" close={close}>
        <Button data-testid="download-sop" variant="primary" onClick={()=>{downloadSop(p);close();}}>下载 v{p.version} · Markdown</Button>
      </Modal>:popup&&<Confirm project={p} kind={popup} close={close} proposal={proposal} back={()=>open("editor")}
        apply={a=>save(advance(p,role,a,p.version,live?.id))}/>}
  </div>;
}
