import { replay, replayCases } from "./field-replay";
import type { Role } from "./model";

// These are small, synthetic engineering changes. No rehearsal can transition a Pilot.
export type Checkpoint = "it" | "ops" | "returned" | "recorded";
type Receipt = { phase:Checkpoint; revision:number; request:string; it?:string; ops?:string; correction?:string };
export type WorkItem = {
  summary:string; incident:number; observation:string;
  runningVersion?:"v2"; rounds: Receipt[];
};
export const initialWork = ():WorkItem[] => [
  {summary:"政策冲突时仍生成草稿",incident:1,observation:"坐席会直接复制第一条答复。先查是否在拟稿前核对了有效版本。",rounds:[]},
  {summary:"一次正常回复缺少审计记录",incident:4,observation:"输出看起来正确，客户 IT 仍无法复查调用。",rounds:[]},
  {summary:"退款应在检索前转交主管",incident:2,observation:"先确认分流条件，不向模型提交退款内容。",rounds:[]}
];
export type DeskAction =
  | {kind:"run"}
  | {kind:"send"; message:string}
  | {kind:"retest"}
  | {kind:"return"|"record"; message:string};
export function stage(item:WorkItem) {
  const last=item.rounds.at(-1);
  if (last && !(last.phase==="returned" && item.runningVersion)) {
    return {it:"待 IT 复验",ops:"待岗位演练",recorded:"已取得回执",returned:"需修改"}[last.phase];
  }
  if (!item.runningVersion) return "待复测";
  return replay(item.incident,item.runningVersion).status==="符合预期"?"待交客户":"需补证";
}
export function canSend(item:WorkItem) {
  const last=item.rounds.at(-1);
  return (!last || last.phase==="returned") && item.runningVersion==="v2" &&
    replay(item.incident,item.runningVersion).status==="符合预期";
}
export function applyDesk(item:WorkItem,role:Role,action:DeskAction):WorkItem {
  const current = item.rounds.at(-1);
  const message = "message" in action ? action.message.trim() : "";
  if (action.kind==="run") {
    if (role!=="fde" || (current && current.phase!=="returned")) return item;
    return {...item,runningVersion:"v2"};
  }
  if (action.kind==="send") {
    if (role!=="fde" || !message || !canSend(item)) return item;
    return {...item,rounds:[...item.rounds,{phase:"it",request:message,revision:item.rounds.length+1}]};
  }
  if (!current || current.phase!==role || (role!=="it" && role!=="ops")) return item;
  function revise(next:Receipt) {return {...item,rounds:[...item.rounds.slice(0,-1),next]};}
  if (action.kind==="retest") {
    if(role!=="it" || replay(item.incident,"v2").status!=="符合预期") return item;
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
    ...item.rounds.flatMap(r=>["## 复验单 R"+r.revision, r.request,
      "IT 记录 · "+(r.it??"未记录"),"岗位演练 · "+(r.ops??"未记录"),
      ...(r.correction ? ["退回意见 · "+r.correction] : [])]),
    "## 下一步",stage(item)+"。另核对真实接口、权限、盲例和业务价值，交由客户决定。"
  ].join("\n\n");
}
