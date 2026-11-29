import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/claims-candidates';
export function evaluateClaims(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(!sourceIds.has(input.policySourceId)||input.claims.some(x=>!sourceIds.has(x.sourceId)))throw Error('UNKNOWN_SOURCE');if(new Set(input.claims.map(x=>x.id)).size!==input.claims.length)throw Error('DUPLICATE_CLAIM');
 const uncertain=input.claims.some(c=>c.coverageDeclared===null||c.coverageDeclared===true&&c.loss===null);let remaining=input.aggregateLimit;
 const rows=input.claims.map(c=>{const eligible=c.coverageDeclared===false?0:c.coverageDeclared===null||c.loss===null?null:Math.min(Math.max(0,c.loss-input.deductible),input.perClaimLimit);const allocated=uncertain?null:Math.min(eligible!,remaining);if(allocated!==null)remaining-=allocated;return {...c,eligible,allocated,status:c.coverageDeclared===false?'declared_excluded':c.coverageDeclared===null?'coverage_unknown':c.loss===null?'loss_unknown':'declared_calculation_only'};});
 const total=uncertain?null:input.aggregateLimit-remaining;const fmt=(x:number|null)=>x===null?'未知':String(x);
 const markdown='# 声明损失免赔与限额分层（D023，合成待复核）\n\n金额为同币种 '+input.currency+' 的整数最小货币单位。声明免赔 '+input.deductible+'，每项上限 '+input.perClaimLimit+'，累计上限 '+input.aggregateLimit+'。按输入显式顺序分配累计额度，不推断法律优先顺序；任一相关损失/保障未知，则全组累计分配未知，不能跳过未知项抢占额度。\n\n| 损失项 | 声明损失 | 单项免赔后限额内 | 累计分配 | 状态 | 来源 |\n|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${fmt(r.loss)} | ${fmt(r.eligible)} | ${fmt(r.allocated)} | ${r.status} | ${r.sourceId} |`).join('\n')+'\n\n总声明分配 '+fmt(total)+'；剩余额度 '+fmt(uncertain?null:remaining)+'。\n\ncoverageDeclared是输入假设，不核真实保单条款、法律责任或欺诈，不构成保障/赔付认定或报价，不提交理赔、付款、联系客户或写保险系统。单项合计不等于累计可赔。\n';
 return {rows,total,remaining:uncertain?null:remaining,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
