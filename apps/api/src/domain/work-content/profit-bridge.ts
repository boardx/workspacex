import {BusinessInput} from '@repo/contracts/finance-candidates';
import {createHash} from 'node:crypto';
/** Single-product, sequential volume/price/unit-cost/fixed bridge in integer minor currency units. */
export function draftProfitBridge(raw:unknown){const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 const b=input.budget,a=input.actual,budgetProfit=(b.unitPrice-b.unitCost)*b.quantity-b.fixedCost;
 const known=Object.values(a).every(v=>v!==null);
 const actualProfit=known?(a.unitPrice!-a.unitCost!)*a.quantity!-a.fixedCost!:null;
 const effects=known?{volume:(a.quantity!-b.quantity)*(b.unitPrice-b.unitCost),price:(a.unitPrice!-b.unitPrice)*a.quantity!,unitCost:(b.unitCost-a.unitCost!)*a.quantity!,fixedCost:b.fixedCost-a.fixedCost!}:null;
 const delta=actualProfit===null?null:actualProfit-budgetProfit,explained=effects?Object.values(effects).reduce((s,n)=>s+n,0):null;
 if(delta!==explained)throw Error('UNRECONCILED_BRIDGE');
 const val=(v:number|null)=>v===null?'未知':String(v);
 const markdown=`# 利润差异桥（D031，合成、待复核）\n\n${input.label}；币种 ${input.currency}；全部金额为最小货币单位，单一产品、同币种，未执行汇率/税务/会计判断。\n\n预算利润 ${budgetProfit}；实际利润 ${val(actualProfit)}；总差异 ${val(delta)}。\n\n`+(effects?Object.entries(effects).map(([k,v])=>`${k}: ${v}`).join('\n')+`\n解释合计 ${explained}；未解释差额 0。`:'实际字段缺失，整座桥不计算；不把未知当零。')+'\n\n分解顺序：先按预算贡献毛利计算数量，再用实际数量计算价格与单位成本，最后固定成本。不代表因果归因，不执行账务写入。\n';
 return {budgetProfit,actualProfit,delta,effects,explained,humanReviewRequired:true,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};}
