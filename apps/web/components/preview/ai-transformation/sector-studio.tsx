import { useState } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, CornerDownRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { code } from "./sop-catalog";
import { dossiers, type Dossier } from "./sector-material";
import { customerFor, judge, measurement, questionsFor, sectorTitle, stageFor } from "./sector-catalog";
import { briefFor, route, titleFor } from "./delivery-pack";
import "./sector-studio.css";

function Trial({file:f}:{file:Dossier}){
  const m=measurement(f);
  const [raw,edit]=useState(String(m.adverse));
  const [proof,check]=useState(false);
  const result=judge(f,raw,proof);
  function set(value:string){edit(value);check(false)}
  const target=(m.op==="min"?"≥ ":"≤ ")+m.threshold+" "+m.unit;
  return <aside className="hx-side hx-form sx-test" data-testid="sx-test">
    <div className="hx-split"><h2>验收演练</h2><small>模拟数据</small></div>
    <p>{f.measure}</p>
    <div className="hx-split sx-scale"><div><small>首次</small><b>{m.adverse}</b></div><ArrowRight/><div><small>修订后</small><b>{m.good}</b></div><div><small>目标</small><b>{target}</b></div></div>
    <div className="hx-rule"/>
    <label>试填观测值（{m.unit}）<Input data-testid="sx-value" value={raw} onChange={e=>set(e.target.value)} /></label>
    <div className="sx-pair">{[m.adverse,m.good].map((v,i)=><button key={v} data-testid={"sx-value-"+i} aria-pressed={raw===String(v)} onClick={()=>set(String(v))}>{i?"修订样例":"失败样例"}</button>)}</div>
    <button className="sx-proof" data-testid="sx-proof" aria-pressed={proof} onClick={()=>check(!proof)}><span>{proof&&<Check/>}</span>核过独立依据。{f.guard}</button>
    <strong data-testid="sx-result" role="status" className={result==="可提交人工复核"?"hx-color":"hx-alert"}>{result}</strong>
    <small>数值变化后需重核依据。练习结果不会改动项目回执或代替客户授权。</small>
  </aside>;
}

type Props={file:Dossier;choose:(id:number)=>void;prepare:(id:number)=>void;open:(n:number,id:number)=>void};
export function SectorStudio({file:f,choose,prepare,open}:Props){
  const b=briefFor(f.id),tasks=route(b);
  const [selected,point]=useState(2);
  const questions=questionsFor(f),q=questions[selected]!;
  const item=tasks[q.index]!;
  return <div className="sx" data-testid="sx-studio">
    <div className="hx-split hx-title"><div><div className="hx-eyebrow">每个行业 10 个阶段、30 次交接</div><h1>行业项目库</h1></div>
      <Button data-testid="sx-hotel" variant="outline" onClick={()=>open(12,5)}>酒店示范<ArrowUpRight/></Button></div>
    <div className="hx-grid">
      <nav className="sx-tabs" aria-label="选行业">{dossiers.map((v,i)=><button key={v.id} aria-pressed={f.id===v.id} data-testid={"sx-tab-"+v.id}
       onClick={()=>{choose(v.id);point(2)}}><em>{code(i+1)}</em>{v.label}<ChevronRight/></button>)}</nav>
      <section className="hx-main sx-story" data-testid="sx-story">
        <div className="sx-hero">
          <small>{sectorTitle(f.id)}　/　{customerFor(f.id)}　·　{stageFor(f.id)}</small>
          <h2>{f.name}</h2><p>{f.focus[3]}</p>
          <div className="sx-facts"><b>{f.focus[1]}</b><span>与</span><b>{f.focus[2]}</b></div>
          <div className="sx-go">
            <Button variant="primary" data-testid="sx-try" onClick={()=>open(12,f.id)}>进入 05.1 共创<ArrowRight/></Button>
            <button data-testid="sx-prepare" onClick={()=>prepare(f.id)}><Plus/>从零建项目</button>
          </div>
        </div>
        <div className="sx-inside"><h3>组织怎样改变</h3><p>{f.shift}</p>
        <div className="sx-links">{([[0,"委托"],[19,"试点"],[22,"恢复"],[25,"盲演"],[30,"复盘"]] as const).map(([n,label])=>
          <button key={n} data-testid={"sx-at-"+n} onClick={()=>open(n,f.id)}>{label}<ArrowUpRight/></button>)}</div>
        <h3>听听十个岗位的质疑</h3>
        <div className="sx-roles">{questions.map((a,i)=><button aria-pressed={i===selected} key={a.role} data-testid={"sx-role-"+i}
          onClick={()=>point(i)}>{a.role}</button>)}</div>
        <div className="sx-ask" data-testid="sx-ask"><b>{q.ask}</b><p>{q.fix}</p><p>复验　{q.test}</p>
        <button className="hx-link" data-testid="sx-jump" onClick={()=>open(q.index,f.id)}><CornerDownRight/>{item.id}　{item.output}　·　{titleFor(b,item.reviewer)}验收</button></div></div>
      </section>
      <Trial key={f.id} file={f}/>
    </div>
  </div>;
}
