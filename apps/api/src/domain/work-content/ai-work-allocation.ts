import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/allocation-candidates';
export function evaluateAllocation(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.tasks.map(t=>t.id)).size!==input.tasks.length)throw Error('DUPLICATE_TASK');if(input.tasks.some(t=>!sourceIds.has(t.sourceId)))throw Error('UNKNOWN_SOURCE');
 const rows=input.tasks.map(t=>{const gates=[t.simulationCapability,t.simulationDataAllowed,t.simulationReviewApproved],before=t.units===0?0:t.baselineMinutes===null?null:t.units*t.baselineMinutes;
 const mode=t.units===0?'no_declared_work':gates.includes(false)?'human_only_declared_block':gates.includes(null)?'needs_gate_evidence':[t.aiMinutes,t.reviewMinutes,t.setupMinutes].some(v=>v===null)?'needs_timing_data':'human_ai_review_scenario';
 const after=t.units===0?0:mode==='human_only_declared_block'?before:mode==='human_ai_review_scenario'?t.units*(t.aiMinutes!+t.reviewMinutes!)+t.setupMinutes!:null,review=t.units===0||mode==='human_only_declared_block'?0:mode==='human_ai_review_scenario'?t.units*t.reviewMinutes!:null;
 return {...t,mode,before,after,review,delta:before===null||after===null?null:before-after};});
 const sum=(key:'before'|'after'|'review')=>rows.some(r=>r[key]===null)?null:rows.reduce((n,r)=>n+r[key]!,0),before=sum('before'),after=sum('after'),review=sum('review'),delta=before===null||after===null?null:before-after;
 const fmt=(n:number|null)=>n===null?'未知':String(n);
 const markdown='# 声明人机复核工作量（D018，合成待复核）\n\n每项业务量×单项时间，AI方案另加复核和一次设置时间。三个simulation门只是场景声明，不能授予真实能力、数据权限或审批；未知门不自动放行。无业务量不启动方案。\n\n| 工作项 | 场景状态 | 原分钟 | 场景分钟 | AI新增复核分钟 | 分钟差（正为减少） | 来源 |\n|---|---|---|---|---|---|---|\n'+rows.map(t=>`| ${t.id} | ${t.mode} | ${fmt(t.before)} | ${fmt(t.after)} | ${fmt(t.review)} | ${fmt(t.delta)} | ${t.sourceId} |`).join('\n')+`\n\n合计原分钟 ${fmt(before)}；场景分钟 ${fmt(after)}；差 ${fmt(delta)}；AI新增复核 ${fmt(review)}。\n\n`+'时间增加不伪装收益，时间差不自动换算现金/裁员/岗位价值；未核验模型质量、真实权限或复核可行性。不调用模型、不分配真实人员或任务、不改审批/权限、不部署或外发。\n';
 return {rows,before,after,review,delta,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
