import { advance, inputsFor, type Case } from "./sop-model";
import { asPlan, briefFor, invalid, lodging, primary, route, titleFor, type Brief, type Member, type Work } from "./delivery-pack";

export type Receipt={id:string;seq:number;kind:"补充"|"提交"|"接收"|"退回"|"停止";actor:Member;body:string};
export type Delivery={brief:Brief;data:Case;trail:Receipt[];fixture?:boolean};
export const progress=(d:Delivery)=>d.data.accepted.length;
export const nextStep=(d:Delivery)=>d.data.stopped?undefined:route(d.brief)[progress(d)];
export const solo=(d:Delivery)=>d.data.accepted.some(s=>s.task.id==="09.1");
export const outside=(d:Delivery,who:Member)=>solo(d)&&(who==="fde"||who==="advisor");
export const serial=(d:Delivery,id:string)=>1+d.trail.filter(e=>e.id===id&&e.kind==="退回").length;
export const linkInputs=(d:Delivery,w:Work)=>inputsFor(d.data,w);
export function start(b:Brief,actor:Member,names:string[]=[]):Delivery|undefined{
  if(actor!=="fde"||invalid(b,names).length)return;
  const brief={...b,name:b.name.trim(),site:b.site.trim(),manual:b.manual.filter(i=>b.ids.includes(i)),
    extra:Object.fromEntries(b.ids.map(n=>[n,b.extra[n]?.trim()??""]))};
  return {brief,data:{name:brief.name,plan:asPlan(brief),version:1,archive:[],accepted:[],log:[]},trail:[]};
}
export type Command={kind:"offer"|"receive"|"return"|"stop"|"consult";message:string;id:string;seq:number;proof?:string;checked?:boolean;local?:boolean};
export function change(d:Delivery,actor:Member,a:Command):Delivery{
  const w=nextStep(d), note=a.message.trim();
  if(!w||outside(d,actor)||w.id!==a.id||serial(d,w.id)!==a.seq||!note||note.length>320)return d;
  const add=(kind:Receipt["kind"],body:string):Receipt=>({id:w.id,seq:a.seq,actor,kind,body});
  if(a.kind==="consult"){
    if(actor!==w.witness||d.data.handoff)return d;
    return {...d,trail:[...d.trail,add("补充",note)]};
  }
  if(!primary(actor))return d;
  if(a.kind==="offer"&&(!a.proof?.trim()||a.proof.length>64))return d;
  if(a.kind==="receive"&&(!a.checked||w.addition&&!a.local))return d;
  const message=a.kind==="offer"?"r"+a.seq+" · "+a.proof!.trim()+" ｜ "+note:a.kind==="receive"&&w.addition?note+" ｜ 另已核对 "+w.addition:note;
  const data=advance(d.data,actor,{kind:a.kind,message},d.data.version,w.id);
  if(data===d.data)return d;
  const labels={offer:"提交",return:"退回",receive:"接收",stop:"停止"} as const;
  return {...d,data,trail:[...d.trail,add(labels[a.kind],message)]};
}
// Example receipts are built only in the named fictional rehearsal, never in a new project.
export function demo(through=12,sector=lodging):Delivery{
  const brief=briefFor(sector);
  let d=start({...brief,name:brief.name+" · 示范项目"},"fde")!;
  for(const w of route(d.brief).slice(0,through)){
    const send=(actor:Member,a:Omit<Command,"id"|"seq">)=>{
      d=change(d,actor,{...a,id:w.id,seq:serial(d,w.id)});
    };
    if(["05.1","06.2","08.2","09.2"].includes(w.id)){
      send(w.owner,{kind:"offer",proof:w.reference,message:"反例 · "+w.failure});
      send(w.reviewer,{kind:"return",message:w.failure});
    }
    send(w.witness,{kind:"consult",message:w.act});
    send(w.owner,{kind:"offer",proof:w.reference,message:w.sample});
    send(w.reviewer,{kind:"receive",checked:true,message:w.check});
  }
  return {...d,fixture:true};
}
export function mine(w:Work,a:Member){
  if(w.owner===a)return "主责";
  if(w.reviewer===a)return "验收";
  if(w.witness===a)return "协作";
  return "知会";
}
export function after(d:Delivery){
  if(d.data.stopped)return "试点已停止，保留人工服务";
  if(nextStep(d))return "进行中";
  if(solo(d))return d.brief.ids.includes(10)?"接管及复盘完成":"客户已独立接管";
  return d.brief.ids.includes(7)?"试点已评审，未放行":"本期范围已交付";
}
export function exportLog(d:Delivery,actor:Member){
  if(outside(d,actor))return "";
  const name=(k:Member)=>titleFor(d.brief,k);
  const rows=route(d.brief);
  return ["# "+d.brief.name+" · 联合交接簿",d.brief.site+"　"+after(d),
    "模拟记录，未连接客户系统，不构成真实授权。未提交草稿不在其中。",...rows.flatMap(w=>{
      const records=d.trail.filter(e=>e.id===w.id);
      return ["## "+w.id+" "+w.title+"　"+w.output,
        name(w.owner)+" → "+name(w.reviewer)+"　"+name(w.witness)+" 协作",
        "输入　"+w.source,"AI　"+w.assist+"　限制　"+w.limit,"须核对　"+[w.gate,w.check,w.addition].filter(Boolean).join("。"),
        ...(records.length?records.map(e=>"r"+e.seq+"　"+name(e.actor)+" "+e.kind+"　"+e.body):["未执行"])];
    })].join("\n\n").replaceAll("<","＜").replaceAll(">","＞");
}
export function demoRule(b:Brief,w:Work){
  if(b.sector!==lodging)return w.check;
  return ({
    "05.1":"经理离岗仍有授权替补，前台已给出回电人和时间",
    "06.2":"独立回放含冲突、缺证和正常三条轨迹",
    "07.2":"冲突误承诺为零，普通单误转未增加，回电可核对",
    "08.1":"业务批准的是固定版本、单店、窗口和上限",
    "08.2":"复核与业务同版，最慢终端也已恢复",
    "08.3":"窗口结束已停用，实际批量没有超限",
    "09.1":"顾问访问已撤掉，酒店独立取得全部资产",
    "09.2":"正岗与替补共六件无提示完成，顾问离场",
    "09.3":"客户复核外部身份均已失效，遗留任务有负责人",
  } as Record<string,string>)[w.id]??w.check;
}
