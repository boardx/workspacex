import {BusinessInput} from '@repo/contracts/learning-candidates';
import {createHash} from 'node:crypto';
const levels=['remember','understand','apply','analyze','evaluate','create'] as const;
/** Alignment evidence on declared taxonomy only; never a learner proficiency or learning-impact claim. */
export function evaluateLearningAlignment(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const xs of [input.sources,input.objectives,input.activities,input.assessments])if(new Set(xs.map(x=>x.id)).size!==xs.length)throw Error('DUPLICATE_ID');
 const ids=new Set(input.objectives.map(o=>o.id));
 for(const a of [...input.activities,...input.assessments])if(new Set(a.objectiveIds).size!==a.objectiveIds.length||a.objectiveIds.some(id=>!ids.has(id)))throw Error('INVALID_OBJECTIVE_REFERENCE');
 const rows=input.objectives.map(o=>{const activities=input.activities.filter(a=>a.objectiveIds.includes(o.id)),assessments=input.assessments.filter(a=>a.objectiveIds.includes(o.id));
  const adequacy=(items:typeof assessments)=>o.level!==null&&items.some(a=>a.level!==null&&levels.indexOf(a.level)>=levels.indexOf(o.level!));
  const activityAligned=adequacy(activities),assessmentAligned=adequacy(assessments);
  const status=o.level===null?'unknown-objective-level':activities.length===0?'missing-activity':assessments.length===0?'missing-assessment':activityAligned&&assessmentAligned?'declared-aligned':activities.some(a=>a.level===null)||assessments.some(a=>a.level===null)?'unknown-evidence-level':'below-objective-level';
  return {id:o.id,weight:o.weight,level:o.level,status,activityIds:activities.map(a=>a.id),assessmentIds:assessments.map(a=>a.id)};
 });
 const totalWeight=rows.reduce((n,r)=>n+r.weight,0),alignedWeight=rows.filter(r=>r.status==='declared-aligned').reduce((n,r)=>n+r.weight,0);
 const unknown=rows.some(r=>r.status.startsWith('unknown')),coveragePercent=unknown?null:Number((100*alignedWeight/totalWeight).toFixed(4));
 const totalActivityMinutes=input.activities.some(a=>a.minutes===null)?null:input.activities.reduce((n,a)=>n+a.minutes!,0);
 const markdown=`# 学习目标与评估覆盖（D047，合成、待复核）\n\n${input.label}；按声明的六级认知层级比较活动与评估，较高层级不自动证明教学质量。\n\n| 目标 | 层级 | 权重 | 活动 | 评估 | 状态 |\n|---|---|---|---|---|---|\n`+rows.map(r=>`| ${r.id} | ${r.level??'未知'} | ${r.weight} | ${r.activityIds.join(',')||'无'} | ${r.assessmentIds.join(',')||'无'} | ${r.status} |`).join('\n')+`\n\n声明对齐权重 ${alignedWeight}/${totalWeight}；覆盖率 ${coveragePercent===null?'未知':coveragePercent+'%'}；活动总分钟 ${totalActivityMinutes??'未知'}。\n\n同一活动仅计时一次，引用多个目标不重复计时；目标权重各计一次，不把多个测题重复加分。缺评估、低层级、未知层级分别保留。此为设计覆盖，不是成绩、通过率或真实学习成效；不发布课程、不写LMS、不发送学员消息。\n`;
 return {rows,totalWeight,alignedWeight,coveragePercent,totalActivityMinutes,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
