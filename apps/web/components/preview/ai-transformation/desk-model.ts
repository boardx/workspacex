import { replay, replayCases } from "./field-replay";
import { approvedScope, complete, scopeLabel, suggestedScope, type PairState } from "./pair-model";
import type { Role } from "./model";

// These are small, synthetic engineering changes. No rehearsal can transition a Pilot.
export type Checkpoint = "it" | "ops" | "returned" | "recorded";
type Receipt = { excludedGaps:number[]; scope:number[]; phase:Checkpoint; revision:number; request:string; it?:string; ops?:string; correction?:string };
export type WorkItem = {
  summary:string; incident:number; observation:string;
  attempts?:number[][]; pair?:PairState; runScope?:number[]; runningVersion?:"v2"; rounds: Receipt[];
};
export const initialWork = ():WorkItem[] => [
  {summary:"政策冲突时仍生成草稿",incident:1,observation:"坐席会直接复制第一条答复。先查是否在拟稿前核对了有效版本。",rounds:[]},
  {summary:"一次正常回复缺少审计记录",incident:4,observation:"输出看起来正确，客户 IT 仍无法复查调用。",rounds:[]},
  {summary:"退款应在检索前转交主管",incident:2,observation:"先确认分流条件，不向模型提交退款内容。",rounds:[]}
];
export type DeskAction =
  | {kind:"run";scope?:number[]}
  | {kind:"send"; message:string}
  | {kind:"retest"}
  | {kind:"return"|"record"; message:string};
export function stage(item:WorkItem) {
  const last=item.rounds.at(-1);
  if (last && !(last.phase==="returned" && item.runningVersion)) {
    return {it:"待 IT 复验",ops:"待岗位演练",recorded:"已取得回执",returned:"需修改"}[last.phase];
  }
  if (!item.runningVersion) return "待复测";
  return complete(item.runScope??[item.incident])?"待交客户":"需补证";
}
export function excludedGaps(item:WorkItem){
  const prior=new Set(item.attempts?.flat()??[]);
  return [...prior].filter(i=>!item.runScope?.includes(i)&&replay(i,"v2").status==="缺证");
}
export function canSend(item:WorkItem) {
  const last=item.rounds.at(-1);
  return !item.pair?.paused && (!last || last.phase==="returned") && item.runningVersion==="v2" &&
    complete(item.runScope??[item.incident]);
}
export function applyDesk(item:WorkItem,role:Role,action:DeskAction):WorkItem {
  const current = item.rounds.at(-1);
  const message = "message" in action ? action.message.trim() : "";
  if (action.kind==="run") {
    if (role!=="fde" || (current && current.phase!=="returned")) return item;
    if (item.pair?.paused) return item;
    const runScope=approvedScope(item.incident,action.scope??item.pair?.scope??suggestedScope(item.incident));
    return {...item,runningVersion:"v2",runScope,attempts:[...(item.attempts??[]),runScope]};
  }
  if (action.kind==="send") {
    if (role!=="fde" || item.pair?.paused || !message || !canSend(item)) return item;
    return {...item,rounds:[...item.rounds,{phase:"it",excludedGaps:excludedGaps(item),scope:[...(item.runScope??[item.incident])],request:message,revision:item.rounds.length+1}]};
  }
  if (!current || current.phase!==role || (role!=="it" && role!=="ops")) return item;
  function revise(next:Receipt) {return {...item,rounds:[...item.rounds.slice(0,-1),next]};}
  if (action.kind==="retest") {
    if(role!=="it" || !complete(current.scope)) return item;
    return revise({...current,it:"客户 IT 已在同一合成输入复跑 v2"});
  }
  if (!message) return item;
  if (action.kind==="return") {
    return {...revise({...current,phase:"returned",correction:message}),runningVersion:undefined};
  }
  if (role==="it" && current.it) return revise({...current,it:message,phase:"ops"});
  if (role==="ops") return revise({...current,ops:message,phase:"recorded"});
  return item;
}

// Preview items are append-only and keep their slot, even when filtered by role.
export const workCode=(slot:number)=>"WX-"+String(slot+1).padStart(2,"0");
export function receiptText(item:WorkItem,slot:number) {
  const sample=replayCases[item.incident]!;
  const baseline=replay(item.incident,"v1");
  const fix=replay(item.incident,"v2");
  return ["# 现场工程复验记录 · " + workCode(slot) + " / " + sample.ticket,
    "模拟演练 · 未连接生产系统，不授权上线或宣告业务收益",
    "## 固定案例与预期",sample.label+" · "+sample.why,
    "## v1 基线",baseline.status+" · "+baseline.result,
    "## v2 复测",item.runningVersion || item.rounds.length ?
      [fix.status,...fix.trace.map(([key,value])=>key+" · "+value)].join("\n\n"):"待复测",
    ...item.rounds.flatMap(r=>["## 复验单 R"+r.revision, "复验范围 · "+scopeLabel(r.scope),r.request,
      ...(r.excludedGaps.length?["未列入本轮的缺证样例 · "+scopeLabel(r.excludedGaps)]:[]),
      "IT 记录 · "+(r.it??"未记录"),"岗位演练 · "+(r.ops??"未记录"),
      ...(r.correction ? ["退回意见 · "+r.correction] : [])]),
    ...((item.attempts??[]).flatMap((scope,i)=>["## 复测 "+(i+1),...scope.map(n=>replayCases[n]!.ticket+" · "+replay(n,"v2").status)])),
    "## 下一步",stage(item)+"。另核对真实接口、权限、盲例和业务价值，交由客户决定。"
  ].join("\n\n");
}
