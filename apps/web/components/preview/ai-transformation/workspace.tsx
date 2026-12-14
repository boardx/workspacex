"use client";

import { useState } from "react";
import { ArrowLeft, BookMarked, PanelsTopLeft, Building2, Check, ChevronRight, ClipboardCheck, Compass, Flag,
  LayoutDashboard, ListChecks, LockKeyhole, Menu, Plus, Route, ShieldCheck, SlidersHorizontal, TrendingUp, X } from "lucide-react";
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
  ["home","项目总览",LayoutDashboard], ["scenes","业务场景",Route], ["work","协作行动",ListChecks],
  ["reviews","评审交付",ClipboardCheck], ["value","运营价值",TrendingUp],
] as const;
type View = "desk" | "portfolio" | "charter" | "studio" | "field" | typeof nav[number][0];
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

export function TransformationPreview({ initialRole = "fde", initialState = "default", startInPortfolio = false, startInStudio = false, startInField = false }: {
  initialRole?: Role; initialState?: PreviewState; startInPortfolio?: boolean; startInStudio?: boolean; startInField?: boolean;
}) {
  const [role,setRole] = useState(initialRole);
  const [state,setState] = useState(initialState);
  const [view,setView] = useState<View>(startInField ? "field" : startInStudio ? "studio" : startInPortfolio ? "portfolio" : initialRole==="fde" ? "desk" : "home");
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
    go(id === "main" ? "home" : "charter");
    setSelectedId(id);
  }
  function asRole(r: Role) {
    setRole(r);setFlash("");setMenu(false);close();
    if (r==="fde" && view!=="field" && view!=="desk") go("desk");
    else if (selected?.state === "draft" && r !== "advisor") go("portfolio");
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
  return <div lang="zh-CN" className="min-h-screen bg-card font-sans text-14 text-card-foreground" data-testid="transformation">
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 md:px-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" aria-label="项目导航" aria-expanded={menu} className="lg:hidden" onClick={() => setMenu(!menu)} data-testid="mobile-menu">
            {menu ? <X className="size-5" /> : <Menu className="size-5" />}</Button>
          <WorkspaceXWordmark className="h-10 w-auto dark:rounded-control dark:bg-primary dark:p-1" />
          <span className="hidden h-5 w-px bg-border sm:block" />
          <span className="hidden max-w-40 truncate text-13 font-medium sm:block">{advisor || role==="fde" ? "知行咨询" : allowed ? client : "客户空间"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-12 text-muted-foreground">演示身份</span>
          <div className="flex flex-wrap items-center gap-0.5 rounded-card bg-muted p-1" aria-label="切换演示身份" role="group">
            {roles.map(r => <Button key={r} data-testid={"role-" + r} aria-pressed={r === role} variant="ghost" size="sm"
              className={cn("min-h-8 px-2 sm:px-3",r === role && "bg-card font-semibold text-card-foreground shadow-sm hover:bg-card")}
              onClick={() => asRole(r)}>{r === "advisor" ? "顾问" : people[r].title}</Button>)}
          </div>
        </div>
      </div>
    </header>
    <div className="mx-auto flex max-w-screen-2xl flex-col lg:min-h-[calc(100vh-4rem)] lg:flex-row">
      <aside className={cn("shrink-0 flex-col border-b border-border bg-panel p-4 lg:flex lg:w-56 lg:border-b-0 lg:border-r xl:w-60 xl:p-5", menu ? "flex" : "hidden")}>
        {allowed && !privateDraft && <>
          {!isolated && <Button variant="ghost" className="mb-4 justify-start px-2" data-testid="portfolio-nav" onClick={() => go("portfolio")}>
            <ArrowLeft className="size-4" />{advisor ? "全部客户项目" : role==="fde" ? "我的驻场项目" : "我的转型计划"}</Button>}
          {view !== "portfolio" && <div className="mb-5 flex items-center gap-2.5 px-2">
            <span className="rounded-card border border-border bg-card p-2 text-brand-ink"><Building2 className="size-5" /></span>
            <div className="min-w-0"><strong className="block truncate">{client}</strong>
              <span className="block truncate text-12 text-muted-foreground">{selected?.plan ?? mainProject.plan}</span>
            </div></div>}
          {!selected && <nav className="flex flex-col gap-1" aria-label="项目">
            {view!=="portfolio" && <Button variant="ghost" data-testid="nav-desk" aria-current={view==="desk"?"page":undefined}
              className={cn("h-10 justify-start gap-3 px-3 text-14",view==="desk" && "bg-accent font-semibold text-accent-foreground hover:bg-accent")}
              onClick={()=>go("desk")}><ClipboardCheck className="size-4"/>{role==="fde"?"今日驻场":"客户复验"}</Button>}
            {view === "portfolio" ? <Button variant="ghost" data-testid="recent" className="justify-start px-2" onClick={() => go(role==="fde"?"desk":"home")}><BookMarked className="size-4" />售后服务 AI 转型</Button> :
              nav.map(([key,label,Icon]) => <Button key={key} variant="ghost" aria-current={view === key ? "page" : undefined} data-testid={"nav-" + key}
                className={cn("h-10 justify-start gap-3 px-3 text-14",view === key && "bg-accent font-semibold text-accent-foreground hover:bg-accent")}
                onClick={() => go(key)}><Icon className="size-4" />{label}</Button>)}
          </nav>}
          <div className="mt-6 flex flex-col gap-1 border-t border-border pt-4">
            {!selected && <Button variant="ghost" data-testid="guide" className={cn("justify-start gap-3 px-3", view === "studio" && "bg-accent text-accent-foreground")} onClick={() => go("studio")}><BookMarked className="size-4" />AI 转型咨询手册</Button>}
            {!selected && view !== "portfolio" && <Button data-testid="nav-field" variant="ghost"
              className={cn("justify-start gap-3 px-3",view==="field" && "bg-accent text-accent-foreground")} onClick={()=>{setScope("项目");go("field");}}>
              <PanelsTopLeft className="size-4" />现场共创画布</Button>}
            {!selected && view !== "portfolio" && <Button data-testid="plan" variant="ghost" className="justify-start gap-3 px-3" onClick={() => setModal("plan")}><Compass className="size-4" />转型目标与范围</Button>}
            {advisor && <Button variant="ghost" className="justify-start gap-3 px-3" data-testid="private" onClick={() => setModal("private")}><LockKeyhole className="size-4" />顾问内部工作区</Button>}
          </div>
        </>}
        <div className="mt-auto space-y-4 pt-10">
          <Button variant="ghost" className="justify-start gap-2 px-2 text-12" data-testid="states" onClick={() => setModal("states")}>
            <SlidersHorizontal className="size-4" />预览状态与说明</Button>
          <div className="flex items-center gap-2 border-t border-border px-2 pt-4"><Person who={role} />
            <div><p className="text-13 font-semibold">{people[role].name}</p><p className="text-12 text-muted-foreground">{people[role].title}</p></div></div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6 xl:px-9 xl:py-8">
        {flash && <div data-testid="saved" role="status" className="mb-4 flex items-start gap-2 rounded-card bg-panel px-3 py-2 text-13">
          <Check className="mt-1 size-4 shrink-0 text-success" /><span className="min-w-0 flex-1 break-words">{flash}</span>
          <Button data-testid="hide-saved" variant="ghost" size="xs" aria-label="关闭提示" onClick={() => setFlash("")}><X className="size-4" /></Button>
        </div>}
        {!allowed || privateDraft ? <StatePreview state={privateDraft ? "forbidden" : state} recover={() => renderState("default")} add={() => setModal("scene")} /> :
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
          <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
            <div><div className="mb-2 flex flex-wrap items-center gap-1 text-12 text-muted-foreground">
              <span>{client}</span><ChevronRight className="size-3" /><span>{home ? mainProject.plan : mainProject.title}</span>
            </div>
            <h1 className="text-24 font-semibold tracking-tight sm:text-30">{home ? mainProject.title : nav.find(([key]) => key === view)?.[1]}</h1>
            <p className="mt-2 text-13 text-muted-foreground">{home ? mainProject.goal :
              view === "scenes" ? "各场景独立推进，先看流程和风险，再决定是否投入。" :
              view === "work" ? "双方记录行动与结果，正式决定请进入评审交付。" :
              view === "reviews" ? "售后回复草拟 / 华东普通售后队列 / 12 月 16 日 09:00–17:00" :
              "每个场景单独核算采用、质量和净价值。"}</p></div>
            <div className="flex flex-wrap gap-2">{home && <Button variant="primary" data-testid="start-studio" onClick={() => go("studio")}><BookMarked className="size-4" />咨询手册与工具</Button>}{(home || view === "scenes") && newScene}</div>
          </div>
          <div className="flex flex-col gap-7 xl:flex-row xl:items-start xl:gap-8">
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
            <div className={cn("flex min-w-0 flex-col gap-6 xl:w-panel-alt xl:shrink-0", (home || view === "reviews") && "contents xl:flex [&>section:first-child]:order-first xl:[&>section:first-child]:order-none")}>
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
