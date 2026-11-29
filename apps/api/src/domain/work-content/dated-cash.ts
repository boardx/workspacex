import {BusinessInput} from '@repo/contracts/treasury-candidates';
import {createHash} from 'node:crypto';
const day=(s:string)=>{const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw Error('INVALID_DATE');return s;};
/** End-of-day declared cash only; no intraday/FX/netting assumption or payment execution. */
export function projectCash(raw:unknown){const input=BusinessInput.parse(raw);day(input.asOf);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 if(new Set(input.sources.map(s=>s.id)).size!==input.sources.length||new Set(input.flows.map(f=>f.id)).size!==input.flows.length)throw Error('DUPLICATE_SOURCE_OR_FLOW');
 const grouped=new Map<string,typeof input.flows>();for(const f of input.flows){if(day(f.date)<input.asOf)throw Error('FLOW_BEFORE_ASOF');const a=grouped.get(f.date)??[];a.push(f);grouped.set(f.date,a);}
 let balance:number|null=input.openingCash;
 const rows=[...grouped].sort(([a],[b])=>a.localeCompare(b)).map(([date,flows])=>{const known=flows.every(f=>f.amount!==null);const inflows=known?flows.filter(f=>f.direction==='in').reduce((s,f)=>s+f.amount!,0):null,outflows=known?flows.filter(f=>f.direction==='out').reduce((s,f)=>s+f.amount!,0):null;balance=balance===null||!known?null:balance+inflows!-outflows!;const cash=balance as number|null;return {date,inflows,outflows,cash,gap:cash===null?null:Math.max(0,input.minimumCash-cash),status:cash===null?'unknown-cash':cash<0?'negative-cash':cash<input.minimumCash?'below-minimum':'above-minimum'};});
 const first=rows.find(r=>r.gap!==null&&r.gap>0);const openingGap=input.openingCash===null?null:Math.max(0,input.minimumCash-input.openingCash);
 const earliest=openingGap!==null&&openingGap>0?{date:input.asOf,gap:openingGap}:first;
 const markdown=`# 日期现金缺口（D033，合成、待复核）\n\n${input.label}；币种 ${input.currency}；金额为最小货币单位；截至 ${input.asOf} 期初现金 ${input.openingCash??'未知'}；最低现金 ${input.minimumCash}；期初缺口 ${openingGap??'未知'}。\n\n| 日期 | 流入 | 流出 | 日终现金 | 最低余额缺口 | 状态 |\n|---|---|---|---|---|---|\n`+rows.map(r=>`| ${r.date} | ${r.inflows??'未知'} | ${r.outflows??'未知'} | ${r.cash??'未知'} | ${r.gap??'未知'} | ${r.status} |`).join('\n')+`\n\n最早已知期间缺口：${earliest?earliest.date+' / '+earliest.gap:'无已知缺口'}。`+(rows.some(r=>r.cash===null)||input.openingCash===null?' 数据未知不能视为现金充足。':'')+'\n同日流量按日终净额汇总，不证明日内流动性；后期流入不能抹去早期缺口。不承诺融资、不发起付款、不连接银行。\n';
 return {rows,openingGap,firstKnownGap:earliest??null,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};}
