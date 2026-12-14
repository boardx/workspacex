import { deliverables, industries, localStep } from "./industry-catalog";
import { people, type Role } from "./model";
import { catalog, code, spec, stepID, type Step } from "./sop-catalog";

const sequence=catalog.map(m=>m.id);
export const recipes=[
  {name:"完整转型",id:"all",ids:sequence,goal:"从结果定义走到独立运营"},
  {name:"快速诊断",id:"diagnosis",ids:[1,2,4],goal:"交付优先级与不做清单"},
  {name:"受控试点",id:"pilot",ids:sequence.slice(0,7),goal:"形成去留建议，不启动生产"},
  {name:"既有系统接管",id:"handover",ids:[1,9,10],goal:"核验客户持有的放行包后接管"},
];
export type Override={title:string;hours:number;note:string;manual:boolean;owner:Role};
export type Plan={industry?:number;ids:number[];tuning:Record<string,Override>};
export type Task=Step & {id:string;mod:number;index:number;note:string;manual:boolean};
export type Signed={ task:Task; receipt:string; version:number };
type Review={plan:Plan;reason:string;by:Role};
type Entry={version:number;role:Role;action:string};
export type Case={
  name:string; plan:Plan; version:number; prior?:string; accepted:Signed[];
  draft?:Review; handoff?:string; returned?:string; hold?:string; stopped?:string; log:Entry[];
  archive:{version:number;plan:Plan;accepted:Signed[]}[];
};
export const planFor=(n:number):Plan=>({ids:[...recipes[n]!.ids],tuning:{}});
export const list=(p:Plan):Task[]=>p.ids.flatMap(mod=>spec(mod).steps.map((step,index)=>{
  const id=stepID(mod,index);
  const local=p.tuning[id];
  const definition=p.industry===mod?localStep(mod,index,step):step;
  return {...definition,id,mod,index,note:local?.note??"",manual:local?.manual??false,title:local?.title??definition.title,
    hours:local?.hours??step.hours,owner:local?.owner??step.owner};
}));
export const hours=(p:Plan)=>list(p).reduce((sum,t)=>sum+t.hours,0);
export function pilotCase(name:string,n:number,initial=0):Case {
  const plan=planFor(n);
  const accepted=list(plan).slice(0,initial).map(task=>({task,version:1,receipt:"示例 · "+task.output+" / REF-"+task.id}));
  return {name,version:1,plan,accepted,log:[],archive:[],...(n===3?{prior:"客户 IT · REL-08 / v3 · 维修检索 · 示例有效包，交接前需客户核验"}:{})};
}
export const startingCases=()=>[
  pilotCase("售后回复草拟",0,12),pilotCase("智能分派诊断",1),pilotCase("备件匹配试点",2),pilotCase("维修知识检索",3)
];
export function industryCase(round:number,name:string):Case{
  if(!Number.isInteger(round)||!industries[round-1])throw new RangeError("未知行业轮次");
  const sample=pilotCase(name,0);
  // Start empty, even for takeover. No client approvals or evidence travel with the method.
  const ids=round===4?[...recipes[1]!.ids]:sequence.slice(0,round);
  return {...sample,plan:{...sample.plan,ids,industry:round}};
}
export function permittedOwner(original:Step) {
  const options=[original.owner];
  // Only workshop preparation can be reassigned, never the client's decision or technical work.
  if(original.owner==="advisor" && original.reviewer!=="fde")options.push("fde");
  return options;
}
export function tune(plan:Plan,task:Task,patch:Partial<Override>):Plan {
  const {title,hours,note,manual,owner}=task;
  const next={title,hours,note,manual,owner,...patch};
  const original=spec(task.mod).steps[task.index]!;
  const base=plan.industry===task.mod?localStep(task.mod,task.index,original):original;
  const tuning={...plan.tuning};
  if(next.title===base.title && next.hours===base.hours && !next.note && !next.manual && next.owner===base.owner)delete tuning[task.id];
  else tuning[task.id]=next;
  return {...plan,tuning};
}
export function reorder(plan:Plan,ids:number[]):Plan {
  const tuning=Object.fromEntries(Object.entries(plan.tuning).filter(([id])=>ids.includes(Number(id.split(".")[0]))));
  return {...plan,ids,tuning};
}
export function problems(p:Plan,prior?:string):string[] {
  if(p.ids.some(id=>!Number.isInteger(id)||!catalog[id-1]))return ["只能选用已有 SOP。"];
  const errors:string[]=[];
  if(!p.ids.length || p.ids[0]!==1)errors.push("先放入 01 明确委托，确认授权。");
  if(new Set(p.ids).size!==p.ids.length)errors.push("同一个 SOP 只能出现一次。");
  for(const [i,id] of p.ids.entries()){
    for(const need of spec(id).requires) {
      if(p.ids.slice(0,i).includes(need))continue;
      if(id===9 && need===8 && prior && !p.ids.some(x=>x>=2&&x<=8))continue;
      errors.push(code(id)+" "+spec(id).name+" 之前需要 "+code(need)+" 的《"+spec(need).activity.output+"》。");
    }
  }
  for(const task of list(p)){
    const original=spec(task.mod).steps[task.index]!;
    if(!task.title.trim()||task.title.length>40)errors.push(task.id+" 需要 1–40 字的步骤名称。");
    if(!Number.isInteger(task.hours)||task.hours<1||task.hours>80)errors.push(task.id+" 预计工时应为 1–80 的整数。");
    if(!permittedOwner(original).includes(task.owner)||task.owner===task.reviewer)errors.push(task.id+" 不可更换裁决人或自行验收。");
    if(task.note.length>180)errors.push(task.id+" 现场补充不能超过 180 字。");
  }
  return errors;
}
export function impact(c:Case,p:Plan){
  const old=list(c.plan),next=list(p);
  let keep=0;
  while(keep<old.length && keep<next.length && JSON.stringify(old[keep])===JSON.stringify(next[keep])) keep++;
  const affected=[...old.slice(keep),...next.slice(keep)];
  const roles=[...new Set(affected.flatMap(t=>[t.owner,t.reviewer]))];
  const changes=sequence.flatMap(id=>{
    const a=c.plan.ids.indexOf(id),b=p.ids.indexOf(id);
    if(a===b && a<0)return [];
    if(a<0||b<0)return [(a<0?"加入 ":"移除 ")+spec(id).name];
    return a===b?[]:[spec(id).name+" 移到第 "+(b+1)+" 位"];
  });
  for(const t of next){
    const prev=old.find(a=>a.id===t.id);
    if(!prev){if(p.tuning[t.id])changes.push(t.id+" "+t.title+" · "+people[t.owner].name+" · "+t.hours+" 人时 "+(t.manual?"人工":"可用 AI")+" "+t.note);continue;}
    const lines=[prev.title!==t.title?t.title:"",prev.hours!==t.hours?prev.hours+" → "+t.hours+" 小时":"",
      prev.manual!==t.manual?(t.manual?"改为人工":"启用 AI 建议"):"",prev.note!==t.note?"现场补充改为「"+(t.note||"无")+"」":"",
      prev.owner!==t.owner?"主责改为"+people[t.owner].name:""].filter(Boolean);
    if(lines.length)changes.push(t.id+" "+lines.join("、"));
  }
  return {keep:Math.min(c.accepted.length,keep),changes,roles,first:old[keep]?.id??next[keep]?.id,delta:hours(p)-hours(c.plan)};
}
export const current=(c:Case)=>c.stopped?undefined:list(c.plan)[c.accepted.length];
export type Action =
 | {kind:"propose";plan:Plan;message:string}
 | {kind:"adopt"|"reject"|"offer"|"return"|"receive"|"stop"|"pause"|"resume";message:string};
