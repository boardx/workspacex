import {createHash} from 'node:crypto';
import {BusinessInput} from '@repo/contracts/talent-candidates';
export function evaluateTalent(raw:unknown){
 const input=BusinessInput.parse(raw);if(input.sourceProjectId!==input.projectId||input.sources.some(s=>s.sourceProjectId!==input.projectId))throw Error('DECLARED_SCOPE_REFUSED');
 const sourceIds=new Set(input.sources.map(s=>s.id));if(sourceIds.size!==input.sources.length)throw Error('DUPLICATE_SOURCE');
 if(new Set(input.requirements.map(x=>x.id)).size!==input.requirements.length||new Set(input.evidence.map(x=>x.id)).size!==input.evidence.length)throw Error('DUPLICATE_TALENT_ENTITY');const ids=new Set(input.requirements.map(x=>x.id));if([...input.requirements,...input.evidence].some(x=>!sourceIds.has(x.sourceId)))throw Error('UNKNOWN_SOURCE');if(input.evidence.some(x=>!ids.has(x.requirementId)))throw Error('UNKNOWN_REQUIREMENT');if(new Set(input.evidence.map(x=>x.requirementId)).size!==input.evidence.length)throw Error('AMBIGUOUS_CAPABILITY_EVIDENCE');
 const rows=input.requirements.map(r=>{const e=input.evidence.find(x=>x.requirementId===r.id),level=e?.level??null,gap=level===null?null:Math.max(0,r.target-level),status=gap===null?'evidence_unknown':gap===0?'declared_target_met':'development_gap';return {id:r.id,essential:r.essential,target:r.target,level,gap,status,evidenceSourceId:e?.sourceId??null};});
 const status=rows.some(r=>r.essential&&r.status==='development_gap')?'essential_gap':rows.some(r=>r.essential&&r.status==='evidence_unknown')?'essential_evidence_unknown':'declared_essential_targets_met';
 const markdown='# 岗位能力证据差距（D010，合成待复核）\n\n同一岗位版本 '+input.jobVersion+'，只比较明确的0–5等级声明，不从姓名/学历/敏感属性推断能力。每要求至多一条可归因证据；缺证据或等级未知不按0分。\n\n| 要求 | 必需 | 目标 | 声明等级 | 差距 | 状态 | 证据来源 |\n|---|---|---|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${r.essential} | ${r.target} | ${r.level??'未知'} | ${r.gap??'未知'} | ${r.status} | ${r.evidenceSourceId??'无'} |`).join('\n')+'\n\n状态 '+status+'。可据差距安排人工核实或学习，不是人员排名、招聘/晋升/解聘建议、真实能力认证或绩效结论。不读取简历/人事系统，不外发或作雇佣决定。\n';
 return {rows,status,markdown,contentHash:createHash('sha256').update(markdown).digest('hex')};
}
