import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/logistics-candidates';
export function evaluateLogistics(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.stops.map(s=>s.id)).size!==input.stops.length)throw Error('DUPLICATE_STOP');if(input.stops.some(s=>!sourceIds.has(s.sourceId)||s.windowOpen>s.windowClose))throw Error('INVALID_STOP_REFERENCE_OR_WINDOW');
 if(input.initialLoad>input.capacity)throw Error('INITIAL_LOAD_EXCEEDS_CAPACITY');
 let minute:number|null=input.startMinute,load=input.initialLoad;
 const rows=input.stops.map(s=>{const arrival=minute===null||s.travelMinutes===null?null:minute+s.travelMinutes;const serviceStart=arrival===null?null:Math.max(arrival,s.windowOpen);minute=serviceStart===null?null:serviceStart+s.serviceMinutes;load+=s.loadDelta;if(load<0)throw Error('NEGATIVE_LOAD');return {...s,arrival,serviceStart,departure:minute,load,overload:Math.max(0,load-input.capacity),lateMinutes:serviceStart===null?null:Math.max(0,serviceStart-s.windowClose)};});
 const knownViolation=rows.some(r=>r.overload>0||(r.lateMinutes!==null&&r.lateMinutes>0)),unknown=rows.some(r=>r.arrival===null);const status=knownViolation?'declared_infeasible':unknown?'unknown':'declared_feasible';
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 路线窗口与载重复核（D029，合成待复核）\n\n按声明站点顺序与相对起始日分钟计算到达、等待、服务及载重；不访问地图或声称全局最优。未知行驶时间传播到之后时刻，但载重仍独立校验。\n\n| 站点 | 到达min | 服务开始 | 离开min | 载重 | 超载 | 超窗min | 来源 |\n|---|---|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${fmt(r.arrival)} | ${fmt(r.serviceStart)} | ${fmt(r.departure)} | ${fmt(r.load)} | ${fmt(r.overload)} | ${fmt(r.lateMinutes)} | ${r.sourceId} |`).join('\n')+`\n\n声明路线结果 ${status}；容量 ${input.capacity}；最终时刻 ${fmt(minute)}。\n\n未核验实际交通、司机工时法规或承运商；不调度车辆、联系司机或写外部运输系统。\n`;
 return {rows,status,endMinute:minute,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