export const canEdit=(role:Role)=>role==="fde"||role==="advisor";
export function advance(c:Case,role:Role,action:Action,version:number,expectedTask?:string):Case{
  const note=action.message.trim();
  if(!note||note.length>500||version!==c.version)return c;
  function save(patch:Partial<Case>,actionName:string){
    return {...c,...patch,log:[{version:c.version,role,action:actionName+" · "+note},...c.log]};
  }
  const t=current(c);
  if(c.stopped)return c;
  if(action.kind==="stop"){
    if(role!=="business" || !t || c.hold || c.draft || !c.handoff || t.id!=="07.3" || t.id!==expectedTask)return c;
    return save({stopped:note,handoff:undefined,accepted:[...c.accepted,{task:t,receipt:"停止 · "+note,version:c.version}]},"终止试点");
  }
  if(action.kind==="pause" && t && !c.hold)return save({hold:note},"暂停 "+t.id);
  if(action.kind==="resume" && c.hold && role==="business")return save({hold:undefined},"解除演练暂停");
  if(c.hold)return c;
  if(action.kind==="propose"){
    if(action.plan.industry!==c.plan.industry||!canEdit(role)||c.draft||c.handoff||problems(action.plan,c.prior).length||!impact(c,action.plan).changes.length)return c;
    return save({draft:{plan:action.plan,by:role,reason:note}},"提出新版");
  }
  if(c.draft){
    if(role!=="business")return c;
    if(action.kind==="reject")return save({draft:undefined},"退回流程修订");
    if(action.kind!=="adopt")return c;
    const {plan}=c.draft;
    if(problems(plan,c.prior).length)return c;
    const {keep}=impact(c,plan);
    return save({plan,version:c.version+1,draft:undefined,returned:undefined,
      accepted:c.accepted.slice(0,keep),archive:[...c.archive,{version:c.version,plan:c.plan,accepted:c.accepted}]},
      "确认 v"+(c.version+1)+" · 延续 "+keep+" 步");
  }
  if(!t || expectedTask!==t.id)return c;
  if(action.kind==="offer" && role===t.owner && !c.handoff)return save({handoff:note,returned:undefined},"提交 "+t.id);
  if(!c.handoff||role!==t.reviewer)return c;
  if(action.kind==="return")return save({handoff:undefined,returned:note},"退回 "+t.id);
  if(action.kind==="receive")return save({handoff:undefined,accepted:[...c.accepted,{task:t,receipt:c.handoff,version:c.version}]},"接收 "+t.id);
  return c;
}

