import {BusinessInput} from '@repo/contracts/traceability-candidates';
import {createHash} from 'node:crypto';
/** Declared reference coverage only; text is not semantically judged or treated as upstream truth. */
export function evaluateRequirementTrace(raw:unknown){
 const input=BusinessInput.parse(raw);
 if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 for(const list of [input.sources,input.needs,input.requirements,input.criteria])if(new Set(list.map(x=>x.id)).size!==list.length)throw Error('DUPLICATE_ID');
 const needs=new Set(input.needs.map(n=>n.id)),requirements=new Set(input.requirements.map(r=>r.id));
 for(const r of input.requirements)if(new Set(r.needIds).size!==r.needIds.length||r.needIds.some(n=>!needs.has(n)))throw Error('INVALID_NEED_REFERENCE');
 if(input.criteria.some(c=>!requirements.has(c.requirementId)))throw Error('ORPHAN_CRITERION');
 const rows=input.requirements.map(r=>{const criteria=input.criteria.filter(c=>c.requirementId===r.id),positive=criteria.some(c=>c.polarity==='positive'),negative=criteria.some(c=>c.polarity==='negative'),unknown=r.boundary==='unknown'||criteria.some(c=>c.polarity==='unknown');
  const status=unknown?'unknown-boundary-or-polarity':!positive?'missing-positive':r.boundary!=='none'&&!negative?'missing-negative-boundary-case':'declared-covered';
  return {id:r.id,needIds:r.needIds,positive,negative,status};
 });
 const needRows=input.needs.map(n=>{const linked=rows.filter(r=>r.needIds.includes(n.id));return {id:n.id,requirementIds:linked.map(r=>r.id),status:linked.length===0?'unaddressed':linked.some(r=>r.status.startsWith('unknown'))?'unknown':linked.every(r=>r.status==='declared-covered')?'declared-covered':'acceptance-gap'};});
 const covered=needRows.filter(r=>r.status==='declared-covered').length,coveragePercent=needRows.some(r=>r.status==='unknown')?null:Number((100*covered/needRows.length).toFixed(4));
 const markdown=`# 需求与验收追溯（D049，合成、待复核）\n\n${input.label}；仅检查声明的need→requirement→Given/When/Then引用、正反例覆盖，不证明自然语言完整性或专业质量。\n\n| 需求 | 对应需要 | 正例 | 负例 | 状态 |\n|---|---|---|---|---|\n`+rows.map(r=>`| ${r.id} | ${r.needIds.join(',')} | ${r.positive} | ${r.negative} | ${r.status} |`).join('\n')+'\n\n| 业务需要 | 需求引用 | 状态 |\n|---|---|---|\n'+needRows.map(r=>`| ${r.id} | ${r.requirementIds.join(',')||'无'} | ${r.status} |`).join('\n')+'\n\n| 验收条件 | 需求 | Given | When | Then | 极性（声明） |\n|---|---|---|---|---|---|\n'+input.criteria.map(c=>{const safe=(v:string)=>v.replaceAll('|','\\|').replace(/[\r\n]/g,' ');return `| ${c.id} | ${c.requirementId} | ${safe(c.given)} | ${safe(c.when)} | ${safe(c.then)} | ${c.polarity} |`;}).join('\n')+`\n\n声明覆盖 ${covered}/${needRows.length}；覆盖率 ${coveragePercent===null?'未知':coveragePercent+'%'}。权限/校验/外部边界必须有负例；未知不补成无边界。只检查验收条件的引用和声明，不实际执行这些条件；多条重复覆盖不重复增加需要分母，不生成优先级、KPI、批准或工作项。\n`;
 return {rows,needRows,covered,coveragePercent,sideEffects:[],markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
