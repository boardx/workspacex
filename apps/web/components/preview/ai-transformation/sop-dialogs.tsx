import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowRight, Check, CornerDownLeft, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "./parts";
import { people, type Role } from "./model";
import { catalog,code,spec,stepID } from "./sop-catalog";
import { mandates,rounds,voices } from "./sop-reviews";
import { current,exportPlan,hours,impact,list,permittedOwner,planFor,problems,recipes,reorder,tune,
  type Plan,type Case,type Action } from "./sop-model";

export function downloadSop(c:Case){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([exportPlan(c)],{type:"text/markdown;charset=utf-8"}));
  a.download=c.name+"-SOP-v"+c.version+".md";
  a.click();
  window.setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
export function Questions({mod,close}:{mod:number;close:()=>void}){
  const [selected,select]=useState(mod);
  const [voice,filter]=useState(-1);
  const r=rounds[selected-1]!;
  return <Modal title="十轮设计复盘" description="12 类利益相关者的模拟质询。每一轮都修订上轮方案，问题可用于下一次真实访谈。" close={close}>
    <div className="so-modal so-inquiry" data-testid="sop-questions">
      <div className="so-bar">
        <select aria-label="轮次" data-testid="round-select" value={selected} onChange={e=>select(+e.target.value)}>
          {rounds.map((round,i)=><option key={i} value={i+1}>第 {i+1} 轮 · {round.name}</option>)}
        </select>
        <select aria-label="利益相关者" data-testid="voice-select" value={voice} onChange={e=>filter(+e.target.value)}>
          <option value="-1">全部视角 · 12</option>
          {voices.map((v,i)=><option key={i} value={i}>{v}</option>)}
        </select>
      </div>
      <div className="so-revision" data-testid="round-summary">
        <p><b>发现</b>{r.before}</p><p><b>修订</b>{r.change}</p><p><b>反证</b>{r.verify}</p><p><b>关联</b>{r.links}</p>
      </div>
      {r.qs.map((q,i)=>voice<0||voice===i?<div className="so-question" key={i} data-testid={"question-"+i}>
        <span>{voices[i]}　·　{stepID(selected,q.step-1)}</span>
        <h3>{q.ask}</h3><p>{q.answer}</p>
      </div>:null)}
    </div>
  </Modal>;
}

