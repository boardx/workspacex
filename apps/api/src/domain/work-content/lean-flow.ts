import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/lean-candidates';
export function evaluateLean(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.stages.map(s=>s.id)).size!==input.stages.length)throw Error('DUPLICATE_STAGE');if(input.stages.some(s=>!sourceIds.has(s.sourceId)))throw Error('UNKNOWN_SOURCE');
 const leadMinutes=input.stages.some(s=>s.touchMinutes===null||s.waitMinutes===null)?null:input.stages.reduce((n,s)=>n+s.touchMinutes!+s.waitMinutes!,0);
 const valueAddedMinutes=input.stages.some(s=>s.valueAdded&&s.touchMinutes===null)?null:input.stages.reduce((n,s)=>n+(s.valueAdded?s.touchMinutes!:0),0);
 const takt=input.demandUnits===null?null:input.availableMinutes/input.demandUnits;
 const rows=input.stages.map(s=>({...s,capacity:s.touchMinutes===null?null:input.availableMinutes*s.parallel/s.touchMinutes,exceedsTakt:takt===null||s.touchMinutes===null?null:s.touchMinutes/s.parallel>takt}));
 const efficiency=leadMinutes===null||valueAddedMinutes===null||leadMinutes===0?null:valueAddedMinutes/leadMinutes;
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 价值流与takt复核（D012，合成待复核）\n\n声明净可用时间/需求为takt；处理与等待合计为声明lead time。并行工位按显式数量折算周期，不等同实际稳定产能。\n\n| 工序 | 处理min | 等待min | 增值 | 并行 | 声明容量 | 超takt | 来源 |\n|---|---|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${fmt(r.touchMinutes)} | ${fmt(r.waitMinutes)} | ${r.valueAdded} | ${r.parallel} | ${fmt(r.capacity)} | ${r.exceedsTakt===null?'未知':r.exceedsTakt} | ${r.sourceId} |`).join('\n')+`\n\ntakt ${fmt(takt)} min/unit；lead time ${fmt(leadMinutes)} min；增值时间 ${fmt(valueAddedMinutes)} min；流动效率 ${fmt(efficiency)}。\n\n缺输入不当作零等待/零需求；未进行现场观察、稳态验证、人员排班或实际流程变更。\n`;
 return {rows,takt,leadMinutes,valueAddedMinutes,efficiency,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
