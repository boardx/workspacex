import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/editorial-candidates';
/** A declared editorial plan, evidence readiness and capacity ledger. Never publishes content. */
export function evaluateEditorial(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const ids of [input.sources.map(s=>s.id),input.goals.map(g=>g.id),input.items.map(i=>i.id),input.capacity.map(c=>c.day)])if(new Set(ids).size!==ids.length)throw Error('DUPLICATE_ID');
 const sources=new Set(input.sources.map(s=>s.id)),goals=new Set(input.goals.map(g=>g.id));
 if(input.items.some(i=>!goals.has(i.goalId)||new Set(i.sourceIds).size!==i.sourceIds.length||i.sourceIds.some(s=>!sources.has(s))))throw Error('UNKNOWN_PLAN_REFERENCE');
 const coverage=input.goals.map(g=>{const planned=input.items.filter(i=>i.goalId===g.id),ready=planned.filter(i=>i.sourceIds.length>0).length;return {...g,planned:planned.length,evidenceReady:ready,gap:Math.max(0,g.minItems-ready)};});
 const days=[...new Set([...input.items.map(i=>i.day),...input.capacity.map(c=>c.day)])].sort().map(day=>{
  const items=input.items.filter(i=>i.day===day),capacity=input.capacity.find(c=>c.day===day)?.hours??null;
  const hours=items.some(i=>i.hours===null)?null:items.reduce((s,i)=>s+i.hours!,0);
  const overload=hours===null||capacity===null?null:Math.max(0,hours-capacity);
  return {day,hours,capacity,overload};
 });
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 内容覆盖与编辑容量（D044，合成、待复核）\n\n按受众/阶段的声明目标，只把至少有一条声明来源的内容计为依据就绪，不自动核验真实性或批准分发。\n\n| 目标 | 受众 | 阶段 | 所需条数 | 计划条数 | 依据就绪 | 缺口 |\n|---|---|---|---|---|---|---|\n`+coverage.map(g=>`| ${g.id} | ${g.audience} | ${g.stage} | ${g.minItems} | ${g.planned} | ${g.evidenceReady} | ${g.gap} |`).join('\n')+`\n\n| 日期 | 所有计划工时 | 编辑容量 | 超额工时 |\n|---|---|---|---|\n`+days.map(d=>`| ${d.day} | ${fmt(d.hours)} | ${fmt(d.capacity)} | ${fmt(d.overload)} |`).join('\n')+`\n\n缺依据内容：${input.items.filter(i=>i.sourceIds.length===0).map(i=>i.id).join(',')||'无'}。缺容量或工作量时相应超额未知，不把未知当可发布。工时包含未就绪草案，渠道只为声明分类；条数不是触达、转化或质量KPI，不生成实际排期、发布、外发或供应商调用。\n`;
 return {coverage,days,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
