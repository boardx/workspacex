import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/flow-candidates';
export function evaluateFlow(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.items.map(m=>m.id)).size!==input.items.length)throw Error('DUPLICATE_ITEM');if(input.items.some(m=>!sourceIds.has(m.sourceId)))throw Error('UNKNOWN_SOURCE');
 const start=Date.parse(input.windowStart),end=Date.parse(input.asOf);if(start>=end)throw Error('WINDOW_ORDER_INVALID');
 for(const m of input.items){if(m.state==='open'&&m.finishedAt!==null)throw Error('STATE_TIME_INVALID');const a=m.startedAt===null?null:Date.parse(m.startedAt),b=m.finishedAt===null?null:Date.parse(m.finishedAt);if(a!==null&&a>end||b!==null&&b>end||a!==null&&b!==null&&b<a)throw Error('ITEM_TIME_INVALID');}
 const rows=input.items.map(m=>({...m,cycleHours:m.state==='done'&&m.startedAt!==null&&m.finishedAt!==null?(Date.parse(m.finishedAt)-Date.parse(m.startedAt))/3600000:null,ageHours:m.state==='open'&&m.startedAt!==null?(end-Date.parse(m.startedAt))/3600000:null}));
 const done=rows.filter(m=>m.state==='done'),completed=done.filter(m=>m.finishedAt!==null&&Date.parse(m.finishedAt)>=start),missingCompletion=done.some(m=>m.finishedAt===null);
 const cycles=completed.map(m=>m.cycleHours),completeCycles=!missingCompletion&&cycles.length>0&&cycles.every(v=>v!==null);const sorted=cycles.filter((v):v is number=>v!==null).sort((a,b)=>a-b);
 const median=completeCycles?(sorted.length%2?sorted[Math.floor(sorted.length/2)]!:(sorted[sorted.length/2-1]!+sorted[sorted.length/2]!)/2):null;
 const throughputPerDay=missingCompletion?null:completed.length/((end-start)/86400000),state=missingCompletion||completed.some(m=>m.cycleHours===null)||rows.some(m=>m.state==='open'&&m.ageHours===null)?'data_incomplete':'declared_snapshot_complete';
 const fmt=(x:number|null)=>x===null?'未知':Number(x.toFixed(6)).toString();
 const markdown='# Kanban流动与在制老化（D015，合成待复核）\n\n窗口按声明起点至asOf，含边界完成项；周期只使用窗口内已完成项，不把仍在制的年龄当周期，不用部分已知项冒充完整样本。\n\n'+`状态 ${state}；窗口完成 ${missingCompletion?'未知':completed.length}；每日吞吐 ${fmt(throughputPerDay)}；已完成周期中位数 ${fmt(median)} h。\n\n| 项目 | 声明状态 | 周期h | 在制年龄h | 来源 |\n|---|---|---|---|---|\n`+rows.map(m=>`| ${m.id} | ${m.state} | ${fmt(m.cycleHours)} | ${fmt(m.ageHours)} | ${m.sourceId} |`).join('\n')+'\n\n未完成项不预测交付日期，不由吞吐直接反推承诺、人员绩效或Little定律成立；不创建或移动真实任务卡。\n';
 return {rows,median,throughputPerDay,state,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