function Difference({project,plan}:{project:Case;plan:Plan}){
  const diff=impact(project,plan);
  return <div className="so-diff" data-testid="sop-diff">
    <strong>v{project.version} → v{project.version+1}　·　{plan.ids.length} 个 SOP　·　{diff.delta>0?"+":""}{diff.delta} 人时</strong>
    {diff.changes.length?<><p>{diff.changes.join("，")}</p>
      <p>涉及{diff.roles.map(r=>people[r].name).join("、")}。从 {diff.first} 起重新核对，延续 {diff.keep} 步，{project.accepted.length-diff.keep} 步需要重做。原版本保留在历史中。</p>
    </>:<p>还没有改动。这里的编辑只影响当前项目。</p>}
  </div>;
}
type Proposal={plan:Plan;reason:string};
export function Editor({project,close,preview,seed}:{project:Case;close:()=>void;preview:(p:Proposal)=>void;seed?:Proposal}){
  const [plan,setPlan]=useState(seed?.plan??project.plan);
  const [reason,explain]=useState(seed?.reason??"");
  const [id,select]=useState(current(project)?.id??"01.1");
  const tasks=list(plan);
  const task=tasks.find(t=>t.id===id)??tasks[0];
  const errors=problems(plan,project.prior);
  function shift(i:number,move:number){
    const ids=[...plan.ids];
    ids.splice(i+move,0,...ids.splice(i,1));
    setPlan(reorder(plan,ids));
  }
  const isNew=impact(project,plan).changes.length>0;
  return <Modal title="组合项目 SOP" description="先选一套起点，按本次委托增减或换序。套用起点会替换当前草稿，客户业务确认后才改变共同版本。" close={close}>
    <div className="so-modal so-editor" data-testid="sop-editor">
      <div className="so-recipes">{recipes.map((r,i)=><button key={r.id} data-testid={"recipe-"+r.id}
        aria-pressed={r.ids.join()===plan.ids.join()} onClick={()=>{setPlan({...planFor(i),industry:plan.industry});select("01.1");}}>
        <b>{r.name} · {r.ids.length}</b><small>{r.goal}</small>
      </button>)}</div>
      <div className="so-split">
        <section>
          <h3>安排顺序 <small>{tasks.length} 步 · {hours(plan)} 人时</small></h3>
          <div className="so-arrange">
            {plan.ids.map((mod,i)=><div key={mod} className={mod===task?.mod?"so-selected":""}>
              <button type="button" data-testid={"edit-mod-"+mod} onClick={()=>select(stepID(mod,0))}>{code(mod)}　{spec(mod).name}</button>
              <button aria-label={"上移"+spec(mod).name} data-testid={"earlier-"+mod} disabled={i<=1} onClick={()=>shift(i,-1)}><ArrowUp/></button>
              <button aria-label={"下移"+spec(mod).name} data-testid={"later-"+mod} disabled={!i||i===plan.ids.length-1} onClick={()=>shift(i,1)}><ArrowDown/></button>
              <button aria-label={"移除"+spec(mod).name} data-testid={"remove-mod-"+mod} disabled={mod===1}
                onClick={()=>setPlan(reorder(plan,plan.ids.filter(n=>n!==mod)))}><X/></button>
            </div>)}
          </div>
          {catalog.some(m=>!plan.ids.includes(m.id))&&<h4>可添加</h4>}
          <div className="so-available">{catalog.filter(m=>!plan.ids.includes(m.id)).map(m=>
            <button data-testid={"add-mod-"+m.id} key={m.id} onClick={()=>{setPlan(reorder(plan,[...plan.ids,m.id]));select(stepID(m.id,0));}}><Plus/>{m.name}</button>)}</div>
        </section>
        {task && <section className="so-fields">
          <h3>微调步骤 <small>接收人和底线固定</small></h3>
          <select aria-label="选择步骤" data-testid="edit-step" value={task.id} onChange={e=>select(e.target.value)}>
            {tasks.map(t=><option key={t.id} value={t.id}>{t.id} · {t.title}</option>)}
          </select>
          <label>本项目的步骤名<Input data-testid="edit-title" maxLength={40} value={task.title} onChange={e=>setPlan(tune(plan,task,{title:e.target.value}))}/></label>
          <div className="so-bar">
            <label>主责人<select data-testid="edit-owner" value={task.owner} onChange={e=>setPlan(tune(plan,task,{owner:e.target.value as Role}))}>
              {permittedOwner(spec(task.mod).steps[task.index]!).map(r=><option key={r} value={r}>{people[r].name} · {people[r].title}</option>)}
            </select></label>
            <label>预计人时<Input data-testid="edit-hours" type="number" min={1} max={80} value={task.hours||""} onChange={e=>setPlan(tune(plan,task,{hours:Number(e.target.value)}))}/></label>
          </div>
          <label>现场补充<Textarea data-testid="edit-note" placeholder="例如，增加一次夜班替补演练" maxLength={180} value={task.note} onChange={e=>setPlan(tune(plan,task,{note:e.target.value}))}/></label>
          <label className="so-checkbox"><input type="checkbox" data-testid="edit-manual" checked={task.manual} onChange={e=>setPlan(tune(plan,task,{manual:e.target.checked}))}/>此步由人独立完成，关闭 AI 建议</label>
          <p className="so-fixed">由{people[task.reviewer].name}按原标准接收。{task.gate}。现场补充不能扩大已有权限。</p>
        </section>}
      </div>
      {project.prior && <p>本项目可核验的前置材料　{project.prior}</p>}
      {errors.length>0?<div className="so-warning" role="alert" data-testid="sop-errors">{errors.map(e=><p key={e}>{e}</p>)}</div>:<Difference plan={plan} project={project}/>}
      <label>为什么调整<Input data-testid="revision-reason" maxLength={300} value={reason} onChange={e=>explain(e.target.value)} placeholder="说明触发条件、影响和收束方式"/></label>
      <div className="so-bar">
        <Button variant="outline" data-testid="reset-edit" onClick={()=>{setPlan(project.plan);select(current(project)?.id??"01.1");explain("");}}>还原当前版</Button>
        <Button variant="primary" disabled={!isNew||!!errors.length||!reason.trim()} data-testid="review-changes" onClick={()=>preview({plan,reason})}>预览交接影响 <ArrowRight size={15}/></Button>
      </div>
    </div>
  </Modal>;
}
export const verbs={
  stop:"停止试点",propose:"提交给客户业务",adopt:"确认新版流程",reject:"退回流程修订",offer:"交给接收人",receive:"确认接收",return:"退回补充",pause:"暂停演练",resume:"解除演练暂停"
};
export type EventKind=keyof typeof verbs;
export function Confirm({kind,project,close,apply,proposal,back}:{kind:EventKind;project:Case;close:()=>void;apply:(a:Action)=>void;
  proposal?:Proposal;back:()=>void}){
  const [message,edit]=useState("");
  const [ack,check]=useState(false);
  const t=current(project);
  const revising=["propose","adopt","reject"].includes(kind);
  const plan=kind==="propose"?proposal?.plan:revising?project.draft?.plan:undefined;
  const [ref,reference]=useState("");
  const [structured,switchMode]=useState(true);
  const [values,record]=useState<Record<string,string>>({});
  const fields=t?.fields.split("、")??[];
  const body=structured?fields.every(f=>values[f]?.trim())?fields.map(f=>f+"　"+values[f]!.trim()).join(" / "):"":message.trim();
  const msg=kind==="propose"?proposal?.reason??"":kind==="offer"?
    ref.trim()&&body?ref.trim()+" · "+body:"":message;
  const label=kind==="stop"?"停止原因、保留证据与善后人":kind==="receive"?"核验依据和结果":kind==="return"||kind==="reject"?"具体缺口和希望补交的内容":kind==="resume"?"已核实的恢复依据":kind==="pause"?"异常现象与责任人":"决定理由与生效条件";
  return <Modal title={verbs[kind]} description={project.name+" · v"+project.version+" · 页面内模拟。记录对本项目全员可见。禁止填写原件、个人信息和凭据。"} close={close}>
    <div className="so-modal so-confirm" data-testid="sop-confirm">
      {plan && <><Difference project={project} plan={plan}/><p>修订原因　{proposal?.reason??project.draft?.reason}</p></>}
      {!plan && t && <><h3>{t.id}　{t.title}</h3>
        <p>{people[t.owner].name} → {people[t.reviewer].name}　·　{t.output}</p>
        <p>交付字段　{t.fields}</p>
        {project.handoff && <p className="so-fixed">{project.handoff}</p>}
        <p>接收条件　{t.gate}</p></>}
      {kind==="stop"&&<p className="so-warning">结案后将保留历史，后续放行和接管不会启动。新尝试需另立演练项目。</p>}
      {kind==="offer" && t && <>
        <p className="so-fixed">输入核对　{t.input}</p>
        <label>输入依据与本次成果编号、版本<Input data-testid="sop-ref" maxLength={80} value={ref} onChange={e=>reference(e.target.value)} placeholder="例如，依据 REF-04.3，交付蓝图 D-01 v2"/></label>
        <div className="so-modes">
          <Button variant="outline" data-testid="fill-fields" aria-pressed={structured} onClick={()=>switchMode(true)}>按字段填写</Button>
          <Button variant="outline" data-testid="use-existing" aria-pressed={!structured} onClick={()=>switchMode(false)}>已有成果摘要</Button>
        </div>
        {structured?<div className="so-entries">{fields.map((f,i)=><label key={f}>{f}
          <Input data-testid={"out-field-"+i} value={values[f]??""} maxLength={60} onChange={e=>record({...values,[f]:e.target.value})}/>
        </label>)}</div>:<label>摘要需覆盖上方交付字段<Textarea data-testid="sop-message" maxLength={340} value={message} onChange={e=>edit(e.target.value)}/></label>}
        {msg.length>500&&<p role="alert" className="so-warning">交接摘要请缩短至 500 字内。</p>}
      </>}
      {kind!=="propose"&&kind!=="offer"&&<label>{label}<Textarea data-testid="sop-message" maxLength={500} value={message} onChange={e=>edit(e.target.value)}/></label>}
      <label className="so-checkbox"><input type="checkbox" data-testid="sop-ack" checked={ack} onChange={e=>check(e.target.checked)}/>
        {kind==="receive"&&t?.id==="07.3"?"我已确认限定范围继续验证，这不是生产放行。":kind==="receive"?"我已核对本步所需的人员意见、输入、输出及接收条件。":kind==="offer"?"必要输入已核实，摘要可在当前项目内共享。":kind==="adopt"?"已核对人员和返工影响，按此版更新所有参与者视图。":"已了解影响范围。此动作只作用于本页演练。"}</label>
      <div className="so-bar">
        <Button variant="outline" data-testid="sop-cancel" onClick={kind==="propose"?back:close}><CornerDownLeft size={14}/>{kind==="propose"?"继续编辑":"取消"}</Button>
        <Button variant="primary" data-testid="sop-commit" disabled={!ack||!msg.trim()||msg.length>500} onClick={()=>{
          if(kind==="propose" && proposal)apply({kind,plan:proposal.plan,message:msg});
          else if(kind!=="propose")apply({kind,message:msg});
        }}><Check size={15}/>{verbs[kind]}</Button>
      </div>
    </div>
  </Modal>;
}
export function History({project,close}:{project:Case;close:()=>void}){
  return <Modal title="版本与交接记录" description="只保留本次页面内的演练记录。已确认的旧版可导出，未送交的私人内容不会进入记录。" close={close}>
    <div className="so-modal" data-testid="sop-history">
      {project.archive.map(a=><Button key={a.version} variant="outline" data-testid={"old-"+a.version}
        onClick={()=>downloadSop({...project,...a})}>导出 v{a.version} · 已接收 {a.accepted.length} 步</Button>)}
      {project.log.map((entry,i)=><div key={i} className="so-question">
        <span>v{entry.version} · {people[entry.role].name}</span><p>{entry.action}</p></div>)}
      {!project.log.length&&<p>尚未新增交接。预填内容均为演练样例。</p>}
    </div>
  </Modal>;
}
export function Participation({project,role,go,close}:{project:Case;role:Role;go:(id:string)=>void;close:()=>void}){
  const [index,choose]=useState({fde:5,business:1,advisor:6,it:7,ops:4}[role]);
  const me=mandates[index]!;
  return <Modal title="参与指南" description="选择你的职责，找到本项目需要你参加的讨论。查看其他视角不会授予操作权限。" close={close}>
    <div className="so-modal" data-testid="mandates">
      <select data-testid="choose-mandate" value={index} onChange={e=>choose(+e.target.value)} aria-label="选择利益相关者">
        {mandates.map((p,i)=><option key={i} value={i}>{p.role} · {p.topic}</option>)}
      </select>
      <div className="so-revision" data-testid="rights">
        <p><b>请带来</b>{me.bring}</p><p><b>可参与</b>{me.can}</p>
        <p><b>不越界</b>{me.cannot}</p><p><b>有异议</b>{me.escalate}</p>
      </div>
      <h3>各阶段值得你追问的一件事</h3>
      {project.plan.ids.map(n=>{
        const q=rounds[n-1]!.qs[index]!;
        const id=stepID(n,q.step-1);
        const step=list(project.plan).find(s=>s.id===id)!;
        return <button data-testid={"jump-mandate-"+n} className="so-visit" key={n} onClick={()=>go(id)}>
          <span>{id}　{step.title} · 与{people[step.owner].name}核对</span>
          <strong>{q.ask}</strong><p>{q.answer}</p><ArrowRight size={16}/>
        </button>;
      })}
    </div>
  </Modal>;
}
export function NewExercise({create,close,names}:{create:(name:string,n:number)=>void;close:()=>void;names:string[]}){
  const [name,title]=useState("");
  const [recipe,choose]=useState(0);
  const duplicate=names.includes(name.trim());
  return <Modal title="新建 SOP 演练项目" description="只复制一份空白流程，不继承任何客户证据、授权或回执。本页内可切换演练，刷新后重置。" close={close}>
    <div className="so-modal">
      <label>演练项目名称<Input data-testid="exercise-title" maxLength={36} value={name} onChange={e=>title(e.target.value)}/></label>
      <label>从一套流程开始<select data-testid="exercise-recipe" value={recipe} onChange={e=>choose(+e.target.value)}>
        {recipes.slice(0,3).map((r,i)=><option key={i} value={i}>{r.name} · {r.goal}</option>)}
      </select></label>
      <p className="so-fixed">已有放行包的接管流程请在「维修知识检索」里查看，空白项目不能直接继承。</p>
      {duplicate&&<p role="alert">请使用不同的项目名称。</p>}
      <Button variant="primary" data-testid="create-exercise" disabled={!name.trim()||duplicate} onClick={()=>create(name.trim(),recipe)}>创建演练</Button>
    </div>
  </Modal>;
}
