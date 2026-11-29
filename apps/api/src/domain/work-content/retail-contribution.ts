import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/retail-candidates';
const boundedRatio=(n:number|null,d:number|null)=>{if(n===null||d===null||d===0)return null;const value=n/d;if(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)throw Error('NUMERIC_RANGE_EXCEEDED');return value;};
export function evaluateRetail(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.skus.map(s=>s.id)).size!==input.skus.length)throw Error('DUPLICATE_SKU');if(input.skus.some(s=>!sourceIds.has(s.sourceId)))throw Error('UNKNOWN_SOURCE');
 const rows=input.skus.map(s=>{if(s.soldUnits!==null&&s.returnedUnits!==null&&s.returnedUnits>s.soldUnits)throw Error('RETURNS_EXCEED_SALES');if(s.unitCost!==null&&s.recoveryPerReturn!==null&&s.recoveryPerReturn>s.unitCost)throw Error('RECOVERY_EXCEEDS_COST');
 const gross=s.soldUnits===null||s.unitPrice===null?null:s.soldUnits*s.unitPrice;if(gross!==null&&s.discount!==null&&s.discount>gross)throw Error('DISCOUNT_EXCEEDS_GROSS');
 const netBeforeRefund=gross===null||s.discount===null?null:gross-s.discount;if(netBeforeRefund!==null&&s.refund!==null&&s.refund>netBeforeRefund)throw Error('REFUND_EXCEEDS_NET_SALES');
 const revenue=netBeforeRefund===null||s.refund===null?null:netBeforeRefund-s.refund;
 const recovered=s.returnedUnits===0?0:s.returnedUnits===null||s.recoveryPerReturn===null?null:s.returnedUnits*s.recoveryPerReturn;
 const netCost=s.soldUnits===null||s.unitCost===null||recovered===null?null:s.soldUnits*s.unitCost-recovered;
 const contribution=revenue===null||netCost===null||s.fulfillment===null||s.fees===null?null:revenue-netCost-s.fulfillment-s.fees;
 if([gross,revenue,recovered,netCost,contribution].some(v=>v!==null&&(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER)))throw Error('NUMERIC_RANGE_EXCEEDED');
 return {...s,gross,revenue,recovered,netCost,contribution,rate:boundedRatio(contribution,revenue)};});
 const total=(k:'revenue'|'contribution')=>rows.some(s=>s[k]===null)?null:rows.reduce((n,s)=>n+s[k]!,0);const revenue=total('revenue'),contribution=total('contribution'),rate=boundedRatio(contribution,revenue);
 if([revenue,contribution].some(v=>v!==null&&(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER)))throw Error('NUMERIC_RANGE_EXCEEDED');
 const fmt=(x:number|null)=>x===null?'未知':Number(x.toFixed(6)).toString();
 const markdown='# 同批零售贡献与退货成本（D021，合成待复核）\n\n仅同一销售批次、同声明币种和未含税口径；退款含声明让价，退货不自动视为全额可回收库存。成本回收必须单独声明且不高于原成本。\n\n| SKU | 折前销售 | 退款后收入 | 声明退货成本回收 | 净货品成本 | 贡献 | 贡献率 | 来源 |\n|---|---|---|---|---|---|---|---|\n'+rows.map(s=>`| ${s.id} | ${fmt(s.gross)} | ${fmt(s.revenue)} | ${fmt(s.recovered)} | ${fmt(s.netCost)} | ${fmt(s.contribution)} | ${fmt(s.rate)} | ${s.sourceId} |`).join('\n')+`\n\n合计收入 ${fmt(revenue)}；贡献 ${fmt(contribution)}；整体贡献率 ${fmt(rate)}；币种 ${input.currency}。\n\n贡献扣除净货品成本、声明履约成本和支付费，不等同会计利润或现金余额；未知不按零，整体比率不平均SKU比率。未发退款、改价格或库存，不外发。\n`;
 return {rows,revenue,contribution,rate,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
