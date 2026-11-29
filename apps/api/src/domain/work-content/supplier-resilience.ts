import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/sourcing-candidates';
/** Declared single-window contingency allocation, independent of dated stock netting or quote ranking. */
export function evaluateSourcing(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.suppliers.map(s=>s.id)).size!==input.suppliers.length)throw Error('DUPLICATE_SUPPLIER');if(input.suppliers.some(s=>!sourceIds.has(s.sourceId)))throw Error('UNKNOWN_SOURCE');
 const ids=new Set(input.suppliers.map(s=>s.id));if(new Set(input.disruptedIds).size!==input.disruptedIds.length||input.disruptedIds.some(id=>!ids.has(id)))throw Error('INVALID_DISRUPTION');
 const totalPlanned=input.suppliers.reduce((n,s)=>n+s.plannedUnits,0);if(input.requiredUnits!==null&&totalPlanned>input.requiredUnits)throw Error('OVER_ALLOCATED_BASELINE');if(input.suppliers.some(s=>s.capacity!==null&&s.capacity<s.plannedUnits))throw Error('CAPACITY_BELOW_BASELINE');
 const lost=input.suppliers.filter(s=>input.disruptedIds.includes(s.id)).reduce((n,s)=>n+s.plannedUnits,0),concentration=totalPlanned===0?null:input.suppliers.reduce((n,s)=>n+(s.plannedUnits/totalPlanned)**2,0);
 const unknown=input.requiredUnits===null||input.suppliers.some(s=>!input.disruptedIds.includes(s.id)&&s.capacity===null);
 const proposed=new Map(input.suppliers.map(s=>[s.id,input.disruptedIds.includes(s.id)?0:unknown?null:s.plannedUnits]));
 let deficit=unknown?null:input.requiredUnits!-input.suppliers.filter(s=>!input.disruptedIds.includes(s.id)).reduce((n,s)=>n+s.plannedUnits,0);
 if(deficit!==null)for(const s of [...input.suppliers].sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id))){if(input.disruptedIds.includes(s.id)||!s.backupAllowed)continue;const topup=Math.min(deficit,s.capacity!-s.plannedUnits);proposed.set(s.id,s.plannedUnits+topup);deficit-=topup;}
 const rows=input.suppliers.map(s=>({...s,disrupted:input.disruptedIds.includes(s.id),proposedUnits:proposed.get(s.id)!,topup:input.disruptedIds.includes(s.id)?0:proposed.get(s.id)===null?null:proposed.get(s.id)!-s.plannedUnits}));
 const coverage=unknown?null:input.requiredUnits!-deficit!,shortfall=deficit,status=unknown?'needs_capacity_or_demand_data':shortfall!>0?'uncovered_demand':'covered_in_declared_scenario';
 const fmt=(v:number|null)=>v===null?'未知':Number(v.toFixed(6)).toString();
 const markdown='# 多源供应中断额度与缺口（D020，合成待复核）\n\n同一声明容量窗口，基线额度不是库存或采购单。移除中断方额度后，只对允许备援者按声明优先次序填剩余容量，同优先级按ID稳定排序；不是成本最优或供货承诺。容量未知不默认零或无限。\n\n| 来源方 | 基线额度 | 中断 | 容量 | 优先次序 | 允许备援 | 场景额度 | 备援增加 | 来源 |\n|---|---|---|---|---|---|---|---|---|\n'+rows.map(s=>`| ${s.id} | ${s.plannedUnits} | ${s.disrupted} | ${fmt(s.capacity)} | ${s.priority} | ${s.backupAllowed} | ${fmt(s.proposedUnits)} | ${fmt(s.topup)} | ${s.sourceId} |`).join('\n')+`\n\n状态 ${status}；声明需求 ${fmt(input.requiredUnits)}；中断基线暴露 ${lost}；原分配份额平方和 ${fmt(concentration)}；场景覆盖 ${fmt(coverage)}；缺口 ${fmt(shortfall)}。\n\n`+'未分配基线需求也计入缺口。份额平方和只描述这组声明额度集中程度，不构成供应商信用/风险评级。不比较报价、不预测需求或按日净算库存，不联系供应方、改合同、发采购单或改库存。\n';
 return {rows,lost,concentration,coverage,shortfall,status,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
