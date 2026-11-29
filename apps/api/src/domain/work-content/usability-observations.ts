import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/usability-candidates';
/** Observed task denominators, missingness and declared evidence. No inference of unobserved user behavior. */
export function evaluateUsability(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const ids of [input.participants,input.tasks.map(t=>t.id),input.issues.map(i=>i.id),input.sources.map(s=>s.id)])if(new Set(ids).size!==ids.length)throw Error('DUPLICATE_ID');
 const participants=new Set(input.participants),issues=new Set(input.issues.map(i=>i.id)),sources=new Set(input.sources.map(s=>s.id));
 if(input.issues.some(i=>i.sourceIds.some(s=>!sources.has(s))))throw Error('UNKNOWN_SOURCE');
 const rows=input.tasks.map(t=>{
  if(new Set(t.observations.map(o=>o.participantId)).size!==t.observations.length)throw Error('DUPLICATE_PARTICIPANT_TASK');
  if(t.observations.some(o=>!participants.has(o.participantId)||new Set(o.issueIds).size!==o.issueIds.length||o.issueIds.some(i=>!issues.has(i))))throw Error('UNKNOWN_OBSERVATION_REFERENCE');
  const successes=t.observations.filter(o=>o.outcome==='success'),failures=t.observations.filter(o=>o.outcome==='failure').length;
  const unknown=input.participants.length-successes.length-failures;
  const times=successes.flatMap(o=>o.seconds===null?[]:[o.seconds]).sort((a,b)=>a-b),n=times.length;
  const median=n===0?null:n%2?times[(n-1)/2]!:(times[n/2-1]!+times[n/2]!)/2;
  return {taskId:t.id,successes:successes.length,failures,unknown,knownRate:successes.length+failures===0?null:successes.length/(successes.length+failures),completeRate:unknown?null:successes.length/input.participants.length,lower:successes.length/input.participants.length,upper:(successes.length+unknown)/input.participants.length,medianSuccessfulSeconds:median,timedSuccesses:n};
 });
 const issueRows=input.issues.map(i=>({...i,affectedParticipants:new Set(input.tasks.flatMap(t=>t.observations.filter(o=>o.issueIds.includes(i.id)).map(o=>o.participantId))).size}));
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(4)).toString();
 const markdown=`# 可用性观察与证据（D043，合成、待复核）\n\n声明参与者 ${participants.size} 人；只汇总明确观察，不推断未观察行为。\n\n| 任务 | 成功 | 失败 | 未知/未观察 | 已知分母完成率 | 全样本完成率 | 缺失上下界 | 已计时成功中位秒 | 计时成功数 |\n|---|---|---|---|---|---|---|---|---|\n`+rows.map(r=>`| ${r.taskId} | ${r.successes} | ${r.failures} | ${r.unknown} | ${fmt(r.knownRate)} | ${fmt(r.completeRate)} | ${fmt(r.lower)}–${fmt(r.upper)} | ${fmt(r.medianSuccessfulSeconds)} | ${r.timedSuccesses} |`).join('\n')+`\n\n问题证据：\n`+issueRows.map(i=>`- ${i.id}：声明严重度 ${i.severity}；去重受影响参与者 ${i.affectedParticipants}；来源 ${i.sourceIds.join(',')}`).join('\n')+`\n\n成功计时缺失不补零，失败计时不混入成功中位数；同一参与者跨任务重复问题只计一次。上下界为缺失结果的算术边界，不是置信区间、群体推断或业务提升。严重度和证据由输入声明，未访谈、抓取或联系真人。\n`;
 return {rows,issueRows,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
