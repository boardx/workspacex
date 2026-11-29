import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/assessment-candidates';
export function evaluateAssessment(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.items.map(i=>i.id)).size!==input.items.length||new Set(input.learners.map(l=>l.id)).size!==input.learners.length)throw Error('DUPLICATE_ITEM_OR_LEARNER');if(input.items.some(i=>!sourceIds.has(i.sourceId)))throw Error('UNKNOWN_SOURCE');
 const ids=new Set(input.items.map(i=>i.id));for(const l of input.learners)if(l.responses.length!==ids.size||new Set(l.responses.map(r=>r.itemId)).size!==l.responses.length||l.responses.some(r=>!ids.has(r.itemId)))throw Error('RESPONSE_MATRIX_INCOMPLETE');
 const complete=input.learners.filter(l=>l.responses.every(r=>r.value!==null));
 const correlation=(xs:number[],ys:number[])=>{if(xs.length<2)return null;const mx=xs.reduce((a,b)=>a+b,0)/xs.length,my=ys.reduce((a,b)=>a+b,0)/ys.length;let cov=0,vx=0,vy=0;for(let i=0;i<xs.length;i++){const x=xs[i]!-mx,y=ys[i]!-my;cov+=x*y;vx+=x*x;vy+=y*y;}if(vx===0||vy===0)return null;const r=cov/Math.sqrt(vx*vy);if(!Number.isFinite(r)||Math.abs(r)>1+1e-12)throw Error('NUMERIC_RANGE_EXCEEDED');return Math.max(-1,Math.min(1,r));};
 const rows=input.items.map(item=>{const values=input.learners.map(l=>l.responses.find(r=>r.itemId===item.id)!.value),answered=values.filter((v):v is 0|1=>v!==null),correct=answered.reduce<number>((n,v)=>n+v,0),xs=complete.map(l=>l.responses.find(r=>r.itemId===item.id)!.value!),ys=complete.map(l=>l.responses.filter(r=>r.itemId!==item.id).reduce((n,r)=>n+r.value!,0));return {id:item.id,sourceId:item.sourceId,correct,answered:answered.length,missing:values.length-answered.length,facility:answered.length?correct/answered.length:null,itemRest:correlation(xs,ys)};});
 const fmt=(n:number|null)=>n===null?'未知':Number(n.toFixed(6)).toString();
 const markdown='# 合成二分作答题目统计（D026，待复核）\n\n题目答对比例以该题已作答人数为分母，缺答不算错；题余相关只用全题完整作答者，题余分数排除本题。少于2个完整样本或无变异时相关未知，不给虚假零相关或满分。\n\n| 题目 | 答对 | 已答 | 缺答 | 已答条件比例 | 完整样本题余相关 | 来源 |\n|---|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${r.correct} | ${r.answered} | ${r.missing} | ${fmt(r.facility)} | ${fmt(r.itemRest)} | ${r.sourceId} |`).join('\n')+`\n\n声明样本 ${input.learners.length}；全题完整样本 ${complete.length}。\n\n`+'这不是学习目标覆盖、IRT能力估计、信度效度认证或教学成效证明，不据小合成样本判题目好坏或学生能力。不输出个人成绩/通过判定、不写LMS、不发通知。\n';
 return {rows,completeCount:complete.length,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
