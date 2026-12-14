"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Building2, Check, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDot, ClipboardList,
  Download, FileCheck2, History, LayoutGrid, LockKeyhole, Plus, Route, SlidersHorizontal, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";
import { Modal } from "./parts";
import { previewState, type PreviewState } from "./model";
import { code, spec } from "./sop-catalog";
import { SectorStudio } from "./sector-studio";
import { fileFor, sectorTitle } from "./sector-catalog";
import { dossiers } from "./sector-material";
import { briefFor, defaultBrief, phaseOutput, roster, route, titleFor, weeks, type Member } from "./delivery-pack";
import { after, change, demo, exportLog, mine, nextStep, outside, progress, serial, solo, start, type Command, type Delivery } from "./delivery-model";
import { ActionBox, CardLabel, download, HistoryList, Portrait, Scene, Subject, type Focus } from "./delivery-work";
import { Library } from "./delivery-library";
import "./room.css";
import "./delivery.css";

const pages=[
  ["live","交接现场",LayoutGrid],["map","全程分工",Route],["mine","我的工作",ClipboardList],
  ["ledger","交付簿",FileCheck2],["library","SOP 库",BookOpen],["cases","行业库",Building2],
] as const;
type Page=typeof pages[number][0];
type Overlay="actors"|"projects"|"modes";
const fixtures=[
  [0,"建项后的第一步"],[12,"权益冲突工作坊"],[19,"试点证据核验"],[22,"双人放行复核"],[25,"顾问离场盲演"],[30,"接管后完整复盘"]
] as const;
function fixtureName(n:number,id=5){
  const label=fixtures.find(f=>f[0]===n)?.[1]??"步骤 "+(n+1);
  return (fileFor(id)?.label??"延迟退房")+" · "+(id!==5&&n===12?"人机共创":label);
}
function fixture(n:number,id=5){
  const d=demo(n,id);
  d.brief.name=fixtureName(n,id);
  d.data.name=d.brief.name;
  return d;
}
const modes={default:"正常",loading:"加载中",empty:"空白项目",invalid:"校验失败",unavailable:"依赖失败",forbidden:"无权限",success:"已接管"};
function StageList({d,w,look}:Focus){
  const activeGroup=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const button=activeGroup.current;
    if(!button)return;
    const rail=button.parentElement?.parentElement;
    if(!rail)return;
    const center=()=>{
      if(rail.scrollWidth>rail.clientWidth){
        const view=rail.getBoundingClientRect(),item=button.getBoundingClientRect();
        rail.scrollLeft+=item.left-view.left-(view.width-item.width)/2;
      }
    };
    center();
    const resize=new ResizeObserver(center);
    resize.observe(rail);
    return ()=>resize.disconnect();
  },[w.mod]);
  const steps=route(d.brief),p=progress(d),current=nextStep(d);
  return <nav className="hx-rail" data-testid="hx-phases" aria-label="项目流程">
    <div className="hx-split"><b>项目流程</b><small>{d.data.stopped?"已停止":p+" / "+steps.length}</small></div>
    <div className="hx-meter"><span style={{width:(d.data.stopped?p-1:p)*100/steps.length+"%"}}/></div>
    <div className="hx-phases">{d.brief.ids.map((n,i)=>{
      const section=steps.filter(t=>t.mod===n),live=n===current?.mod;
      const active=n===w.mod;
      const completed=(i+1)*3<=p-(d.data.stopped?1:0);
      return <div key={n} className="hx-group" data-selected={active} data-state={completed?"past":live?"now":"future"}>
        <button ref={active?activeGroup:null} data-testid={"hx-phase-"+n} aria-current={active?"step":undefined} onClick={()=>look(live?current.id:section[0]!.id)}>
          {completed?<CircleCheck/>:live?<CircleDot/>:<Circle/>}<em>{code(n)}</em><b>{spec(n).name}</b>{live&&<small>当前</small>}</button>
        {active&&<div className="hx-substeps">{section.map(t=><button key={t.id} data-testid={"hx-step-"+t.id} aria-pressed={t.id===w.id} onClick={()=>look(t.id)}>
          <span>{t.id}</span>{t.output}</button>)}</div>}
      </div>;
    })}</div>
  </nav>;
}
function Sheet({d,who,look,as,mode}:Focus&{mode:"map"|"mine"|"ledger"}){
  const b=d.brief,items=route(b),current=nextStep(d);
  const personal=mode==="mine",ledger=mode==="ledger";
  const [filter,pick]=useState("全部");
  const [expanded,expand]=useState("");
  return <div className="hx-overview" data-testid="hx-sheet-view">
    <div className="hx-split hx-title"><div><CardLabel>{b.site}　/　{after(d)}</CardLabel>
      <h1>{personal?titleFor(b,who)+"的工作":ledger?"项目交付簿":"全程分工"}</h1></div>
      {ledger?<Button variant="outline" data-testid="hx-log-export" onClick={()=>download(b.name+"-交接簿.md",exportLog(d,who))}><Download/>导出交接簿</Button>:
        <Button data-testid="hx-back-live" variant="outline" onClick={()=>look(current?.id??items.at(-1)!.id)}>打开交接现场<ArrowRight/></Button>}</div>
    {personal&&<div className="hx-tabs">{["全部","主责","验收","协作"].map(k=><button key={k} data-testid={"hx-filter-"+k} aria-pressed={filter===k} onClick={()=>pick(k)}>{k}</button>)}</div>}
    {ledger&&<div className="hx-summary"><b>{d.data.stopped?progress(d)-1:progress(d)} / {items.length} 步已验收</b>
      <span>{d.trail.filter(x=>x.kind==="退回").length} 次退回</span><span>{solo(d)?"外部访问已关闭":"尚未移交资产"}</span>
      <span>{d.data.accepted.some(s=>s.task.id==="09.3")?"客户已确认接管":"尚未确认接管"}</span></div>}
    {!personal&&!ledger&&<p>选择任一岗位看它的任务，或打开任一步骤查看依据、反例与接收条件。以下时间为演练示例。</p>}
    {b.ids.map((n,k)=>{
      const list=items.filter(w=>w.mod===n&&(!personal||(filter==="全部"?mine(w,who)!=="知会":mine(w,who)===filter)));
      return list.length?<section key={n} data-testid={"hx-rows-"+n}><div className="hx-band"><b>{code(n)}　{spec(n).name}</b><span>{phaseOutput(b,n)}</span><small>{weeks[n-1]}</small></div>
        {list.map(w=>{
          const full=d.data.accepted.find(s=>s.task.id===w.id);
          const status=d.data.stopped&&w.id==="07.3"?"已停止":full?"已验收":current?.id===w.id?(d.data.returned?"待修订":d.data.handoff?"待验收":"进行中"):"待开始";
          return <div className="hx-rowwrap" key={w.id}>
            <div className="hx-row" data-current={current?.id===w.id}>
              <button data-testid={"hx-open-"+w.id} onClick={()=>look(w.id)}><small>{w.id}　{status}</small><b>{w.title}</b><span>{w.output}</span></button>
              {ledger?<><p>{full?.receipt??(w.id===current?.id?d.data.handoff||d.data.returned:"")??"未提交"}</p>
                <button data-testid={"hx-history-"+w.id} onClick={()=>expand(expanded===w.id?"":w.id)}><History/> {expanded===w.id?"收起":"版本记录"}</button></>:
              <><div className="hx-assign">
                {([w.witness,w.owner,w.reviewer] as const).map((r,i)=>
                  <button key={r} data-testid={"hx-worker-"+w.id+"-"+i} disabled={outside(d,r)} aria-pressed={r===who} onClick={()=>as(r)}>
                    <small>{["协作","主责","验收"][i]}</small>{titleFor(b,r)}</button>)}
              </div><div className="hx-job">{personal&&<p>{mine(w,who)}　{w.owner===who?w.method:w.reviewer===who?w.check:w.act}</p>}<p>AI　{w.assist}</p></div></>}
              <button aria-label={"打开 "+w.id} data-testid={"hx-jump-"+w.id} onClick={()=>look(w.id)}><ChevronRight/></button>
            </div>
            {ledger&&expanded===w.id&&<HistoryList d={d} id={w.id}/>}
          </div>;
        })}</section>:<span key={k}/>;
    })}
    {personal&&!items.some(w=>filter==="全部"?mine(w,who)!=="知会":mine(w,who)===filter)&&<p className="hx-proof">你在本期没有此类任务。可在全程分工中查看其他人的步骤。</p>}
  </div>;
}

