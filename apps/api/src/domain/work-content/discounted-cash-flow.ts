import {BusinessInput} from '@repo/contracts/valuation-candidates';
import {createHash} from 'node:crypto';
/** Finite caller-declared annual cash-flow scenario; no market data or investment recommendation. */
export function evaluateDiscountedCashFlow(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 const sorted=[...input.cashFlows].sort((a,b)=>a.period-b.period);
 if(sorted.some((c,i)=>c.period!==i+1))throw Error('NONCONTIGUOUS_OR_DUPLICATED_PERIOD');
 const rows=sorted.map(c=>({period:c.period,amount:c.amount,presentValue:c.amount===null||input.discountRate===null?null:c.amount/(1+input.discountRate)**c.period}));
 const discountedTerminal=input.terminalValue===null||input.discountRate===null?null:input.terminalValue/(1+input.discountRate)**sorted.length;
 const totalPresentValue=discountedTerminal===null||rows.some(r=>r.presentValue===null)?null:rows.reduce((s,r)=>s+r.presentValue!,discountedTerminal);
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 贴现现金流与情景（D052，合成、待复核）

${input.label}；币种 ${input.currency}；输入声明年度贴现率 ${fmt(input.discountRate)}。年末现金流按period贴现；期末价值只来自输入，不推导增长率。

| 年期 | 声明现金流 | 现值 |
|---|---|---|
`+rows.map(r=>`| ${r.period} | ${fmt(r.amount)} | ${fmt(r.presentValue)} |`).join('\n')+`\n\n期末价值现值 ${fmt(discountedTerminal)}；情景总现值 ${fmt(totalPresentValue)}。未知保留未知，不把缺失终值默认为零；现金流可为负；期间必须从1连续，无遗漏、重复或跨币种合并。未验证公司、行业、预测、资本成本或证券价格；不作买卖建议、专业估值结论或投资决策。\n`;
 return {rows,discountedTerminal,totalPresentValue,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
