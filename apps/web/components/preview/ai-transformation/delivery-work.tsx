import { fileFor } from "./sector-catalog";
import type { Dossier } from "./sector-material";
import { useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronRight, CircleCheck, CornerDownRight, Download, FileText, Info, LockKeyhole, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Face } from "./pair-graph";
import { Modal } from "./parts";
import { people } from "./model";
import { spec } from "./sop-catalog";
import { gateText, lodging, primary, route, titleFor, type Brief, type Member, type Work } from "./delivery-pack";
import { after, demoRule, linkInputs, mine, nextStep, outside, serial, type Command, type Delivery } from "./delivery-model";

export function download(name:string,body:string){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([body],{type:name.endsWith(".json")?"application/json":"text/markdown;charset=utf-8"}));
  link.download=name;
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),1500);
}
export function Portrait({b,id}:{b:Brief;id:Member}){
  return primary(id)?<Face role={id}/>:<span className="hx-initial" aria-hidden="true">{titleFor(b,id).slice(0,1)}</span>;
}
export function Subject({b,id}:{b:Brief;id:Member}){
  return <span className="hx-inline"><Portrait b={b} id={id}/><span>{titleFor(b,id)}{primary(id)&&<small>　{people[id].name}</small>}</span></span>;
}
export function CardLabel({children}:{children:ReactNode}){
  return <div className="hx-eyebrow">{children}</div>;
}
export type Focus={d:Delivery;w:Work;who:Member;look:(i:string)=>void;as:(m:Member)=>void};
export function HistoryList({d,id}:{d:Delivery;id:string}){
  const rows=d.trail.filter(r=>r.id===id);
  return <div className="hx-events" data-testid="hx-events">
    {rows.length===0?<p>尚无交接记录。预览其他步骤不会产生回执。</p>:rows.slice().reverse().map((r,k)=>
      <div key={k}><b>r{r.seq}　{titleFor(d.brief,r.actor)} · {r.kind}</b><p>{r.body}</p></div>)}
  </div>;
}
function HotelEvidence(){
  const [issue,set]=useState(true);
  return <div className="hx-ticket" data-testid="hx-evidence">
    <div className="hx-split"><b>{issue?"H17 · 权益冲突":"H18 · 普通申请"}</b>
      <button data-testid="hx-swap" onClick={()=>set(!issue)}><RotateCcw/>{issue?"对照普通单":"回到冲突单"}</button></div>
    <div className="hx-pair"><div><small>预订渠道　/　P7</small><strong>{issue?"16:00":"14:00"}</strong><span>会员条款最晚退房</span></div>
      <div><small>当日房态　/　R3</small><strong>14:00</strong><span>本店可安排到</span></div></div>
    <p>{issue?"先问前台，如果经理正在巡楼，谁来判断？谁在五分钟内给客人回电？":"条款与房态一致，前台核实后按原流程处理。不要把所有申请都转给经理。"}</p>
  </div>;
}
function FieldEvidence({file}:{file:Dossier}){
  const [issue,set]=useState(true);
  const [title,a,b,question,normal]=file.focus;
  return <div className="hx-ticket" data-testid="hx-evidence">
    <div className="hx-split"><b>{file.code} · {issue?title:"普通情境"}</b>
      <button data-testid="hx-swap" onClick={()=>set(!issue)}><RotateCcw/>{issue?"对照普通情境":"重看冲突"}</button></div>
    {issue&&<div className="hx-pair"><div><strong>{a}</strong></div><div><strong>{b}</strong></div></div>}
    <p>{issue?question:normal}</p>
  </div>;
}
export function Scene(f:Focus){
  const {d,w,who,look,as}=f,b=d.brief;
  const [tab,swap]=useState(0);
  const [showAI,reveal]=useState(false);
  function findAi(){swap(0);requestAnimationFrame(()=>document.getElementById("hx-machine")?.scrollIntoView({block:"center"}))}
  const stage=spec(w.mod);
  const file=fileFor(b.sector);
  const focus=b.sector===lodging&&w.id==="05.1";
  return <section className="hx-main" data-testid="hx-scene">
    <div className="hx-split"><CardLabel>{w.id}　/　{stage.name}　·　{w.hours} 人时</CardLabel>
      <span className="hx-sub">{w.custom?"行业定制":"通用流程"}{w.addition?" ＋ 本项目":""}</span></div>
    <h1>{w.title}</h1>
    <div className="hx-result">交付 <b>{w.output}</b>　<span>由{titleFor(b,w.reviewer)}验收</span></div>
    <div className="hx-path" data-testid="hx-route">
      {([w.witness,w.owner,"ai",w.reviewer] as const).map((id,i)=>
        <button key={id} disabled={id!=="ai"&&outside(d,id)} aria-pressed={id===who} data-testid={"hx-path-"+i} onClick={()=>id==="ai"?findAi():as(id)}>
          {id==="ai"?<span className="hx-aiicon"><Sparkles/></span>:<Portrait b={b} id={id}/>}
          <small>{["提供现场依据","组织交付",w.manual?"人工处理":"辅助主责","独立验收"][i]}</small>
          <b>{id==="ai"?(w.manual?"AI 已关闭":"AI 搭档"):titleFor(b,id)}</b>
        </button>)}
    </div>
    <div className="hx-tabs" role="group" aria-label="查看步骤">
      {["如何协作","输入与验收","方法与画布","交接记录"].map((l,i)=><button key={l} data-testid={"hx-tab-"+i} aria-pressed={tab===i} onClick={()=>swap(i)}>{l}</button>)}
    </div>
    {tab===0?<div className="hx-body">
      {focus?<HotelEvidence/>:file&&w.id==="05.1"?<FieldEvidence file={file}/>:<div className="hx-source"><FileText/><div><small>本步输入</small><b>{w.source}</b></div></div>}
      <div className="hx-line"><Portrait b={b} id={w.witness}/><div><h3>{titleFor(b,w.witness)} · 先说事实</h3><p>{w.act}</p></div></div>
      <div className="hx-line"><Portrait b={b} id={w.owner}/><div><h3>{titleFor(b,w.owner)} · 主责</h3><p>{w.method}</p></div></div>
      <div id="hx-machine" className="hx-line hx-machine" data-testid="hx-ai"><span className="hx-aiicon"><Sparkles/></span>
        <div><h3>{w.manual?"本步由人完成":"AI 搭档 · 人工采纳"}</h3><p>{w.assist}</p>
        <small>{w.limit}</small>
        {!w.manual&&<button data-testid="hx-counter" onClick={()=>reveal(!showAI)}>{showAI?"收起反例":"看一个不合格的例子"}<ChevronRight/></button>}
        {showAI&&!w.manual&&<p className="hx-alert">遇到「{w.failure}」时，{w.rework}。仅为演练提示。</p>}</div>
      </div>
      <div className="hx-line"><Portrait b={b} id={w.reviewer}/><div><h3>{titleFor(b,w.reviewer)} · 独立验收</h3><p>{w.check}</p>{w.addition&&<p>另须　{w.addition}</p>}</div></div>
    </div>:tab===1?<div className="hx-body" data-testid="hx-contract">
      <h3>从这些材料开始</h3><p>{w.input}</p><p>{w.source}</p>
      {linkInputs(d,w).map(s=><button className="hx-link" key={s} data-testid={"hx-ref-"+s.slice(0,4)} onClick={()=>look(s.slice(0,4))}><CornerDownRight/>{s}</button>)}
      <h3>交付《{w.output}》</h3><p>{w.fields}</p>
      <h3>验收依据</h3><p>{gateText(w)}</p>
      <h3>不通过怎么办</h3><p>{w.failure}。{w.rework}</p>
      <p className="hx-alert">公开的是步骤、分工、交付标准与获准摘要。真实原件由资料持有人控制。</p>
    </div>:tab===2?<div className="hx-body" data-testid="hx-board">
      <h3>{stage.activity.tool}</h3><p>{stage.activity.ask}</p>
      {stage.activity.agenda.map((v,i)=><p key={i}>{v}</p>)}
      <div className="hx-source"><FileText/><div><small>可选画布 · {stage.board.method}</small><b>{stage.board.name}</b></div></div>
      <p>{stage.board.when}</p>{stage.board.cells.map(([label,ask])=><p key={label}><b>{label}</b>　{ask}</p>)}
      <Button variant="outline" data-testid="hx-sheet" onClick={()=>download(w.id+"-"+stage.board.name+".md",["# "+stage.board.name,w.title,w.source,...stage.board.cells.map(([l,q])=>"## "+l+"\n"+q+"\n\n记录 ____ 依据 ____"),"异议 ____ 负责人 ____ 下次核对 ____"].join("\n\n"))}><Download/>下载本步画布</Button>
    </div>:<div className="hx-body"><HistoryList d={d} id={w.id}/></div>}
  </section>;
}