export function inputsFor(c:Case,t:Task){
  const ids=t.index?[stepID(t.mod,t.index-1)]:spec(t.mod).requires.map(n=>stepID(n,2));
  if(t.mod===9 && t.index===0 && !c.plan.ids.includes(8))ids.unshift("01.3");
  return ids.map(id=>{
    const signed=c.accepted.find(s=>s.task.id===id);
    if(signed)return id+" · "+signed.receipt+"（v"+signed.version+"）";
    if(id==="08.3"&&!c.plan.ids.includes(8)&&c.prior)return c.prior;
    return id+" · 待接收";
  });
}
export function exportPlan(c:Case){
  return ["# "+c.name+" · 项目 SOP v"+c.version,
    ...(c.stopped?["试点已终止，不进入后续阶段。"]:[]),
    "本地合成演练 · 仅含已确认流程定义与接收状态。无原始工单、私人讨论、未发布修订或真实签名。",
    "预计 "+hours(c.plan)+" 人时 · 已接收 "+c.accepted.length+" / "+list(c.plan).length+" 步",
    ...c.plan.ids.flatMap(mod=>{
      const m=spec(mod);
      return ["## "+code(mod)+" "+m.name+" · "+(c.plan.industry?deliverables[c.plan.industry-1]![mod-1]:m.activity.output),"触发　"+m.trigger,
        ...list(c.plan).filter(t=>t.mod===mod).flatMap(t=>[
          "### "+t.id+" "+t.title+"（"+t.hours+" 人时）",
          "主责　"+people[t.owner].name+" → 接收　"+people[t.reviewer].name+" · 交接前征询　"+t.consult,
          "输入　"+t.input,"执行　"+t.method,
          t.manual?"本步人工完成":"AI 可协助　"+t.ai,"禁止　"+t.limit,
          "输出　"+t.output+" · "+t.fields,"接收条件　"+t.gate,"不满足时　"+t.rework,
          ...(t.note?["项目补充　"+t.note]:[]),
          "演练状态　"+(c.accepted.some(s=>s.task.id===t.id)?"已接收":c.stopped?"已终止":current(c)?.id===t.id?"当前":"待前序")
        ]),"模块收束　"+m.activity.check];
    })].join("\n\n");
}
