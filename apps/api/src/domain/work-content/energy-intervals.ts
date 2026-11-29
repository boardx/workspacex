import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/energy-candidates';
/** Nonoverlapping UTC load/price scenarios, not a forecast, tariff quote or dispatch instruction. */
export function evaluateEnergyIntervals(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const rows of [input.sources,input.intervals])if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('DUPLICATE_ID');
 const sorted=[...input.intervals].sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
 for(let i=1;i<sorted.length;i++)if(Date.parse(sorted[i]!.start)<Date.parse(sorted[i-1]!.start)+sorted[i-1]!.hours*3600000)throw Error('INTERVAL_OVERLAP');
 const rows=sorted.map(r=>({id:r.id,start:r.start,hours:r.hours,loadKw:r.loadKw,energyKwh:r.loadKw===null?null:r.loadKw*r.hours,cost:r.loadKw===null||r.pricePerMwh===null?null:r.loadKw*r.hours/1000*r.pricePerMwh}));
 const totalKwh=rows.every(r=>r.energyKwh!==null)?rows.reduce((s,r)=>s+r.energyKwh!,0):null;
 const knownCost=rows.reduce((s,r)=>s+(r.cost??0),0),totalCost=rows.every(r=>r.cost!==null)?knownCost:null;
 const peakKw=rows.every(r=>r.loadKw!==null)?Math.max(...rows.map(r=>r.loadKw!)):null;
 const weightedPricePerMwh=totalCost!==null&&totalKwh!==null&&totalKwh>0?totalCost/(totalKwh/1000):null;
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 负荷与电价成本（D059，合成、待复核）\n\n${input.currency}；输入负荷kW × 时长h = 电量kWh；电量/1000 × 声明价格每MWh。\n\n| 区间 | 起点 | 小时 | 电量kWh | 能量成本 |\n|---|---|---|---|---|\n`+rows.map(r=>`| ${r.id} | ${r.start} | ${fmt(r.hours)} | ${fmt(r.energyKwh)} | ${fmt(r.cost)} |`).join('\n')+`\n\n声明区间总电量kWh ${fmt(totalKwh)}；已知子集成本（非完整总额） ${fmt(knownCost)}；完整能量成本 ${fmt(totalCost)}；区间峰值kW ${fmt(peakKw)}；电量加权价格每MWh ${fmt(weightedPricePerMwh)}。\n\n只计算所列非重叠区间，未覆盖时间不外推。缺少负荷或价格时相应总额未知；零电量不计算加权价格。允许声明负电价，不代表实际结算。未含需量费、网络费、税、效率损耗或套利；不作预测、设备调度或交易，无外部调用。\n`;
 return {rows,totalKwh,knownCost,totalCost,peakKw,weightedPricePerMwh,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
