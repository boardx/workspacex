import { useRef, useState } from "react";
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, BookOpen, Boxes, Building2, ChartNoAxesCombined,
  Check, ChevronRight, Coffee, FlaskConical, GraduationCap, Hotel, Library, Monitor, PackageOpen, Plus,
  ScanSearch, Shirt, Sparkles, Ticket, UsersRound
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "./parts";
import { people, type Role } from "./model";
import { code, spec, stepID } from "./sop-catalog";
import { canEdit, industryCase, type Case } from "./sop-model";
import { deliverables, functions, industries, type Industry } from "./industry-catalog";
import {
  exportRound, floorFor, judge, keyFor, observation, pathFor, revise, ruleFor, scenario, tasksFor, type Journal, type Run
} from "./industry-model";
import "./industry.css";

const marks=[Coffee,Shirt,Boxes,PackageOpen,Hotel,Monitor,GraduationCap,Ticket,Building2,BookOpen];
const tabs=["岗位质询","步骤交接","迭代轨迹","全程交付"] as const;
type Props={
  journal:Journal; record:(s:Journal)=>void; role:Role; projectNames:string[];
  create:(project:Case,focus:string)=>void;
};
type Panel="compare"|"create"|"export";
function saveNotes(s:Journal,all:boolean){
  const text=all?industries.map((_,i)=>exportRound(s,i+1)).join("\n\n---\n\n"):exportRound(s,s.round);
  const a=document.createElement("a");
  a.download="行业推演-"+(all?"十轮":industries[s.round-1]!.sector)+".md";
  a.href=URL.createObjectURL(new Blob([text],{type:"text/markdown;charset=utf-8"}));
  a.click();
  window.setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function Simulator({n,c,run,set}:{n:number;c:Industry;run:Run;set:(v:Run)=>void}){
  const t=c.trial;
  const result=judge(c,run);
  const start=floorFor(n);
  const mark=(t.threshold-start)*100/(t.max-start);
  return <aside className="ix-box ix-simulator" data-testid="industry-run">
    <h2><FlaskConical/>试一组数据</h2>
    <p className="ix-muted">示例阈值 · 请与客户重新约定</p>
    <div className="ix-presets">
      {(["反例","达标","缺证"] as const).map((v,i)=>{
        const preset=scenario(c,v);
        return <button key={v} data-testid={"trial-"+i} aria-pressed={preset.value===run.value&&preset.evidence===run.evidence}
          onClick={()=>set(preset)}>{v}</button>;
      })}
    </div>
    <label className="ix-metric" htmlFor="ix-value">{t.measure}</label>
    <div className="ix-between"><strong data-testid="trial-number">{run.value}<small>{t.unit}</small></strong>
      <span>条件 {ruleFor(c)}</span></div>
    <div className="ix-dial">
      <i aria-hidden style={{left:"clamp(2%, "+mark+"%, 98%)"}}/>
      <input id="ix-value" data-testid="trial-value" type="range" min={start} max={t.max} step={1} value={run.value}
        onChange={e=>set({...run,value:Number(e.target.value)})}/>
    </div>
    <div className="ix-extents"><span>{start}</span><span>{t.max}</span></div>
    <label className="ix-condition"><input data-testid="trial-evidence" type="checkbox"
      checked={run.evidence} onChange={e=>set({...run,evidence:e.target.checked})}/>{t.proof}</label>
    <div className={"ix-result ix-"+result.kind} data-testid="trial-result" role="status">
      <b>{result.status}</b><p>{result.detail}</p>
    </div>
    <div className="ix-limits"><h3><Sparkles/>本轮 AI 可协助</h3><p>{c.ai}</p>
      <h3>AI 不得执行</h3><p>{c.limit}</p></div>
    <p className="ix-muted">推演只提供建议，不会更改项目进度。</p>
  </aside>;
}

function Evolution({n,jump}:{n:number;jump:(i:number)=>void}){
  const c=industries[n-1]!;
  return <div className="ix-section ix-evolution" data-testid="industry-revision">
    <h3>{n===1?"起点假设":"上一轮还解决不了什么"}</h3><p>{c.before}</p>
    <h3>纳入通用 SOP</h3><p>{c.revision}</p>
    <h3>仅在本案例中约定</h3><p>{c.local}</p>
    <div className="ix-review"><b>回查 {c.revisit}</b><p>{c.retest}</p>
      {n>1&&<button className="ix-link" data-testid="revisit" onClick={()=>jump(parseInt(c.revisit,10))}>
        打开关联轮次 <ArrowUpRight/></button>}
    </div>
    <h3>十轮修订记录</h3>
    {industries.map((item,i)=><button className="ix-log" data-testid={"revision-"+(i+1)} key={i}
      aria-current={n===i+1?"step":undefined} onClick={()=>jump(i+1)}>
      <b>{code(i+1)}　{spec(i+1).name}</b><span>{item.revision}</span><ChevronRight/></button>)}
  </div>;
}

function Handoffs({n,select}:{n:number;select:(i:number)=>void}){
  const c=industries[n-1]!;
  return <div className="ix-section" data-testid="industry-steps">
    {tasksFor(n).map((t,i)=><section className="ix-step" key={t.id} data-testid={"industry-step-"+i}>
      <h3><span>{t.id}</span>{t.title}</h3>
      <div className="ix-roles">{people[t.owner].title} 主责 <ArrowRight/> {people[t.reviewer].title} 独立接收</div>
      <dl>
        <dt>输入</dt><dd>{t.input}</dd><dt>操作</dt><dd>{t.method}</dd>
        <dt>交付</dt><dd>《{t.output}》{spec(n).steps[i]!.fields}、<mark>{c.steps[i]!.add}</mark></dd>
        <dt>接收</dt><dd>{t.gate}</dd><dt>退回</dt><dd>{t.rework}</dd>
      </dl>
      <div className="ix-stakeholders">{c.qs.map((q,j)=>q.slot===i+1?
        <button key={j} className="ix-link" data-testid={"ask-role-"+j} onClick={()=>select(j)}>{q.role}<ArrowUpRight/></button>:null)}</div>
    </section>)}
  </div>;
}

function Inquiry({journal:s,record,details}:{journal:Journal;record:Props["record"];details:()=>void}){
  const [silent,hide]=useState(false);
  const {round:n,voice:i}=s;
  const c=industries[n-1]!,q=c.qs[i]!,entry=observation(s,n,i);
  const linked=tasksFor(n)[q.slot-1]!;
  const answered=c.qs.filter((_,j)=>observation(s,n,j).status==="已核对").length;
  return <div className="ix-section ix-inquiry" data-testid="industry-inquiry">
    <div className="ix-compact"><span><UsersRound/>换个岗位看问题</span>
      <label><input type="checkbox" data-testid="industry-hide" checked={silent} onChange={e=>hide(e.target.checked)}/>先隐藏建议</label></div>
    <div className="ix-voices">
      {c.qs.map((a,j)=><button key={j} data-testid={"industry-role-"+j} aria-pressed={i===j} onClick={()=>record({...s,voice:j})}>
        {a.role}{observation(s,n,j).status==="已核对"?<Check/>:observation(s,n,j).status==="待补证"?<span> · 补证</span>:null}
      </button>)}
    </div>
    <div className="ix-focus" data-testid="industry-question">
      <div className="ix-compact"><span>{keyFor(n,i)}　{q.role}</span>
        <button className="ix-link" data-testid="industry-linked" onClick={details}>{linked.id} {linked.output} <ArrowUpRight/></button></div>
      <h2>{q.ask}</h2>
      {!silent&&<dl data-testid="industry-answer">
        <dt>改法</dt><dd>{q.fix}</dd><dt>复验</dt><dd>{q.test}</dd>
      </dl>}
    </div>
    <label className="ix-remark">现场记录 <small>全员可见的模拟摘要 · 不填客户原件</small>
      <Textarea data-testid="industry-note" maxLength={300} value={entry.remark} placeholder="依据编号、分歧、跟进人和复查日"
        onChange={e=>record(revise(s,{remark:e.target.value}))}/></label>
    <div className="ix-compact ix-foot">
      <select data-testid="industry-status" aria-label="当前质询状态" value={entry.status}
        onChange={e=>record(revise(s,{status:e.target.value==="已核对"?"已核对":e.target.value==="待补证"?"待补证":"未核验"}))}>
        <option>未核验</option><option disabled={!entry.remark.trim()}>待补证</option>
        <option disabled={!entry.remark.trim()}>已核对</option>
      </select>
      <small data-testid="industry-progress">已核对 {answered} / 10</small>
      <button className="ix-link" data-testid="next-question" onClick={()=>record({...s,voice:(i+1)%10})}>
        {i===9?"回到首问":"下一问"} <ArrowRight/></button>
    </div>
    <p className="ix-muted">先写依据再选状态，改动记录后需重新核对。</p>
  </div>;
}

export function IndustryRoom({role,journal:s,record,projectNames,create}:Props){
  const [tab,show]=useState<number>(0);
  const rail=useRef<HTMLElement>(null);
  const [popup,open]=useState<Panel|null>(null);
  const [name,edit]=useState("");
  const n=s.round,c=industries[n-1]!,run=s.runs[n]??scenario(c,"反例");
  const jump=(round:number)=>{record({...s,round});open(null);window.scrollTo(0,0);
    const target=rail.current?.querySelectorAll("button")[round-1];
    if(target?.parentElement && target.parentElement.scrollWidth>target.parentElement.clientWidth)
      target.parentElement.scrollLeft=target.offsetLeft-target.parentElement.offsetLeft-8;
  };
  const close=()=>open(null);
  const duplicate=projectNames.includes(name.trim());
  function chooseName(){
    const base=c.company+" · "+spec(n).name;
    let next=base,attempt=1;
    while(projectNames.includes(next))next=base+" "+(++attempt);
    edit(next);open("create");
  }
  return <div className="ix-room" data-testid="industry-room">
    <div className="ix-heading">
      <div><h1>行业推演</h1><p className="ix-muted">10 家模拟企业 · 100 个岗位问题 · 刷新前请导出</p></div>
      <div className="ix-actions">
        <Button asChild variant="outline"><a href="?view=delivery" target="_blank" rel="noreferrer" data-testid="industry-delivery"><Hotel/>酒店全程</a></Button>
        <Button variant="outline" data-testid="industry-compare" onClick={()=>open("compare")}><ChartNoAxesCombined/>同职能对照</Button>
        <Button variant="outline" data-testid="industry-export" onClick={()=>open("export")}><ArrowDownToLine/>导出</Button>
        {canEdit(role)&&<Button variant="primary" data-testid="industry-create" onClick={chooseName}><Plus/>新建行业 SOP</Button>}
      </div>
    </div>
    <div className="ix-layout">
      <nav ref={rail} className="ix-box ix-map" aria-label="行业与阶段" data-testid="industry-rail">
        <h2><Library/>十轮案例</h2>
        {industries.map((a,i)=>{
          const Icon=marks[i]!;
          return <button key={i} data-testid={"industry-"+(i+1)} aria-current={n===i+1?"step":undefined} onClick={()=>jump(i+1)}>
            <Icon/><span><b>{a.sector}</b><small>{code(i+1)}　{spec(i+1).name}</small></span><ChevronRight/>
          </button>;
        })}
      </nav>
      <div className="ix-box ix-core">
        <div className="ix-intro" data-testid="industry-scene">
          <div className="ix-tags"><b>{code(n)}　{spec(n).name}</b><span>{c.company}　/　{c.stage}</span></div>
          <h2>{c.issue}</h2><p>{c.scene}</p>
          <div className="ix-readiness"><ScanSearch/>{c.readiness}</div>
        </div>
        <div className="ix-tabs">{tabs.map((label,i)=><button key={label} data-testid={"industry-tab-"+i}
          aria-pressed={tab===i} onClick={()=>show(i)}>{label}<small>{[10,3,10,10][i]}</small></button>)}</div>
        {tab===0?<Inquiry journal={s} record={record} details={()=>show(1)}/>:
          tab===1?<Handoffs n={n} select={i=>{record({...s,voice:i});show(0);}}/>:
          tab===2?<Evolution n={n} jump={jump}/>:
          <div className="ix-section" data-testid="industry-deliveries">
            <h3>{c.company} · 全程可选交付</h3>
            <p className="ix-muted">本轮深化第 {code(n)} 阶段。其余是可选成果，创建演练时按本轮起点组合。</p>
            {deliverables[n-1]!.map((label,j)=><div className={"ix-delivery"+(j+1===n?" ix-here":"")} key={j} data-testid={"delivery-"+(j+1)}>
              <span>{code(j+1)}　{spec(j+1).name}</span><b>{label}</b>
              {j+1===n&&<button className="ix-link" data-testid="focus-steps" onClick={()=>show(1)}>看交接<ArrowRight/></button>}
            </div>)}
          </div>}
      </div>
      <Simulator n={n} c={c} run={run} set={v=>record({...s,runs:{...s.runs,[n]:v}})}/>
    </div>
    <div className="ix-bottom"><span>保留当前职能切换行业。查阅问题不授予签认权。</span>
      <button data-testid="industry-next" className="ix-link" onClick={()=>jump(n===10?1:n+1)}>
        {n===10?"带着复盘回到委托":"下一轮 · "+industries[n]!.sector}<ArrowRight/></button></div>
    {popup==="compare"?<Modal title="同一职能在十个行业怎么做" description="按职能对照，各公司的实际岗位与授权分别定义。" close={close}>
      <div className="ix-compare" data-testid="compare-panel">
        <select data-testid="compare-family" aria-label="对照职能" value={s.voice} onChange={e=>record({...s,voice:+e.target.value})}>
          {functions.map((f,i)=><option key={f} value={i}>{f}</option>)}
        </select>
        {industries.map((a,j)=>{
          const q=a.qs[s.voice]!;
          return <button key={j} data-testid={"compare-"+(j+1)} onClick={()=>{show(0);jump(j+1);}}>
            <small>{stepID(j+1,q.slot-1)}　{a.sector} · {q.role}</small><b>{q.ask}</b><span>{q.fix}</span></button>;
        })}
      </div></Modal>:popup==="create"&&canEdit(role)?<Modal title="新建行业 SOP 演练" description="从第 01 步开始。只复制方法与本轮三个步骤的行业要求，不带入回答、数据、授权或接收记录。" close={close}>
        <div className="ix-start">
          <label>演练项目名<Input data-testid="industry-name" value={name} maxLength={42} onChange={e=>edit(e.target.value)}/></label>
          {duplicate&&<p role="alert">已存在同名演练，请换一个名称。</p>}
          <b>建议路径</b><p data-testid="industry-route">{pathFor(n)}</p><p>{c.local}</p>
          <p>打开后先定位行业步骤供查阅。前序未接收时不可提交。可在“组合 SOP”调整路径。</p>
          <Button variant="primary" data-testid="industry-confirm" disabled={duplicate||!name.trim()} onClick={()=>create(industryCase(n,name.trim()),stepID(n,0))}>建立空白演练 <ArrowRight size={15}/></Button>
        </div></Modal>:popup==="export"?<Modal title="导出行业工作坊" description="包含模拟案例、岗位问答、步骤定义、推演结果及本页填写的记录。确认摘要可分享后下载。不会发送或签认。" close={close}>
          <div className="ix-actions"><Button data-testid="export-industry" variant="primary" onClick={()=>{saveNotes(s,false);close();}}>本行业 · 10 问</Button>
            <Button data-testid="export-industries" variant="outline" onClick={()=>{saveNotes(s,true);close();}}>全部 · 100 问</Button></div>
        </Modal>:null}
  </div>;
}
