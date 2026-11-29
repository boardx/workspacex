import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/redesign-candidates';
export function evaluateRedesign(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(input.baseline.id===input.proposal.id)throw Error('SCENARIOS_NOT_DISTINCT');if(!sourceIds.has(input.costSourceId))throw Error('UNKNOWN_SOURCE');
 for(const f of [input.baseline,input.proposal]){if(new Set(f.steps.map(s=>s.id)).size!==f.steps.length)throw Error('DUPLICATE_STEP');if(f.steps.some(s=>!sourceIds.has(s.sourceId)))throw Error('UNKNOWN_SOURCE');}
 const lead=(f:typeof input.baseline)=>f.steps.some(s=>s.touchMinutes===null||s.waitMinutes===null)?null:f.steps.reduce((n,s)=>n+s.touchMinutes!+s.waitMinutes!,0);
 const baselineLead=lead(input.baseline),proposalLead=lead(input.proposal),leadSaved=baselineLead===null||proposalLead===null?null:baselineLead-proposalLead;
 const costSaved=input.baseline.costPerCase===null||input.proposal.costPerCase===null?null:input.baseline.costPerCase-input.proposal.costPerCase;
 const periodSavings=costSaved===null||input.casesPerPeriod===null?null:costSaved*input.casesPerPeriod;
 const paybackPeriods=periodSavings===null||input.upfrontCost===null||periodSavings<=0?null:input.upfrontCost/periodSavings;
 const breakEvenCases=costSaved===null||input.upfrontCost===null||costSaved<=0?null:input.upfrontCost/costSaved;
 const recovery=periodSavings===null||input.upfrontCost===null?'unknown':periodSavings<=0?'not_recouped_from_declared_savings':'declared_positive_savings';
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 流程改造差量与回本边界（D014，合成待复核）\n\n声明串行路径的处理+等待仅表示交付时间，不将节省时间自动换算为现金或裁员；货币成本来自单独声明，未含折现、融资或风险修正。\n\n| 情景 | lead min | 声明每案成本 |\n|---|---|---|\n'+`| ${input.baseline.id} | ${fmt(baselineLead)} | ${fmt(input.baseline.costPerCase)} |\n| ${input.proposal.id} | ${fmt(proposalLead)} | ${fmt(input.proposal.costPerCase)} |`+`\n\n每案lead节省 ${fmt(leadSaved)} min；每案成本节省 ${fmt(costSaved)} ${input.currency}；每期声明节省 ${fmt(periodSavings)}；简单回本期 ${fmt(paybackPeriods)}；回本案量 ${fmt(breakEvenCases)}；回本状态 ${recovery}。成本来源 ${input.costSourceId}。\n\n缺成本或案量不算作盈利；无正节省不声称能回本。未执行流程改造、自动化采购、角色重组或真实预算变更。\n`;
 return {baselineLead,proposalLead,leadSaved,costSaved,periodSavings,paybackPeriods,breakEvenCases,recovery,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
