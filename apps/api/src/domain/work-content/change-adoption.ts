import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/adoption-candidates';
export function evaluateAdoption(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.cohorts.map(c=>c.id)).size!==input.cohorts.length)throw Error('DUPLICATE_COHORT');if(input.cohorts.some(c=>!sourceIds.has(c.sourceId)))throw Error('UNKNOWN_SOURCE');
 for(const c of input.cohorts){if(c.eligible!==null&&c.responded!==null&&c.responded>c.eligible||c.adopted!==null&&c.responded!==null&&c.adopted>c.responded)throw Error('COHORT_ORDER_INVALID');if(new Set(c.blockers.map(b=>b.id)).size!==c.blockers.length)throw Error('DUPLICATE_BLOCKER');}
 const rows=input.cohorts.map(c=>({...c,adoption:c.eligible===null||c.adopted===null?null:c.adopted/c.eligible,response:c.eligible===null||c.responded===null?null:c.responded/c.eligible,target:c.eligible===null?null:Math.ceil(c.eligible*c.targetFraction),gap:c.eligible===null||c.adopted===null?null:Math.max(0,Math.ceil(c.eligible*c.targetFraction)-c.adopted),unresolved:c.blockers.filter(b=>!b.resolved)}));
 const sum=(k:'eligible'|'responded'|'adopted')=>rows.some(c=>c[k]===null)?null:rows.reduce((n,c)=>n+c[k]!,0);const eligible=sum('eligible'),adopted=sum('adopted'),responded=sum('responded');
 const pooled=eligible===null||adopted===null?null:adopted/eligible,responseCoverage=eligible===null||responded===null?null:responded/eligible;
 const fmt=(x:number|null)=>x===null?'未知':Number(x.toFixed(6)).toString();
 const markdown='# 变革采用度与阻碍分层（D016，合成待复核）\n\n每群体eligible是分母；采用数不超过回应数，回应数不超过eligible。合计采用率按人数加权，未回应者不是已拒绝者。目标来自声明，不用固定评分替代。\n\n| 群体 | 采用率 | 回应覆盖 | 声明目标人数 | 目标缺口 | 未解决阻碍 | 来源 |\n|---|---|---|---|---|---|---|\n'+rows.map(c=>`| ${c.id} | ${fmt(c.adoption)} | ${fmt(c.response)} | ${fmt(c.target)} | ${fmt(c.gap)} | ${c.unresolved.map(b=>b.kind+':'+b.owner).join(',')||'无'} | ${c.sourceId} |`).join('\n')+`\n\n合计声明采用 ${fmt(adopted)}/${fmt(eligible)}；加权采用率 ${fmt(pooled)}；回应覆盖 ${fmt(responseCoverage)}。\n\n声明阻碍不推断个人意愿或绩效，不自动联系、排班、处分或发沟通消息；未知保留未知。\n`;
 return {rows,pooled,responseCoverage,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
