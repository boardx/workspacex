import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/emissions-candidates';
/** Declared factor arithmetic only, not an independently verified emissions inventory. */
export function evaluateEmissions(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sources=new Set(input.sources.map(s=>s.id));
 for(const ids of [input.sources.map(s=>s.id),input.factors.map(f=>f.id),input.activities.map(a=>a.id)])if(new Set(ids).size!==ids.length)throw Error('DUPLICATE_ID');
 if(input.factors.some(f=>!sources.has(f.sourceId))||input.activities.some(a=>!sources.has(a.sourceId)))throw Error('UNKNOWN_SOURCE');
 const rows=input.activities.map(a=>{const factor=input.factors.find(f=>f.id===a.factorId);let reason:string|null=null;
 if(a.amount===null)reason='unknown_activity';else if(!factor)reason='missing_factor';else if(factor.activityUnit!==a.unit)reason='unit_mismatch';else if(factor.year!==a.year)reason='vintage_mismatch';
 const kg=reason===null?a.amount!*factor!.value*(factor!.outputUnit==='tCO2e'?1000:1):null;
 if(kg!==null&&!Number.isFinite(kg))throw Error('ARITHMETIC_OVERFLOW');
 return {...a,factorSource:factor?.sourceId??null,kgCO2e:kg,reason};});
 const knownKg=rows.reduce((s,r)=>s+(r.kgCO2e??0),0),unknown=rows.filter(r=>r.kgCO2e===null).map(r=>r.id),totalKg=unknown.length?null:knownKg;
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 声明排放因子账（D060，合成待复核）\n\n活动量×同年份同单位的显式因子；tCO2e转换为kgCO2e。不内置或臆测任何真实排放因子。\n\n| 活动 | 活动量 | 单位 | 年份 | 因子 | kgCO2e | 缺口 |\n|---|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${r.amount??'未知'} | ${r.unit} | ${r.year} | ${r.factorId??'未提供'} | ${fmt(r.kgCO2e)} | ${r.reason??'无'} |`).join('\n')+`\n\n已知小计 ${fmt(knownKg)} kgCO2e；完整总量 ${fmt(totalKg)} kgCO2e；完整总量吨 ${fmt(totalKg===null?null:totalKg/1000)} tCO2e。未知活动：${unknown.join(',')||'无'}。\n\n不是实际排放盘查、法规报告、碳抵消或ESG认证；未验证真实因子来源，不访问外部数据、不分发报告。\n`;
 return {rows,knownKg,totalKg,unknown,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
