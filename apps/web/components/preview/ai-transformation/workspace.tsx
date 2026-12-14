"use client";

import { useState } from "react";
import { IndustryRoom } from "./industry-room";
import { initialJournal } from "./industry-model";
import { SopRoom, shelf } from "./sop-room";
import { Building2, ListTree, BookMarked, PanelsTopLeft, Check, ChevronRight, ChevronDown, ClipboardCheck, Workflow, Target, Flag,
  LayoutDashboard, ListChecks, LockKeyhole, Menu, Plus, Route, ShieldCheck, SlidersHorizontal, TrendingUp, X } from "lucide-react";
import { Face, AgentMark } from "./pair-graph";
import "./room.css";
import { FieldDesk } from "./field-desk";
import { initialWork, workCode } from "./desk-model";
import { FieldCanvas } from "./field-canvas";
import type { FieldNotes } from "./fieldbook";
import { Studio, type Worksheets } from "./studio";
import { Button } from "@/components/ui/button";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";
import { cn } from "@/lib/utils";
import { AddScene, CharterView, NewProject, Portfolio } from "./portfolio";
import { AdvisorTip, Discussion, PrivateSpace, SceneSummary, Tasks, TeamDetails, ValueView, sampleTasks } from "./collaboration";
import { DecisionPanel, Evidence, Proofs, Team } from "./decisions";
import { Block, Modal, Person, Roadmap, Row } from "./parts";
import { discovery, initialPilot, liveScene, mainProject, people, pilotScene, roles,
  type Charter, type PreviewState, type Role, type Scene, type TimelineEntry } from "./model";

const nav = [
  ["home","项目总览",LayoutDashboard], ["scenes","场景组合",Route], ["work","联合行动",ListChecks],
  ["reviews","客户交付与放行",ClipboardCheck], ["value","价值与接管",TrendingUp],
] as const;
type View = "industries" | "sop" | "desk" | "portfolio" | "charter" | "studio" | "field" | typeof nav[number][0];
type Overlay = "new" | "scene" | "private" | "team" | "tip" | "plan" | "states" | null;
const examples: Record<PreviewState,string> = { default:"正常",loading:"加载中",empty:"空白项目",invalid:"校验失败",unavailable:"依赖失败",forbidden:"无权限",success:"成功" };

function StatePreview({ state, recover, add }: { state: PreviewState; recover: () => void; add: () => void }) {
  return <div className="mx-auto mt-16 max-w-lg space-y-5 rounded-container border border-border p-8">
    {state === "loading" ? <div data-testid="loading" className="space-y-4 motion-safe:animate-pulse" role="status">
      <p>正在读取项目范围…</p><div className="h-8 w-2/3 rounded-control bg-muted" /><div className="h-36 rounded-card bg-muted" />
    </div> : state === "empty" ? <div data-testid="empty" className="space-y-3"><h1 className="text-20 font-semibold">还没有业务场景</h1>
      <p>从一个岗位、一项反复出现的问题开始。</p><Button variant="primary" data-testid="empty-add" onClick={add}>提报场景</Button></div> :
      <p role="alert" data-testid={"err-" + state}>{state === "forbidden" ? "无权访问此项目。请联系客户负责人核对邀请和授权期限。" :
        state === "unavailable" ? "暂时无法读取评审依据。已暂停签认，请稍后重试。" : "请补全场景负责人和业务目标后再提交。"}</p>}
    <Button data-testid="recover" variant="outline" onClick={recover}>{state === "unavailable" ? "重新读取" : "返回演示"}</Button>
  </div>;
}

