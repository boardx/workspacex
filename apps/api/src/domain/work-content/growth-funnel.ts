import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/growth-candidates';
export function evaluateGrowth(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.channels.map(c=>c.id)).size!==input.channels.length)throw Error('DUPLICATE_CHANNEL');if(input.channels.some(c=>!sourceIds.has(c.sourceId)))throw Error('UNKNOWN_SOURCE');
 for(const c of input.channels)for(const [a,b] of [[c.clicks,c.impressions],[c.leads,c.clicks],[c.conversions,c.leads]])if(a!==null&&b!==null&&a!>b!)throw Error('FUNNEL_ORDER_INVALID');
 const ratio=(a:number|null,b:number|null)=>a===null||b===null||b===0?null:a/b;
 const rows=input.channels.map(c=>({...c,ctr:ratio(c.clicks,c.impressions),leadRate:ratio(c.leads,c.clicks),conversionRate:ratio(c.conversions,c.leads),cpa:ratio(c.spend,c.conversions),roas:ratio(c.revenue,c.spend)}));
 const total=(k:'spend'|'revenue'|'conversions')=>input.channels.some(c=>c[k]===null)?null:input.channels.reduce((n,c)=>n+c[k]!,0);
 const totals={spend:total('spend'),revenue:total('revenue'),conversions:total('conversions')};const totalCpa=ratio(totals.spend,totals.conversions),totalRoas=ratio(totals.revenue,totals.spend);
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 渠道漏斗与获客成本（D004，合成待复核）\n\n同一声明币种与口径，已知漏斗不能出现后级大于前级；零分母或缺值保留未知，不平均各渠道比率来代替总比率。\n\n| 渠道 | CTR | lead/click | conversion/lead | 声明花费 | CPA | ROAS | 来源 |\n|---|---|---|---|---|---|---|---|\n'+rows.map(c=>`| ${c.id} | ${fmt(c.ctr)} | ${fmt(c.leadRate)} | ${fmt(c.conversionRate)} | ${fmt(c.spend)} | ${fmt(c.cpa)} | ${fmt(c.roas)} | ${c.sourceId} |`).join('\n')+`\n\n完整总花费 ${fmt(totals.spend)} ${input.currency}；完整转化 ${fmt(totals.conversions)}；总体CPA ${fmt(totalCpa)}；总体ROAS ${fmt(totalRoas)}。\n\n声明数据未核验，不证明渠道因果贡献、增量效果或利润，不下单投放、不追踪真实用户或外发。\n`;
 return {rows,totals,totalCpa,totalRoas,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
