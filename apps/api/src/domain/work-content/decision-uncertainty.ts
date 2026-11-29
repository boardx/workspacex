import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/decision-candidates';
export function evaluateDecision(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.states.map(s=>s.id)).size!==input.states.length||new Set(input.options.map(o=>o.id)).size!==input.options.length)throw Error('DUPLICATE_ID');if(input.states.some(s=>!sourceIds.has(s.sourceId)))throw Error('UNKNOWN_SOURCE');
 const probabilitiesKnown=input.states.every(s=>s.probability!==null);const probabilitySum=input.states.reduce((n,s)=>n+(s.probability??0),0);
 if(probabilitySum>1+1e-9||(probabilitiesKnown&&Math.abs(probabilitySum-1)>1e-9))throw Error('INVALID_PROBABILITY_MASS');
 const ids=new Set(input.states.map(s=>s.id));for(const o of input.options)if(o.payoffs.length!==ids.size||new Set(o.payoffs.map(p=>p.stateId)).size!==ids.size||o.payoffs.some(p=>!ids.has(p.stateId)))throw Error('PAYOFF_MATRIX_INCOMPLETE');
 const bestByState=new Map(input.states.map(s=>{const values=input.options.map(o=>o.payoffs.find(p=>p.stateId===s.id)!.value);return [s.id,values.some(v=>v===null)?null:Math.max(...values as number[])];}));
 const rows=input.options.map(o=>{const values=o.payoffs.map(p=>p.value),complete=values.every(v=>v!==null);const expected=probabilitiesKnown&&complete?o.payoffs.reduce((n,p)=>n+p.value!*input.states.find(s=>s.id===p.stateId)!.probability!,0):null;const regrets=o.payoffs.map(p=>p.value===null||bestByState.get(p.stateId)===null?null:bestByState.get(p.stateId)!-p.value);return {id:o.id,expected,worst:complete?Math.min(...values as number[]):null,best:complete?Math.max(...values as number[]):null,maxRegret:regrets.some(v=>v===null)?null:Math.max(...regrets as number[])};});
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 概率与后悔值复核（D017，合成待复核）\n\n同一声明效用单位，按逐状态收益表计算期望值与最坏/最好、最大后悔值。缺概率不补齐，不据缺损收益选赢家。\n\n| 选项 | 期望效用 | 最坏 | 最好 | 最大后悔值 |\n|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${fmt(r.expected)} | ${fmt(r.worst)} | ${fmt(r.best)} | ${fmt(r.maxRegret)} |`).join('\n')+`\n\n声明单位 ${input.unit}；已声明概率质量 ${fmt(probabilitySum)}；概率完整 ${probabilitiesKnown}。状态来源：${input.states.map(s=>s.id+'@'+s.sourceId).join(',')}。\n\n仅声明情景算术，非概率估计、投资建议或授权决策；不实际执行任一选项。\n`;
 return {rows,probabilitySum,probabilitiesKnown,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
