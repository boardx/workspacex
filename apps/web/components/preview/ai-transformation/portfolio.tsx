import { useState } from "react";
import { ArrowRight, BriefcaseBusiness, Building2, Plus, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Block, Modal, Row, Roadmap } from "./parts";
import { mainProject, phaseLabel, type Charter, type Pilot, type Role, type Scene } from "./model";

const otherProjects = [
  { name: "澜川物流", project: "运输异常预警", action: "12 月 15 日 · 范围待确认", brief: "从延误预警和调度问答中选择验证范围。顾问梁思负责，等待客户补充配送时效口径。本周预留 2 人日数据分析。" },
  { name: "青禾零售", project: "门店知识助手", action: "12 月 18 日 · 接管演练", brief: "试点覆盖华东 8 店。顾问陆嘉负责，待门店运营主管完成断网和过期政策演练。本周预留 3 人日培训。" },
];
const charterStatus = { draft: "内部草稿", invited: "等待客户确认", active: "已启动" };

export function Portfolio({ role, pilot, projects, select, create, privateSpace }: {
  role: Role; pilot: Pilot; projects: Charter[]; select: (id: string) => void;
  create: () => void; privateSpace: () => void;
}) {
  const [brief,setBrief] = useState<typeof otherProjects[number] | null>(null);
  const advisor = role === "advisor";
  return <div data-testid="portfolio" className="space-y-8">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-24 font-semibold sm:text-30">{advisor ? "客户项目组合" : "客户体验提升计划"}</h1>
        <p className="mt-2 text-14 text-muted-foreground">{advisor ? "知行咨询 · 按客户查看本期服务与下一项决定" : "海岚精工 · 让一线更快解决售后问题"}</p>
      </div>
      {advisor && <Button variant="primary" onClick={create} data-testid="new-project"><Plus className="size-4" />新建项目</Button>}
    </div>
    <Block title={advisor ? "本周需要跟进" : "当前委托"} testId="client-list">
      <div className="divide-y divide-border-subtle rounded-container border border-border bg-card px-4">
        {projects.filter(p => advisor || p.state !== "draft").map(p =>
          <Row key={p.id} testId={"open-" + p.id} title={p.client + " / " + p.title} detail={charterStatus[p.state]} onClick={() => select(p.id)} />)}
        <Button data-testid="open-main" className="h-auto w-full flex-wrap justify-start gap-3 whitespace-normal rounded-none px-2 py-5 text-left text-card-foreground" variant="ghost" onClick={() => select("main")}>
          <span className="rounded-card bg-accent p-3 text-accent-foreground"><Building2 className="size-5" /></span>
          <span className="flex-1 text-16">{mainProject.client}<span className="block text-13 font-normal text-muted-foreground">{mainProject.title}</span></span>
          <span className="text-13 text-brand-ink">{phaseLabel[pilot.phase]}</span><ArrowRight className="size-4" />
        </Button>
        {advisor && otherProjects.map((p,i) => <Row key={p.name} title={p.name + " / " + p.project} detail={p.action}
          onClick={() => setBrief(p)} testId={"account-" + i} />)}
      </div>
    </Block>
    {advisor ? <Row title="团队排期与方法模板" detail="仅限知行咨询 · 顾问投入、服务范围和方法复用" testId="portfolio-private" onClick={privateSpace} privateRow /> :
      <Block title="客户保留的运营能力" testId="client-owned"><p className="text-14 leading-7">维修知识检索已由方晴接管。运营记录和使用手册随计划保留，下一期服务可单独授权。</p></Block>}
    {brief && <Modal title={brief.name} description={brief.project} close={() => setBrief(null)}><p>{brief.brief}</p></Modal>}
  </div>;
}

export function NewProject({ close, save }: { close: () => void; save: (p: Charter) => void }) {
  const [draft,setDraft] = useState({client:"", plan:"", title:"", goal:"", scope:""});
  const [error,setError] = useState(false);
  const fields = [["client","客户组织","例如，远海制造"],["plan","客户的转型计划","例如，一线效能提升"],
    ["title","本期项目名称","例如，售后流程诊断"],["goal","希望改变的业务结果","说明基线、目标和时间范围"],
    ["scope","交付与边界","写清交付物、验收人和本期不做的事"]] as const;
  return <Modal title="新建服务项目" description="先起草合作范围，仅顾问团队可见。确认后再邀请客户。" close={close}>
    {fields.map(([key,label,example]) => <label key={key} className="space-y-1 text-13">{label}
      <Input data-testid={"project-" + key} placeholder={example} value={draft[key]} maxLength={key === "scope" || key === "goal" ? 180 : 45}
        onChange={e => setDraft({...draft,[key]:e.target.value})} /></label>)}
    {error && <p className="text-13 text-destructive" data-testid="err-form" role="alert">请补全客户、计划、项目名称、目标和范围。</p>}
    <Button variant="primary" data-testid="save-project" onClick={() => {
      if (Object.values(draft).some(v => !v.trim())) {setError(true);return;}
      save({...draft,id:"draft-" + crypto.randomUUID(),state:"draft",scenes:[]});
    }}>保存内部草稿</Button>
  </Modal>;
}

