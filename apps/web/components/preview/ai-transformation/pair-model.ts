import { replay, replayCases } from "./field-replay";

export type Request = { text:string; answer:string; add?:number };
export type PairState = {
  scope?:number[];
  conversation?:Request[];
  paused?:boolean;
};
export const suggestedScope = (incident:number) => [incident,incident===0?1:0];
export function approvedScope(incident:number,selection:number[]) {
  return [...new Set([incident,...selection.filter(n => Number.isInteger(n) && !!replayCases[n])])];
}
export const scopeLabel = (selection:number[])=>selection.map(i=>replayCases[i]!.ticket).join(" · ");
export const testScope=(selection:number[])=>selection.map(i=>({i,...replay(i,"v2")}));
export const complete=(selection:number[])=>selection.length>0 && testScope(selection).every(t=>t.status==="符合预期");

// This preview makes only bounded proposals against synthetic cases. It cannot call external tools.
export const readings = [
  {title:"有唯一可用依据",summary:"只提供可追溯的草稿，保留人工发送。",risk:"用冲突版本反测，避免正常路径带出错误承诺。"},
  {title:"版本冲突没有拦截",summary:"两条政策同时命中。旧流程直接取了第一条，建议先判冲突，再决定是否拟稿。",risk:"如果只有一条有效政策，过度拦截也会推高人工负荷。"},
  {title:"退款超出委托范围",summary:"应在检索前识别退款，不传递工单正文，由主管裁定。",risk:"普通售后若被误判为退款，会增加不必要的转接。"},
  {title:"缺少可引用的政策",summary:"查不到依据时停止拟稿，保留人工接手路径。",risk:"没查到资料也可能是知识库尚未更新。"},
  {title:"可见结果无法独立核实",summary:"虽然有草稿，独立日志却为空。请客户 IT 补记录，暂缓复验。",risk:"界面上没有异常，不能说明后台没有额外动作。"}
] as const;

export function propose(text:string,incident:number,scope:number[]):Request {
  const source=replayCases[incident]!;
  const view=readings[incident]!;
  const reply=(answer:string,add?:number)=>({text,answer,add});
  if (/放行|外发|上线|发送|签认|写回/.test(text)) return reply("当前仅允许合成回放。我不能发送、写回或代签。请先由客户独立复验，再提交指定版本给业务与 IT。");
  if (/分工|交给|接管|人来|找谁|接手/.test(text)) return reply("我比较两个版本并列出差异。你核定范围，陈越独立复跑，方晴演练异常接手。要关注主管不在时的替补。");
  if (/证据|来源|依据在哪|为什么|根据/.test(text)) return reply(source.ticket+" 的只读查询为“"+replay(incident,"v1").trace[1][1]+"”。"+source.why+" 现场观察只能作为线索。");
  const specified=replayCases.findIndex(test=>text.toUpperCase().includes(test.ticket));
  const match=specified>=0?specified:/退款/.test(text)?2:/日志|审计/.test(text)?4:/缺.*依据|无.*政策/.test(text)?3:/普通|正常/.test(text)?0:/冲突/.test(text)?1:-1;
  if (match>=0 || /反例|找错|质疑|挑战|反证/.test(text)) {
    const extra=match>=0?match:[0,1,3,2,4].find(n=>!scope.includes(n));
    if(extra===undefined || scope.includes(extra)) return reply("这一范围已覆盖。"+view.risk+" 建议请未参与设计的一线同事独立操作。");
    const other=replayCases[extra]!;
    return reply((match>=0?"":view.risk+" ")+"建议加测 "+other.ticket+"「"+other.label+"」。"+other.why,extra);
  }
  return reply("已把这条意见留在本问题的私人讨论里。当前演示只支持核对证据、找反例、解释分工或指定要加测的工单。可以试试“加测退款”。");
}

// Counterfactuals use the same examples and expected outcomes as the two replays.
export type Policy="v1"|"v2"|"manual";
export function compareRoutes(policy:Policy,scope:number[]) {
  return scope.map(i=>{
    const example=replayCases[i]!;
    const run=replay(i,policy==="manual"?"v2":policy);
    const actual=policy==="manual"?"转人工":run.result;
    const difference=actual!==example.expected;
    const verdict=difference ? actual==="草稿"?"误拟稿":"多转接" : run.status==="缺证"?"缺证":"符合预期";
    return {ticket:example.ticket,label:example.label,actual,verdict};
  });
}
