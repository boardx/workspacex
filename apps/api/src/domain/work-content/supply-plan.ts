import {BusinessInput} from '@repo/contracts/supply-candidates';
import {createHash} from 'node:crypto';
const day=(s:string)=>{const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw Error('INVALID_CALENDAR_DATE');return d.getTime()/86400000;};
/** Original dated netting: negative balances carry backlog; later receipts never erase earlier shortages. */
export function draftSupplyPlan(raw:unknown){const input=BusinessInput.parse(raw),asOf=day(input.asOf);
 if(input.sourceProjectId!==input.projectId||input.periods.some(p=>p.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.periods.map(p=>p.id)).size!==input.periods.length||new Set(input.periods.map(p=>p.date)).size!==input.periods.length)throw Error('DUPLICATE_PLANNING_PERIOD');
 for(const p of input.periods)if(day(p.date)<asOf)throw Error('PERIOD_BEFORE_ASOF');
 let balance:number|null=input.openingStock;
 const rows=[...input.periods].sort((a,b)=>a.date.localeCompare(b.date)).map(p=>{balance=balance===null||p.demand===null?null:balance+p.receipts-p.demand;const projectedBalance=balance as number|null;return {date:p.date,demand:p.demand,receipts:p.receipts,projectedBalance,backlog:projectedBalance===null?null:Math.max(0,-projectedBalance),safetyGap:projectedBalance===null?null:Math.max(0,input.safetyStock-projectedBalance),status:projectedBalance===null?'needs-demand-data':projectedBalance<0?'stockout-projected':projectedBalance<input.safetyStock?'safety-gap-projected':'within-declared-safety'};});
 const first=rows.find(r=>r.safetyGap!==null&&r.safetyGap>0),orderBy=first?new Date((day(first.date)-input.leadDays)*86400000).toISOString().slice(0,10):null;
 const proposal=first?{shortageDate:first.date,quantity:first.safetyGap,orderBy,status:day(orderBy!)<asOf?'lead-time-too-late':'proposed-for-human-review'}:null;
 const number=(n:number|null)=>n===null?'未知':String(n);
 const markdown=`# 合成分期库存计划（D035，待人工复核）\n\nSKU ${input.sku}；评估日 ${input.asOf}；期初库存 ${number(input.openingStock)}；安全库存 ${input.safetyStock}；提前期 ${input.leadDays} 日。\n\n`+'负余额表示声明需求积压，会结转到后续期间；后来的收货不抹去较早的缺口。需求未知时不当作零，后续余额保持未知。不连接ERP，不创建采购单。\n\n| 日期 | 需求 | 收货 | 预计余额 | 积压 | 安全库存缺口 | 状态 |\n|---|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.date} | ${number(r.demand)} | ${r.receipts} | ${number(r.projectedBalance)} | ${number(r.backlog)} | ${number(r.safetyGap)} | ${r.status} |`).join('\n')+'\n\n'+(proposal?`最早缺口 ${proposal.shortageDate}；补充至安全库存的声明建议量 ${proposal.quantity}；按提前期应于 ${proposal.orderBy} 发起；状态 ${proposal.status}。仅针对最早缺口的候选动作，未自动加入上表收货，也不累加重复缺口。`:rows.some(r=>r.projectedBalance===null)?'需求资料不足，不能计算补货动作或据此认为无风险。':'基于声明数据未出现安全库存缺口；不自动创建采购。')+'\n';
 return {roleRef:'D035' as const,rows,proposal,humanReviewRequired:true,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};}