const from=(d:Delivery)=>nextStep(d)?.id??d.data.accepted.at(-1)?.task.id??"01.1";
type Draft={note:string;proof:string};
export function DeliveryRoom({state,begin=false,sector}:{state?:string;begin?:boolean;sector?:string}){
  const [industry,select]=useState(()=>dossiers.find(f=>f.slug===sector)??dossiers[0]!);
  const [work,setWork]=useState(()=>[fixture(state==="success"?30:12)]);
  const [index,pick]=useState(0);
  const [who,setWho]=useState<Member>(state==="success"?"business":"fde");
  const [step,choose]=useState(()=>from(work[0]!));
  const [mode,setMode]=useState<PreviewState>(previewState(state));
  const [page,show]=useState<Page>(sector!==undefined?"cases":begin?"library":"live");
  const [modal,pop]=useState<Overlay>();
  const [draft,edit]=useState(defaultBrief);
  const [notes,write]=useState<Record<string,Draft>>({});
  const [toast,alert]=useState("");
  const d=work[index]!,b=d.brief;
  const w=route(b).find(v=>v.id===step)!;
  const now=nextStep(d);
  const denied=mode==="forbidden"||outside(d,who);
  const live=mode==="default"||mode==="success";
  function go(p:Page){if(p==="cases"&&fileFor(b.sector))select(fileFor(b.sector)!);show(p);pop(undefined);alert("");window.scrollTo(0,0)}
  function look(id:string){choose(id);go("live")}
  function as(m:Member){setWho(m);pop(undefined);alert("")}
  function open(which:number,v:Delivery){
    pick(which);choose(from(v));as(solo(v)?"business":"fde");go("live");setMode("default");
  }
  function add(v:Delivery){
    setWork([...work,v]);open(work.length,v);
  }
  function load(n:number,id=fileFor(b.sector)?b.sector:5){
    const existing=work.findIndex(v=>v.fixture&&v.brief.sector===id&&v.brief.name===fixtureName(n,id));
    if(existing>=0)open(existing,work[existing]!);
    else add(fixture(n,id));
  }
  const reserved=[...new Set([...work.map(p=>p.brief.name),...[5,...dossiers.map(f=>f.id)].flatMap(id=>
    Array.from({length:31},(_,i)=>fixtureName(i,id)))])];
  const staged=fileFor(b.sector)?b.sector:5;
  function prepare(id:number){
    const v=briefFor(id);
    if(reserved.includes(v.name))v.name="";
    edit(v);as("fde");go("library");
  }
  function navigate(p:Page){
    if(page!=="cases"||p==="cases"){go(p);return}
    if(p==="library"){prepare(industry.id);return}
    if(industry.id!==b.sector)load(12,industry.id);
    go(p);
  }
  const writeKey=[index,step,serial(d,step),who].join("|");
  function send(c:Command){
    const changed=change(d,who,c);
    if(changed===d){alert("本步状态或权限已变化，请核对当前交接。");return}
    setWork(work.map((v,i)=>i===index?changed:v));
    const next=nextStep(changed);
    choose(from(changed));
    write({...notes,[writeKey]:{note:"",proof:""}});
    alert(c.kind==="offer"?"已提交，等待"+titleFor(b,w.reviewer)+"独立验收。":c.kind==="consult"?"已补充依据，交给主责人核对。":
      c.kind==="return"?"已退回。修订内容须重新提交。":!next?after(changed):"已验收 "+step+"。下一步由"+titleFor(b,next.owner)+"负责。");
    if(!next)show("ledger");
    window.scrollTo(0,0);
  }
  const focus={d,w,who,look,as};
  const stage=route(b).filter(t=>t.mod===w.mod);
  function create(){
    const project=start(draft,who,reserved);
    if(project){add(project);edit(defaultBrief());alert("项目已建。当前只有范围和方法，尚未验收任何交付。")}
  }
  function simulate(val:PreviewState){
    if(val==="success"){load(30,page==="cases"?industry.id:staged);show("ledger");return}
    setMode(val);pop(undefined);
  }
  return <div className="wx-room hx" data-testid="hx-room">
    <header className="hx-top">
      <WorkspaceXWordmark className="hx-logo"/>
      {!denied&&live&&<nav aria-label="项目工作区">{pages.map(([id,title,Icon])=><button key={id} aria-pressed={page===id} data-testid={"hx-nav-"+id} onClick={()=>navigate(id)}><Icon/>{title}</button>)}</nav>}
      <div className="hx-inline">
        <button data-testid="hx-mode" aria-label="模拟状态" onClick={()=>pop("modes")}><SlidersHorizontal/><span>演练</span></button>
        {!denied&&live&&page!=="cases"&&<button data-testid="hx-actor" onClick={()=>pop("actors")}><Portrait b={b} id={who}/>{titleFor(b,who)}<ChevronDown/></button>}
      </div>
    </header>
    {(denied||!live)?<div className="hx-empty" role="status" data-testid={"hx-"+mode}>
      <LockKeyhole/><h1>{denied?"无权访问项目":mode==="empty"?"从一份 SOP 开始":mode==="loading"?"正在读取分工":"暂时无法继续"}</h1>
      <p>{denied?"请客户核对授权范围和期限。":mode==="empty"?"由 FDE 组合通用流程，选用行业模板。":mode==="loading"?"正在装载项目和步骤。":mode==="invalid"?"缺少项目范围和负责人。补齐后再提交。":"无法读取交接依据。已暂停验收，恢复后再试。"}</p>
      <Button variant="primary" data-testid="hx-recover" onClick={()=>{setMode("default");as(solo(d)?"business":"fde");go(mode==="empty"||mode==="invalid"?"library":"live")}}>{mode==="empty"?"创建项目":"返回演练"}</Button>
    </div>:<main className="hx-wrap">
      {page!=="cases"&&page!=="library"&&<div className="hx-project"><button data-testid="hx-projects" onClick={()=>pop("projects")}><Building2/><b>{b.site}</b><span>/</span>{b.name}<ChevronDown/></button>
        <div className="hx-inline"><span className="hx-sub">{d.fixture?"示例进度":"自主演练"} · 刷新前请导出</span>
        <button data-testid="hx-demo" onClick={()=>pop("projects")}>分段推演<ChevronRight/></button>
        {who==="fde"&&<Button variant="primary" data-testid="hx-new" onClick={()=>fileFor(b.sector)?prepare(b.sector):go("library")}><Plus/>新建项目</Button>}</div>
      </div>}
      {toast&&<div className="hx-toast" role="status" data-testid="hx-toast"><Check/>{toast}</div>}
      {page==="cases"?<SectorStudio file={industry} choose={id=>select(fileFor(id)!)} prepare={prepare}
        open={(n,id)=>{load(n,id);if(n===30)show("ledger")}}/>:
       page==="library"?<Library key={draft.sector} who={who} b={draft} names={reserved} edit={edit} create={create} switchFde={()=>as("fde")}/>:
       page==="live"?<div className="hx-grid">
        <StageList {...focus}/>
        <div className="hx-mobile-steps">{stage.map(t=><button data-testid={"hx-mobile-"+t.id} aria-pressed={step===t.id} key={t.id} onClick={()=>look(t.id)}>{t.id} {t.output}</button>)}</div>
        <button className="hx-fast" data-testid="hx-fast" onClick={()=>document.getElementById("hx-own")?.scrollIntoView({block:"start"})}><ClipboardList/>{titleFor(b,who)} · {mine(w,who)}　查看本步行动<ArrowRight/></button>
        <Scene key={index+step} {...focus}/>
        <ActionBox key={writeKey+"-"+d.trail.length} {...focus} draft={notes[writeKey]??{note:"",proof:""}} save={v=>write({...notes,[writeKey]:v})} send={send} goMine={()=>go("mine")}/>
      </div>:<Sheet key={page+index} mode={page} {...focus}/>}
      <footer className="hx-end"><span>虚构项目 · 不连接客户系统，不产生真实授权</span>
        {now&&page==="live"&&step!==now.id&&<button data-testid="hx-focus" onClick={()=>look(now.id)}>返回当前步骤 {now.id}<ArrowRight/></button>}
        <a href="?view=industries" target="_blank" rel="noreferrer" data-testid="hx-industries">十行业质询<ArrowUpRight/></a>
        <a href="?view=studio" target="_blank" rel="noreferrer" data-testid="hx-studio">咨询工具<ArrowUpRight/></a>
      </footer>
    </main>}
    {modal==="actors"&&live&&!denied&&<Modal title="切换参与者" description="仅供演练。切换不产生签认，也不会把一个人的草稿带给另一个人。" close={()=>pop(undefined)}>
      <div className="hx-roster">{roster.map(r=><button data-testid={"hx-person-"+r} aria-pressed={r===who} key={r} disabled={outside(d,r)} onClick={()=>as(r)}>
        <Subject b={b} id={r}/><small>{outside(d,r)?"已离场":mine(w,r)}</small></button>)}</div></Modal>}
    {modal==="projects"&&live&&!denied&&<Modal title="切换项目与演练进度" description="每个示范项目相互独立，第一次打开时带有模拟回执。自主项目始终从零开始。" close={()=>pop(undefined)}>
      <div className="hx-choices">{work.map((v,i)=><button key={i} data-testid={"hx-project-"+i} aria-pressed={index===i} onClick={()=>open(i,v)}>
        <Building2/>{v.brief.name}<small>{after(v)} · {progress(v)-(v.data.stopped?1:0)} 步</small></button>)}</div>
      <b className="hx-inline"><UsersRound/>{sectorTitle(staged)} · 分段推演</b>
      <div className="hx-choices">{fixtures.map(([n,name])=><button data-testid={"hx-demo-"+n} key={n} onClick={()=>{load(n);if(n===30)show("ledger")}}>
        {n===12&&staged!==5?"人机共创工作坊":name}<small>{work.some(v=>v.fixture&&v.brief.name===fixtureName(n,staged))?"继续上次进度":"从 "+n+" 份回执开始"}</small></button>)}</div>
      <Button data-testid="hx-project-new" variant="primary" onClick={()=>prepare(staged)}>以 FDE 身份建项</Button>
    </Modal>}
    {modal==="modes"&&<Modal title="预览状态" description="切换预览，不改变项目的交付记录。" close={()=>pop(undefined)}><div className="hx-choices">
      {Object.entries(modes).map(([key,value])=><button data-testid={"hx-state-"+key} onClick={()=>simulate(previewState(key))} key={key}>{value}</button>)}
    </div></Modal>}
  </div>;
}