export function TransformationPreview({ initialRole = "fde", initialState = "default", startInPortfolio = false, startInStudio = false, startInField = false, startInSop = false, startInIndustry = false }: {
  initialRole?: Role; initialState?: PreviewState; startInPortfolio?: boolean; startInStudio?: boolean; startInField?: boolean; startInSop?: boolean; startInIndustry?: boolean;
}) {
  const [sop,updateSop]=useState<ReturnType<typeof shelf> & {focus?:string}>(shelf);
  const [journal,record]=useState(initialJournal);
  const [role,setRole] = useState(initialRole);
  const [state,setState] = useState(initialState);
  const [view,setView] = useState<View>(startInIndustry ? "industries" : startInSop ? "sop" : startInField ? "field" : startInStudio ? "studio" : startInPortfolio ? "portfolio" : initialRole==="fde" ? "desk" : "home");
  const [work,setWork] = useState(initialWork);
  const [ticket,setTicket] = useState(0);
  const [sessionIndex,setSessionIndex] = useState(0);
  const [boardIndex,setBoardIndex] = useState(3);
  const [scope,setScope] = useState("项目");
  const [fieldNotes,setFieldNotes] = useState<Record<string,FieldNotes>>({});
  const [sheets,setSheets] = useState<Worksheets>({});
  const [pilot,setPilot] = useState(initialPilot);
  const [modal,setModal] = useState<Overlay>(null);
  const [currentScene,setScene] = useState<Scene | null>(null);
  const [projects,setProjects] = useState<Charter[]>([]);
  const [selectedId,setSelectedId] = useState("main");
  const [extra,setExtra] = useState<Scene[]>([]);
  const [tasks,setTasks] = useState(sampleTasks);
  const [menu,setMenu] = useState(false);
  const [notes,setNotes] = useState<TimelineEntry[]>([
    {actor:"ops",message:"两单退款和两单缺政策的工单都转了人工，已处理完成。"},
    {actor:"business",message:"本轮只看普通售后队列，请保留逐单人工复核。"},
  ]);
  const [flash,setFlash] = useState(initialState === "success" ? "已保存场景提报，等待双方核对基线。" : "");
  const selected = projects.find(p => p.id === selectedId);
  const advisor = role === "advisor";
  const isolated = selected && selected.client !== mainProject.client && !advisor;
  const allowed = state === "default" || state === "success";
  const scenes = [pilotScene(pilot),liveScene,...discovery,...extra];
  const home = view === "home";
  const privateDraft = !advisor && selected?.state === "draft";
  const client = selected?.client ?? mainProject.client;
  function close() { setModal(null);setScene(null); }
  function go(v: View) {
    close();setMenu(false);setFlash("");
    if (v !== "charter") setSelectedId("main");
    setView(v);window.scrollTo(0,0);
  }
  function choose(id: string) {
    go(id === "main" ? role==="fde"?"desk":"home" : "charter");
    setSelectedId(id);
  }
  function asRole(r: Role) {
    setRole(r);setFlash("");setMenu(false);close();
    if (r==="fde" && view!=="field" && view!=="desk" && view!=="sop" && view!=="industries") go("desk");
    else if (selected && (selected.state==="draft" || selected.client!==mainProject.client) && r!=="advisor") go("portfolio");
  }
  function renderState(s: PreviewState) {
    setState(s);go(role==="fde" ? "desk" : "home");
    if (s === "success") setFlash("演示已保存，双方可查看共同记录。");
  }
  function saveScene(s: Scene) {
    if (selected) {
      setProjects(projects.map(p => p.id === selected.id ? {...p,scenes:[...p.scenes,s]} : p));close();
    } else {setExtra([...extra,s]);setState("default");go("scenes");}
    setFlash("已加入场景，等待采集基线。");
  }
  const hasExercise = tasks.some(t => t.name === "演练缺政策时的人工接手");
  const panel = <DecisionPanel key={role} role={role} pilot={pilot}
    commit={next => {setPilot(next);setFlash(next.log[0]?.message ?? "已更新");}} details={view === "reviews" ? undefined : () => go("reviews")} />;
  const newScene = <Button data-testid="add-scene" variant="outline" className="shrink-0" onClick={() => setModal("scene")}>
    <Plus className="size-4" />提报场景</Button>;
  const isDesk=view==="desk" && allowed;
  const room=role==="fde"?"协作":"复验";
  const waiting=work.findIndex(w=>w.rounds.at(-1)?.phase===role);
  const received=work.filter(w=>w.rounds.length);
  const fde=role==="fde";
  const pending=waiting>=0||fde;
  const guide=home ?
    (fde ? "从现场问题验证流程" : waiting>=0 ? (role==="it"?"有复验单等你独立复跑":"有岗位演练等你接手") : "先核对试点证据，再做决定") :
    view==="scenes"?"优先验证有分歧的环节":view==="work"?"先看还需要人来处理的事":view==="value"?"由客户复核节省的工时":"签认之前，先看例外与回退";
  const detail=home ?
    (fde ? "你有 "+work.length+" 个现场问题。与 AI 核对依据，再挑选案例做对照试验。" :
    waiting>=0 ? "复验范围已固定。请独立操作，有异议时可附理由退回。" :
    "售后试点中有 4 件例外。工程复验单 "+received.length+" 份，单独记录，不替代业务与 IT 签认。") :
    view==="scenes"?"退款例外存在争议。请主管和一线对照现场经历，明确哪些判断需要留给人。":
    view==="work"?tasks.filter(t=>!t.receipt).length+" 项行动尚未登记结果。选一项例外试演，确认当班和替补都能接手。":
    view==="value"?"先试算采用率降低时能否覆盖投入，再用返工率和一线反馈复核。":
    "20 件样本中，2 件退款、2 件缺政策。请核对接手记录和停用条件，AI 无权签认或启用。";
  function followGuide(){
    if(home){if(waiting>=0)setTicket(waiting);go(pending?"desk":"reviews");return;}
    if(view==="reviews"||view==="value"){setSessionIndex(view==="reviews"?7:9);go("studio");return;}
    setScope("项目");setBoardIndex(view==="scenes"?0:6);go("field");
  }
  const rail=[
    ["sop","流程",ListTree,"nav-sop"],["industries","行业",Building2,"nav-industries"],["desk",room,Workflow,"nav-desk"],["home","全景",LayoutDashboard,"nav-home"],
    ["scenes","场景",Route,"nav-scenes"],["field","共创",PanelsTopLeft,"nav-field"],
    ["work","行动",ListChecks,"nav-work"],["reviews","交付",ClipboardCheck,"nav-reviews"],
    ["value","价值",TrendingUp,"nav-value"]
  ] as const;
  return <div lang="zh-CN" className="wx-room font-sans text-14" data-testid="transformation">
    <header className="wx-header">
      <div className="wx-project">
        <button className="wx-menu" aria-label="项目导航" data-testid="mobile-menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
        <WorkspaceXWordmark className="wx-logo"/>
        {allowed && view==="industries" && <span className="wx-industry-label">咨询方法库　/　行业推演</span>}
        {allowed && !privateDraft && !isolated && view!=="industries" && (view!=="sop"||!sop.projects[sop.index]?.plan.industry) && <><span className="wx-stem"/>
          <button className="wx-name" data-testid="portfolio-nav" onClick={()=>go("portfolio")}>
            <span>{client}</span><ChevronRight/><strong>{view==="portfolio"?"所有项目":selected?.title??mainProject.title}</strong><ChevronDown/>
          </button></>}
      </div>
      {allowed && !privateDraft && !selected && view!=="sop" && view!=="industries" && view!=="portfolio" && <div className="wx-mid"><button data-testid="plan" onClick={()=>setModal("plan")}><Target/>每单 12 → 9 分钟</button></div>}
      <div className="wx-identities">
        <span>切换身份</span>
        <div role="group" aria-label="切换演示身份" className="wx-people">
          {roles.map(r=><button key={r} data-testid={"role-"+r} aria-pressed={r===role}
            aria-label={people[r].title+" · "+people[r].name} title={people[r].title+" · "+people[r].name} onClick={()=>asRole(r)}>
            <Face role={r}/><em>{r==="advisor"?"顾问":people[r].title}</em>
          </button>)}
        </div>
        <button className="wx-identity" data-testid="people-detail" onClick={()=>setModal("team")} disabled={!allowed||privateDraft} aria-label="协作成员与角色">
          <b>{people[role].title}</b><ChevronDown/></button>
      </div>
    </header>
    <div className="wx-body">
      <aside className={cn("wx-rail",menu&&"expanded")}>
        {allowed && !privateDraft && <>
          <nav aria-label="项目导航">
            {rail.map(([v,label,Icon,test])=><button key={v} data-testid={test} aria-current={view===v?"page":undefined}
              onClick={()=>{if(v==="field")setScope("项目");go(v);}}><Icon/>{label}</button>)}
          </nav>
          <div className="wx-subnav">
            {advisor&&<button data-testid="private" title="顾问内部工作区" onClick={()=>setModal("private")}><LockKeyhole/>内部</button>}
            <button data-testid="guide" aria-current={view==="studio"?"page":undefined} title="咨询活动与工具" onClick={()=>go("studio")}><BookMarked/>方法</button>
          </div>
        </>}
        <button data-testid="states" className="wx-sim" title="预览状态与说明" onClick={()=>setModal("states")}><SlidersHorizontal/>模拟</button>
      </aside>
      {menu && <button aria-label="收起导航" className="wx-mask" data-testid="close-menu" onClick={()=>setMenu(false)}/>}
      <main className={cn("wx-content",isDesk&&role==="fde"?"wx-collab":"wx-document","wx-page-"+view)}>
        {flash && <div data-testid="saved" role="status" className="mb-4 flex items-start gap-2 rounded-card bg-panel px-3 py-2 text-13">
          <Check className="mt-1 size-4 shrink-0 text-success" /><span className="min-w-0 flex-1 break-words">{flash}</span>
          <Button data-testid="hide-saved" variant="ghost" size="xs" aria-label="关闭提示" onClick={() => setFlash("")}><X className="size-4" /></Button>
        </div>}
        {!allowed || privateDraft ? <StatePreview state={privateDraft ? "forbidden" : state} recover={() => renderState("default")} add={() => setModal("scene")} /> :
        view === "industries" ? <IndustryRoom role={role} journal={journal} record={record}
          projectNames={sop.projects.map(p=>p.name)} create={(project,focus)=>{
            updateSop({projects:[...sop.projects,project],index:sop.projects.length,focus});go("sop");
          }}/> :
        view === "sop" ? <SopRoom key={role+"-"+sop.index} role={role} store={sop} write={updateSop} asRole={asRole}
          graph={()=>go("desk")} method={i=>{setSessionIndex(i);go("studio");}}
          board={i=>{setScope("SOP · "+sop.projects[sop.index]!.name+" v"+sop.projects[sop.index]!.version);setBoardIndex(i);go("field");}}/> :
        view === "desk" ? <FieldDesk key={role} role={role} items={work} update={setWork} index={ticket} pick={setTicket}
          openBoard={(i,slot)=>{setScope(workCode(slot));setBoardIndex(i);go("field");}} openMethod={i=>{setSessionIndex(i);go("studio");}} /> :
        view === "field" ? <FieldCanvas index={boardIndex} choose={setBoardIndex} scope={scope} notes={fieldNotes[scope]??{}} update={value=>setFieldNotes({...fieldNotes,[scope]:value})}
          goToSession={i=>{setSessionIndex(i);go("studio");}} /> :
        view === "studio" ? <Studio key={role} index={sessionIndex} setIndex={setSessionIndex} openBoard={i=>{setScope("项目");setBoardIndex(i);go("field");}} data={advisor ? sheets : {}} update={setSheets} advisor={advisor} advance={() => go(role==="fde" ? "desk":"home")} /> :
        view === "portfolio" ? <Portfolio role={role} pilot={pilot} projects={advisor ? projects : projects.filter(p => p.client === mainProject.client)} select={choose}
          create={() => setModal("new")} privateSpace={() => setModal("private")} /> :
        selected ? <CharterView key={role + selected.id} project={selected} change={project => setProjects(projects.map(p => p.id === selected.id ? project : p))}
          role={role} add={() => setModal("scene")} showScene={setScene} /> :
        <>
          <div className="wx-doc-title mb-7 flex flex-wrap items-center justify-between gap-3">
            <div><div className="mb-2 flex flex-wrap items-center gap-1 text-12 text-muted-foreground">
              <span>{client}</span><ChevronRight className="size-3" /><span>{home ? mainProject.plan : mainProject.title}</span>
            </div>
            <h1 className="text-24 font-semibold tracking-tight sm:text-30">{home ? "项目全景" : nav.find(([key]) => key === view)?.[1]}</h1>
            <p className="mt-2 text-13 text-muted-foreground">{home ? mainProject.goal :
              view === "scenes" ? "各场景独立推进，先看流程和风险，再决定是否投入。" :
              view === "work" ? "双方记录行动与结果，正式决定请进入评审交付。" :
              view === "reviews" ? "售后回复草拟 / 华东普通售后队列 / 12 月 16 日 09:00–17:00" :
              "每个场景单独核算采用、质量和净价值。"}</p></div>
            <div className="flex flex-wrap gap-2">{home && <Button variant="primary" data-testid="start-studio" onClick={() => go("studio")}><BookMarked className="size-4" />选择咨询活动</Button>}{(home || view === "scenes") && newScene}</div>
          </div>
          <div className="wx-guidance" data-testid="guide-next">
            <AgentMark/><div><strong>AI 建议 · {guide}</strong><p>{detail}</p></div>
            <button data-testid="do-next" onClick={followGuide}>{home?(pending?fde?"继续协作":"打开复验单":"查看交付依据"):view==="scenes"?"回看一线旅程":view==="work"?"演练接手":"打开主持方法"}<ChevronRight/></button>
          </div>
          <div className="wx-doc-grid">
            <div className="min-w-0 flex-1 space-y-7">
              {(home || view === "scenes") && <Block title="场景路线图" testId="map" aside={<span className="text-12 text-muted-foreground">{scenes.length} 个场景</span>}>
                <Roadmap scenes={scenes} onScene={setScene} />
              </Block>}
              {(home || view === "reviews") && <Evidence review={home ? () => go("reviews") : undefined} />}
              {view === "scenes" && <Block title="价值与风险取舍" testId="tradeoffs">
                {scenes.map(s => <Row key={s.id} testId={"choice-" + s.id} title={s.name} detail={s.boundary} onClick={() => setScene(s)} />)}
              </Block>}
              {(home || view === "work") && <Tasks key={"tasks-" + role} role={role} tasks={tasks} update={setTasks} />}
              {view === "work" && <Discussion key={"discussion-" + role} role={role} notes={notes} update={setNotes} />}
              {view === "reviews" && <><Proofs />
                <Block title="评审历史" testId="history">
                  {pilot.history.length === 0 && <p className="text-13 text-muted-foreground">尚未送审。发起后在此保留每版范围和签认结果。</p>}
                  {pilot.history.slice().reverse().map(packet => <div key={packet.revision} className="space-y-1 break-words border-b border-border-subtle py-3 text-13">
                    <strong>v{packet.revision}　上限 {packet.limit} 单</strong><p>{packet.change || "初次提交"}</p>
                    <p>{(["business","it"] as const).map(r => people[r].name + " " + (packet.votes[r] === "approved" ? "同意" : packet.votes[r] === "returned" ? "退回" : "未签")).join("　")}</p>
                    {packet.reason && <p>退回意见　{packet.reason}</p>}</div>)}
                </Block>
              </>}
              {view === "value" && <><ValueView /><Block title="交接与独立运营" testId="handover">
                <Row testId="review-handover" title="售后回复草拟" detail={pilotScene(pilot).next + " · 查看记录和下一步"} onClick={() => go("reviews")} />
                <Row testId="manual" title="维修知识检索" detail="方晴已接管 · 查看运行范围" onClick={() => setScene(liveScene)} />
              </Block></>}
            </div>
            <div className="wx-doc-right">
              {(home || view === "reviews") && panel}
              {(view === "work" || view === "scenes") && <AdvisorTip add={() => setModal("tip")} />}
              {view === "value" && <div className="rounded-card bg-panel p-5 text-13 leading-6">
                <h2 className="mb-2 flex items-center gap-2 text-16 font-semibold"><Flag className="size-4" />下次复盘</h2>
                <p>方晴在第 90 天核对一线采用、检索错误和工时收益。业务负责人再决定维持、调整或停止。</p></div>}
              <Block title="项目动态" testId="timeline">
                <div className="space-y-4">{pilot.log.slice(0,view === "reviews" ? undefined : 3).map((entry,i) =>
                  <div key={pilot.log.length-i} className="flex gap-2.5"><Person who={entry.actor} /><div className="min-w-0 break-words text-13">
                    <strong className="font-medium">{people[entry.actor].name}</strong><p className="mt-1 text-muted-foreground">{entry.message}</p></div></div>)}</div>
              </Block>
              <Team onOpen={() => setModal("team")} />
            </div>
          </div>
        </>}
      </main>
    </div>
    {modal === "new" && advisor && <NewProject close={close} save={p => {setProjects([...projects,p]);choose(p.id);}} />}
    {modal === "scene" && <AddScene close={close} save={saveScene} />}
    {modal === "team" && <TeamDetails close={close} />}
    {modal === "private" && advisor && <PrivateSpace close={close} />}
    {modal === "plan" && <Modal close={close} title={mainProject.plan} description="海岚精工持有 · 知行咨询受托执行本期项目">
      <p>目标是降低一线处理时间，保持客服最终决定权。12 月先验证售后回复与知识检索。退款审批不在委托范围内。</p>
      <p>本期结束前由客户完成业务验收和运营演练。知识、手册、运行指标继续留在海岚精工。</p>
      <Button data-testid="plan-team" onClick={() => setModal("team")}><ShieldCheck className="size-4" />查看职责与授权</Button>
    </Modal>}
    {modal === "tip" && <Modal close={close} title="缺政策时如何处理" description="顾问建议草稿 · 依据试点报告 v2">
      <p>方晴独立处理两件缺政策的工单。确认系统停止起草、明确转人工并留下处置记录。建议在 12 月 16 日前完成。</p>
      <Button data-testid="adopt-tip" variant="primary" disabled={hasExercise} onClick={() => {
        setTasks([...tasks,{name:"演练缺政策时的人工接手",owner:"ops",date:"12 月 16 日"}]);go("work");
      }}>{hasExercise ? "已加入联合行动" : "加入联合行动"}</Button>
    </Modal>}
    {modal === "states" && <Modal close={close} title="预览状态与说明" description="模拟数据仅保留在当前页面，刷新重置。身份切换只演示各角色可见的内容与操作。">
      <div className="flex flex-wrap gap-2">{(Object.keys(examples) as PreviewState[]).map(s => <Button key={s} data-testid={"state-" + s}
        variant={s === state ? "primary" : "outline"} onClick={() => renderState(s)}>{examples[s]}</Button>)}</div>
    </Modal>}
    {currentScene && <SceneSummary scene={currentScene} close={close} openReview={() => go("reviews")} openValue={() => go("value")} />}
  </div>;
}
