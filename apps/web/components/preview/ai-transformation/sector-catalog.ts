import { deliverables, industries } from "./industry-catalog";
import { dossiers, type Dossier } from "./sector-material";
import type { Task } from "./sop-model";

export const fileFor=(id:number)=>dossiers.find(file=>file.id===id);
export const sectorTitle=(id:number)=>fileFor(id)?.extra?.sector??industries[id-1]?.sector??"通用";
export const sectorChoices=[0,...industries.map((_,i)=>i+1),...dossiers.filter(p=>p.extra).map(p=>p.id)];
export const resultsFor=(id:number)=>fileFor(id)?.extra?.outputs??deliverables[id-1];
export const limitFor=(id:number)=>fileFor(id)?.extra?.limit??industries[id-1]?.limit;
export const customerFor=(id:number)=>fileFor(id)?.extra?.company??industries[id-1]?.company;
export const stageFor=(id:number)=>fileFor(id)?.extra?.stage??industries[id-1]?.stage;

export function questionsFor(file:Dossier){
  const c=industries[file.id-1];
  if(c)return c.qs.map(q=>({...q,index:(file.id-1)*3+q.slot-1}));
  return file.extra!.prompts.map(([ask,index],i)=>{
    const row=file.rows[index]!;
    return {role:file.extra!.roles[i]!,ask,fix:row[2],test:"复查"+row[1]+"，排除「"+row[3]+"」",index};
  });
}
export function measurement(f:Dossier){
  const original=industries[f.id-1]?.trial;
  if(original)return original;
  const [unit,adverse,good,threshold,op]=f.trial!;
  return {unit,adverse,good,threshold,op,max:f.id===11?40:24};
}
export function judge(f:Dossier,raw:string,proof:boolean){
  const m=measurement(f),x=Number(raw);
  if(!/^-?\d+$/.test(raw.trim())||x>m.max||x<(m.unit==="百分点"?-100:0))return "请核对取值范围";
  if(m.op==="min"?x<m.threshold:x>m.threshold)return "未达标，退回修订";
  return proof?"可提交人工复核":"缺少独立依据";
}
const observers=[2,6,1, 2,6,9, 1,8,9, 4,7,1, 2,6,8, 6,4,9, 9,2,7, 1,9,2, 6,8,9, 2,7,1];
// The stable step key, not the position in a selected recipe, picks the evidence.
export function fieldDetail(f:Dossier,t:Task){
  const i=(t.mod-1)*3+t.index;
  const [title,add,sample,failure]=f.rows[i]!;
  const item=f.code+"-"+t.id;
  const witness=observers[i]!;
  const check="对照"+add+"，排除「"+failure+"」";
  return {title,add,sample,failure,check,seat:witness,source:item+" · "+add,
    act:"出示"+add+"，说明如何发现「"+failure+"」",
    assist:t.id==="05.1"?f.focusAI:"围绕"+add+"，"+t.ai};
}