type Draft={note:string;proof:string};
export function ActionBox(f:Focus&{draft:Draft;save:(x:Draft)=>void;send:(x:Command)=>void;goMine:()=>void}){
  const {d,w,who,look,as,draft,send,save}=f,b=d.brief;
  const [review,setReview]=useState<Command["kind"]>();
  const [checked,verify]=useState(false);
  const [remark,comment]=useState("");
  const [failure,mark]=useState(false);
  const [assist,ask]=useState<"preview"|"accepted"|"rejected">();
  const [local,assure]=useState(false);
  const teamNote=b.sector===lodging&&w.id==="05.1"?"渠道 P7 与当日 R3 冲突。请先告知住客仍需核实，由当班人员确认并约定下次联系。":"核对 "+w.add+"。请排除「"+w.failure+"」。";
  const assisted="建议核对　"+teamNote;
  const step=nextStep(d),active=step?.id===w.id,pending=!!d.data.handoff,role=mine(w,who);
  const other=pending?w.reviewer:w.owner;
  const next=route(b).slice(progressIndex(d,w)+1).find(x=>mine(x,who)!=="知会");
  const writing=active&&!pending&&(who===w.owner||who===w.witness);
  const action=who===w.witness?"consult":"offer";
  const seq=serial(d,w.id);
  const canCheck=active&&pending&&who===w.reviewer;
  const history=d.trail.filter(e=>e.id===w.id&&e.kind==="补充");
  const done=d.data.accepted.find(a=>a.task.id===w.id);
  const bad=review==="return";
  const defaults=bad?w.failure:review==="stop"?"证据不足，维持人工服务，停止后续放行。":demoRule(b,w);
  return <aside className="hx-side" id="hx-own" data-testid="hx-action">
    <CardLabel>我在这一步　/　{role}</CardLabel>
    <h2><Subject b={b} id={who}/></h2>
    <p>{role==="主责"?"整理"+w.output+"，引用现场依据，交给"+titleFor(b,w.reviewer)+"。":role==="验收"?"独立核对，接受本版或写明退回原因。":role==="协作"?w.act:"本步接收进展，无需签认。"}</p>
    <button className="hx-link" data-testid="hx-personal" onClick={f.goMine}>{next?"下次参与 "+next.id+" · "+next.title:"查看我参与的步骤"}<ChevronRight/></button>
    <div className="hx-rule"/>
    {!active?<><h3>{d.data.stopped?"试点已停止":done?"本步已验收":"尚未轮到这一步"}</h3>
      {done?<p>{done.receipt}</p>:<p>{step?"待完成 "+step.id+"。可以提前查看输入与分工。":after(d)}</p>}
      {step&&<Button variant="outline" data-testid="hx-current" onClick={()=>look(step.id)}>回到 {step.id}<ArrowRight/></Button>}
    </>:<>
      <div className="hx-split"><h3>{pending?"等待验收":d.data.returned?"已退回，待修订":"准备交付"}</h3><span className="hx-sub">{w.id}　r{seq}</span></div>
      {d.data.returned&&<p className="hx-alert" data-testid="hx-returned">{d.data.returned}</p>}
      {history.length>0&&<p className="hx-note">{titleFor(b,w.witness)}　{history.at(-1)?.body}</p>}
      {pending&&<div className="hx-proof" data-testid="hx-proof"><b>{w.output}</b><p>{d.data.handoff}</p></div>}
      {writing&&<div className="hx-form">
        <label>{who===w.owner?w.output:"现场补充"}<Textarea rows={4} data-testid="hx-note" maxLength={320} placeholder={who===w.owner?w.add:w.act} value={draft.note} onChange={e=>save({...draft,note:e.target.value})}/></label>
        {who===w.owner&&<label>依据编号<Input data-testid="hx-source" value={draft.proof} maxLength={64} placeholder="仅填已获准的材料编号" onChange={e=>save({...draft,proof:e.target.value})}/></label>}
        {who===w.owner&&!w.manual&&<button data-testid="hx-ask" className="hx-link" onClick={()=>ask("preview")}><Sparkles/>请 AI 提出核对项</button>}
        {assist==="preview"&&<div className="hx-helper"><small>示例建议 · 依据 {w.reference}</small><p>{teamNote}</p>
          <div className="hx-inline"><button className="hx-link" data-testid="hx-adopt" disabled={draft.note.includes(assisted)||draft.note.length+assisted.length>=320} onClick={()=>{save({...draft,note:[draft.note,assisted].filter(Boolean).join("\n")});ask("accepted")}}>追加到私稿</button>
          <button data-testid="hx-decline" onClick={()=>ask("rejected")}>不采纳</button></div></div>}
        {assist==="accepted"&&<small>已追加建议，提交前须补齐事实与依据。</small>}
        {assist==="rejected"&&<small>未采纳。保留你的原稿。</small>}
        {!draft.note&&!draft.proof&&(w.sample||who===w.witness)&&<button className="hx-link" data-testid="hx-fill" onClick={()=>save({note:who===w.owner?w.sample:w.act,proof:w.reference})}>填入演练示例</button>}
        <Button variant="primary" data-testid="hx-submit" disabled={!draft.note.trim()||draft.note.trim()===assisted||(who===w.owner&&!draft.proof.trim())} onClick={()=>setReview(action)}>{who===w.owner?"交给"+titleFor(b,w.reviewer):"提交现场补充"}<ArrowRight/></Button>
      </div>}
      {canCheck?<div className="hx-form">
        <p data-testid="hx-review-gate">{gateText(w)}</p>
        <button className="hx-challenge" data-testid="hx-challenge" aria-pressed={failure} onClick={()=>mark(!failure)}>{failure?"恢复正常样例":"试一个反例"}</button>
        {failure&&<p className="hx-alert">{w.failure}。请退回，补齐后复验。</p>}
        <Button variant="primary" disabled={failure} data-testid="hx-accept" onClick={()=>setReview("receive")}><Check/>验收这一版</Button>
        <Button variant="outline" data-testid="hx-reject" onClick={()=>setReview("return")}><RotateCcw/>退回修订</Button>
        {w.id==="07.3"&&<Button variant="outline" data-testid="hx-stop" onClick={()=>setReview("stop")}>停止试点</Button>}
      </div>:who!==other&&<Button variant="outline" data-testid="hx-switch-next" onClick={()=>as(other)}>切换为{titleFor(b,other)}<ArrowRight/></Button>}
    </>}
    <div className="hx-rule"/>
    <h3><CircleCheck/>验收要看什么</h3><p>{w.check}</p>{w.addition&&<p>{w.addition}</p>}
    <small><LockKeyhole/>仅模拟该身份的工作。刷新前请导出。</small>
    {review&&<Modal title={review==="consult"?"将补充交给主责人":review==="offer"?"确认提交给"+titleFor(b,w.reviewer):bad?"退回并保留原版":review==="stop"?"终止本次试点":"确认独立验收 "+w.id+" · r"+seq}
      description={review==="stop"?"终止后当前项目无法继续放行。仅影响本次演练。":bad?"原稿与异议留在交接簿。下一版须重新提交。":writing?"提交后团队可以查阅摘要。不得输入个人资料或凭据。":w.id==="09.1"?"接收后模拟撤销 FDE 与顾问访问，余下工作仅客户团队可做。":"只影响本项目本版，不会对外发送消息或修改客户系统。"}
      close={()=>{setReview(undefined);verify(false);assure(false);comment("")}}>
      {writing?<p>{draft.proof}　{draft.note}</p>:<>
        <Textarea data-testid="hx-reason" aria-label="复核记录" maxLength={320} value={remark} placeholder={defaults} onChange={e=>comment(e.target.value)}/>
        <Button variant="outline" data-testid="hx-reason-sample" onClick={()=>comment(defaults)}>使用模拟{bad?"退回原因":"复核记录"}</Button>
        {review==="receive"&&<Button variant="outline" className="hx-agree" data-testid="hx-checked" aria-pressed={checked} onClick={()=>verify(!checked)}>{checked?<Check/>:<Info/>}我已核对　{demoRule(b,w)}</Button>}
        {review==="receive"&&w.addition&&<Button variant="outline" className="hx-agree" data-testid="hx-local-check" aria-pressed={local} onClick={()=>assure(!local)}>{local?<Check/>:<Info/>}另已核对　{w.addition}</Button>}
      </>}
      <Button variant="primary" data-testid="hx-confirm" disabled={!writing&&!remark.trim()||review==="receive"&&(!checked||failure||!!w.addition&&!local)}
        onClick={()=>{send({kind:review,id:w.id,seq,message:writing?draft.note:remark,local,checked,proof:draft.proof});setReview(undefined)}}>确认{bad?"退回":review==="stop"?"停止":writing?"提交":"验收"}</Button>
    </Modal>}
  </aside>;
}
function progressIndex(d:Delivery,w:Work){return route(d.brief).findIndex(x=>x.id===w.id)}
