import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/oee-candidates';
export function evaluateOee(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(!sourceIds.has(input.sourceId))throw Error('UNKNOWN_SOURCE');
 const {plannedMinutes:planned,downtimeMinutes:down,idealCycleMinutes:ideal,totalUnits:total,goodUnits:good}=input;
 if(planned!==null&&down!==null&&down>planned||total!==null&&good!==null&&good>total)throw Error('COUNTS_INCONSISTENT');
 const run=planned===null||down===null?null:planned-down,idealTotal=ideal===null||total===null?null:ideal*total;
 if(run!==null&&idealTotal!==null&&idealTotal>run+1e-9)throw Error('CAPACITY_UNREACHABLE');
 const ratio=(a:number|null,b:number|null)=>a===null||b===null||b===0?null:a/b;
 const availability=ratio(run,planned),performance=ratio(idealTotal,run),quality=ratio(good,total),oee=availability===null||performance===null||quality===null?null:availability*performance*quality;
 const performanceLoss=run===null||idealTotal===null?null:Math.max(0,run-idealTotal),qualityLoss=ideal===null||total===null||good===null?null:ideal*(total-good),goodIdeal=ideal===null||good===null?null:ideal*good;
 const fmt=(x:number|null)=>x===null?'未知':Number(x.toFixed(6)).toString();
 const markdown='# OEE与时间损失分解（D019，合成待复核）\n\n单台设备、单个声明计划窗口，理想周期单位min/件；计划时间必须已排除非计划开机时段。不可达性能不截成100%，而是拒绝输入。零分母和缺值保留未知。\n\n'+`设备 ${input.equipmentId}；可用率 ${fmt(availability)}；性能率 ${fmt(performance)}；质量率 ${fmt(quality)}；OEE ${fmt(oee)}。\n\n计划min ${fmt(planned)} = 停机损失 ${fmt(down)} + 性能损失 ${fmt(performanceLoss)} + 质量损失 ${fmt(qualityLoss)} + 良品理想时间 ${fmt(goodIdeal)}（仅全部已知时核对）。\n\n运行min ${fmt(run)}；总产量 ${fmt(total)}；良品 ${fmt(good)}；来源 ${input.sourceId}。\n\n`+'声明数据未对接设备或MES，不证明故障原因、维护计划或真实产能，不调整生产、采购或排班。\n';
 return {run,availability,performance,quality,oee,performanceLoss,qualityLoss,goodIdeal,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
