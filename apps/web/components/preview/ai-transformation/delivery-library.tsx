import { useState } from "react";
import { BookOpen, Check, ChevronRight, CircleAlert, Download, Hotel, Plus, Sparkles, Square, SquareCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { fileFor,sectorChoices,sectorTitle } from "./sector-catalog";
import { industries } from "./industry-catalog";
import { Modal } from "./parts";
import { catalog, code, spec } from "./sop-catalog";
import { baseChoices, blueprint, invalid, lodging, packVersion, phaseOutput, route, titleFor, type Brief, type Member } from "./delivery-pack";
import { CardLabel, download } from "./delivery-work";

type Props={who:Member;b:Brief;names:string[];edit:(b:Brief)=>void;create:()=>void;switchFde:()=>void};
function invert(list:number[],id:number){
  return list.includes(id)?list.filter(n=>n!==id):[...list,id].sort((a,b)=>a-b);
}
export function Library({who,b,names,edit,create,switchFde}:Props){
  const [n,select]=useState(b.sector>10?5:b.sector||1);
  const [confirm,ask]=useState(false);
  const m=spec(n),added=b.ids.includes(n);
  const errs=invalid(b,names),selected=industries[b.sector-1];
  const all=route({...b,ids:[n]});
  const team=route(b);
  const manual=b.manual.includes(n);
  function setSector(next:number){
    select(next>10?5:next||1);
    edit({...b,sector:next,name:"",site:"",extra:{},manual:[]});
  }
  return <div className="hx-library" data-testid="hx-library">
    <div className="hx-split hx-title"><div><CardLabel>方法库 v{packVersion}　/　创建副本</CardLabel><h1>组合项目 SOP</h1></div>
    <Button variant="outline" disabled={!!errs.length} data-testid="hx-method-export" onClick={()=>download("流程模板.json",JSON.stringify(blueprint(b),null,2))}><Download/>导出空白模板</Button></div>
    <div className="hx-recipes">{baseChoices.map((p,k)=><button data-testid={"hx-recipe-"+k} key={p.name} aria-pressed={b.ids.join()===p.ids.join()}
      onClick={()=>{edit({...b,ids:[...p.ids]});select(p.ids.includes(n)?n:p.ids[0]!)}}><b>{p.name}</b><small>{p.ids.length} 个模块 · {p.stop}</small></button>)}</div>
    <div className="hx-grid">
      <section className="hx-pick"><h2><BookOpen/>通用流程</h2><p>勾选加入，点名称查看三步。</p>
        {catalog.map(g=><div key={g.id} className="hx-mod" data-sel={g.id===n}>
          <button data-testid={"hx-toggle-"+g.id} aria-label={"选用"+g.name} aria-pressed={b.ids.includes(g.id)} onClick={()=>{select(g.id);edit({...b,ids:invert(b.ids,g.id)})}}>
            {b.ids.includes(g.id)?<SquareCheck/>:<Square/>}</button>
          <button data-testid={"hx-module-"+g.id} onClick={()=>select(g.id)}><em>{code(g.id)}</em>{g.name}<ChevronRight/></button>
        </div>)}
      </section>
      <section className="hx-main hx-details" data-testid="hx-delta">
        <div className="hx-split"><h2>{code(n)}　{m.name}</h2><span className="hx-sub">{added?"已选入":"未选入"}</span></div><p>{m.trigger}</p>
        <p className="hx-sub">依赖　{m.requires.map(k=>code(k)+" "+spec(k).name).join("、")||"项目范围及负责人"}</p>
        <h3><Hotel/>{sectorTitle(b.sector)} · {phaseOutput(b,n)}</h3>
        <p>{fileFor(b.sector)?.shift??(selected?(b.sector===lodging?"全程定制，保留通用流程的主责与独立验收。":n===b.sector?selected.local:"本段使用通用步骤，行业成果名供讨论。专项定制在 "+code(b.sector)+"。"):"从标准流程起步，使用前须明确本地材料和口径。")}</p>
        {all.map((w,i)=><div key={w.id} className="hx-diff"><small>{w.id}　{titleFor(b,w.owner)} → {titleFor(b,w.reviewer)}</small>
          <h3>{w.title}　·　{w.output}</h3>
          <p>{m.steps[i]!.gate}</p>
          {w.custom&&<p className="hx-color">行业加项　{w.add}。{w.check}</p>}
          <p className="hx-sub">AI　{w.assist}</p></div>)}
      </section>
      <aside className="hx-side hx-form">
        <h2>本项目设置</h2>
        <label>行业模板<Select data-testid="hx-sector" aria-label="行业模板" value={String(b.sector)} onValueChange={k=>setSector(Number(k))}
          options={sectorChoices.map(i=>({value:String(i),label:sectorTitle(i)}))}/></label>
        <small>切换行业会清空名称、范围和本地改动。</small>
        <label>项目名称<Input maxLength={36} data-testid="hx-name" placeholder={fileFor(b.sector)?.name??"填写本次要改变的工作"} value={b.name} onChange={e=>edit({...b,name:e.target.value})}/></label>
        <label>客户与范围<Input maxLength={48} data-testid="hx-site" placeholder="客户、地点、渠道" value={b.site} onChange={e=>edit({...b,site:e.target.value})}/></label>
        <div className="hx-rule"/>
        <h3>{code(n)}　{m.name} · 微调</h3>
        <button className="hx-switch" disabled={!added} data-testid="hx-manual" aria-pressed={manual} onClick={()=>edit({...b,manual:invert(b.manual,n)})}>
          <Sparkles/>{manual?"本模块全部人工":"允许 AI 在各步边界内协助"}<span/></button>
        {(b.sector===lodging||fileFor(b.sector))&&n===9&&<small>09.2 与 09.3 始终关闭 AI 提示。</small>}
        <label>本模块追加的验收条件<Input disabled={!added} placeholder="如 增加夜班替补复演" data-testid="hx-extra" value={b.extra[n]??""} maxLength={80}
          onChange={e=>edit({...b,extra:{...b.extra,[n]:e.target.value}})}/></label>
        {errs.length?<div className="hx-alert" data-testid="hx-invalid" role="alert">{errs.map(e=><p key={e}><CircleAlert/>{e}</p>)}</div>:
          <p className="hx-color"><Check/>前置条件齐全 · {team.length} 步</p>}
        {who==="fde"?<Button variant="primary" data-testid="hx-create" disabled={!!errs.length} onClick={()=>ask(true)}><Plus/>创建项目</Button>:
          <Button variant="outline" data-testid="hx-as-fde" onClick={switchFde}>切换 FDE 建项</Button>}
      </aside>
    </div>
    {confirm&&<Modal title={"创建「"+b.name+"」"} description="形成新的演练实例。不会继承其他项目的人员授权、证据、草稿和接收进度。" close={()=>ask(false)}>
      <p>{b.site}　·　{sectorTitle(b.sector)}　·　{team.length} 步</p>
      <p>{b.ids.map(i=>spec(i).name).join(" → ")}</p>
      <p>{team.filter(x=>x.manual).length} 步关闭 AI，{team.filter(x=>x.addition).length} 步追加验收条件。建项后由客户在 01.3 确认委托。</p>
      <Button data-testid="hx-commit" variant="primary" onClick={create}>从第 01.1 步开始</Button></Modal>}
  </div>;
}
