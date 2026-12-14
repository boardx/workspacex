import { code,spec,stepID } from "./sop-catalog";
import { deliverables,functions,industries,type Industry } from "./industry-catalog";
import { industryCase,list } from "./sop-model";
import { people } from "./model";

export type Finding={remark:string; status:"未核验"|"待补证"|"已核对"};
export type Run={value:number; evidence:boolean};
export type Journal={
  round:number; voice:number; runs:Record<number,Run>; notes:Record<string,Finding>;
};
export const initialJournal=():Journal=>({round:1,voice:0,runs:{},notes:{}});
export const keyFor=(n:number,i:number)=>code(n)+"-"+code(i+1);
export const observation=(s:Journal,n:number,i:number):Finding=>
  s.notes[keyFor(n,i)]??{remark:"",status:"未核验"};

export function revise(s:Journal,patch:Partial<Finding>):Journal{
  const previous=observation(s,s.round,s.voice);
  const next={...previous,...patch};
  if(next.remark!==previous.remark||!next.remark.trim())next.status="未核验";
  return {...s,notes:{...s.notes,[keyFor(s.round,s.voice)]:next}};
}
export const scenario=(c:Industry,kind:"反例"|"达标"|"缺证"):Run=>({
  value:kind==="反例"?c.trial.adverse:c.trial.good,evidence:kind!=="缺证"
});
export const floorFor=(n:number)=>n===4?-30:n===7||n===10?-100:0;
export function judge(c:Industry,run:Run){
  const t=c.trial;
  const ok=t.op==="max"?run.value<=t.threshold:run.value>=t.threshold;
  if(!ok)return {status:"退回修订",detail:t.hold+(run.evidence?"。":"。同时须补齐依据。"),kind:"return"};
  if(!run.evidence)return {status:"等待补证",detail:"暂停判断。请独立核对以下条件后重试。"+t.proof+"。",kind:"missing"};
  return {status:"可送人复核",detail:t.advance+"。",kind:"review"};
}
export const ruleFor=(c:Industry)=>(c.trial.op==="max"?"≤ ":"≥ ")+c.trial.threshold+" "+c.trial.unit;
export const pathFor=(n:number)=>industryCase(n,"").plan.ids.map(i=>code(i)+" "+spec(i).name).join(" → ");
export const tasksFor=(n:number)=>list(industryCase(n,"").plan).filter(t=>t.mod===n);
const escapeText=(v:string)=>v.replace(/[<>]/g,k=>k==="<"?"＜":"＞").replaceAll("\n","　");
export function exportRound(s:Journal,n:number){
  const c=industries[n-1]!;
  const tasks=tasksFor(n);
  const run=s.runs[n]??scenario(c,"反例");
  const result=judge(c,run);
  return [
    "# "+code(n)+"　"+c.sector+" · "+c.company+" / "+c.stage,
    "模拟案例。所有数值用于工作坊，不能替代客户证据、授权或正式决定。",
    c.issue+"　"+c.scene,"项目起点　"+c.readiness,"建议流程　"+pathFor(n),
    "## 修订","失效假设　"+c.before,"共用改动　"+c.revision,"仅本案例　"+c.local,
    "回查 "+c.revisit+"　"+c.retest,
    "## 各阶段候选交付物",...deliverables[n-1]!.map((v,i)=>code(i+1)+" "+spec(i+1).name+" · "+v),
    "## 交接步骤",...tasks.flatMap(t=>[
      "### "+t.id+"　"+t.title,
      "主责　"+people[t.owner].title+" → 独立接收　"+people[t.reviewer].title+"　征询　"+t.consult,
      "输入　"+t.input,"操作　"+t.method,"交付《"+t.output+"》　"+t.fields,
      "AI 可协助　"+t.ai,"限制　"+t.limit,"接收条件　"+t.gate,"退回　"+t.rework]),
    "## 岗位质询",...c.qs.flatMap((q,i)=>{
      const f=observation(s,n,i);
      return ["### "+keyFor(n,i)+" · "+q.role+"（"+functions[i]+"）　"+stepID(n,q.slot-1),
        q.ask,"建议　"+q.fix,"复验　"+q.test,"演练状态　"+f.status+"　"+escapeText(f.remark)];}),
    "## 情境推演",c.trial.measure+"　"+run.value+" "+c.trial.unit+"　示例条件 "+ruleFor(c),
    (run.evidence?"假定已核对　":"尚未核对　")+c.trial.proof,result.status+"　"+result.detail,
    "现场决定 ______　异议 ______　跟进人 ______　复核日 ______",
  ].join("\n\n");
}