export function CharterView({ project, role, change, add, showScene }: {
  project: Charter; role: Role; change: (p: Charter) => void; add: () => void; showScene: (s: Scene) => void;
}) {
  const [confirm,setConfirm] = useState(false);
  const draft = project.state === "draft";
  const active = project.state === "active";
  const action = draft ? "邀请客户确认" : "确认合作范围";
  const editable = (draft && role === "advisor") || (project.state === "invited" && role === "business");
  return <section data-testid="charter" className="space-y-7 break-words">
    <div className="space-y-2">
      <p className="text-13 text-muted-foreground">{project.client} / {project.plan}</p>
      <h1 className="text-24 font-semibold">{project.title}</h1>
      <p className="text-13 text-brand-ink">{charterStatus[project.state]}</p>
    </div>
    <div className="space-y-5 rounded-container border border-border bg-card p-6 text-14">
      <h2 className="flex items-center gap-2 font-semibold"><Target className="size-4" />业务结果</h2><p>{project.goal}</p>
      <h2 className="flex items-center gap-2 font-semibold"><BriefcaseBusiness className="size-4" />本期交付与边界</h2><p>{project.scope}</p>
      {editable && <Button data-testid="charter-action" variant="primary" onClick={() => setConfirm(true)}>{action}</Button>}
      {!active && !editable && <p>等待客户业务负责人确认范围。</p>}
    </div>
    {active && <Block title="场景提报" testId="charter-scenes" aside={<Button variant="outline" data-testid="add-scene" onClick={add}>提报场景</Button>}>
      {project.scenes.length ? <Roadmap scenes={project.scenes} onScene={showScene} /> :
        <p className="text-13 text-muted-foreground" data-testid="empty">还没有业务场景。先记录一项真实工作中反复出现的困难。</p>}
    </Block>}
    {confirm && <Modal title={action} description="仅用于本次演示，不发送真实消息。" close={() => setConfirm(false)}>
      <p>{draft ? "将向" + project.client + "的受邀小组共享当前章程，交由客户业务负责人确认。其他项目与顾问底稿不会共享。" :
        "双方将按本版章程开始提报场景。确认范围不会授予任何业务系统的执行权。"}</p>
      <Button data-testid="charter-confirm" variant="primary" onClick={() => {
        change({...project,state:draft?"invited":"active"});setConfirm(false);
      }}>确认{draft?"邀请":"启动"}</Button>
    </Modal>}
  </section>;
}

export function AddScene({ close, save }: { close: () => void; save: (s: Scene) => void }) {
  const [name,setName] = useState("");
  const [owner,setOwner] = useState("");
  const [problem,setProblem] = useState("");
  const [invalid,setInvalid] = useState(false);
  return <Modal title="提报业务场景" description="双方项目成员可见。先说清哪一步工作有困难，避免填写个人信息。" close={close}>
    <label className="space-y-1 text-13">场景名称<Input data-testid="scene-name" value={name} maxLength={36} onChange={e => setName(e.target.value)} /></label>
    <label className="space-y-1 text-13">客户流程负责人<Input data-testid="scene-owner" value={owner} maxLength={20} onChange={e => setOwner(e.target.value)} /></label>
    <label className="space-y-1 text-13">问题与预期结果<Textarea data-testid="scene-problem" value={problem} maxLength={300} onChange={e => setProblem(e.target.value)} /></label>
    {invalid && <p data-testid="err-form" className="text-destructive" role="alert">请补充场景、责任人和预期结果。</p>}
    <Button variant="primary" data-testid="save-scene" onClick={() => {
      if (![name,owner,problem].every(s => s.trim())) { setInvalid(true); return; }
      save({id:crypto.randomUUID(),name,owner,problem,boundary:"暂不接入业务数据，先验证现状。",step:0,next:"采集基线",source:"一线提报 · 待核实"});
    }}>加入项目场景</Button>
  </Modal>;
}
