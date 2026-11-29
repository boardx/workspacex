/** D061/D062 local candidate business kernels. No installed role/Skill, source fetching,
 * policy approval, legal eligibility opinion, grant submission or external action. */
import {createHash} from 'node:crypto';
import {z} from 'zod';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),text=z.string().min(1).max(1000);
const safe=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export const PolicyOptionsInput=z.object({policyQuestion:text,options:z.array(z.object({id,cost:z.number().finite().nonnegative(),coverage:z.number().min(0).max(100)}).strict()).min(1).max(100),budget:z.number().finite().nonnegative(),sources:z.array(text).min(1).max(100)}).strict();
export function draftPolicyOptions(raw:unknown){
 const input=PolicyOptionsInput.parse(raw);if(new Set(input.options.map(o=>o.id)).size!==input.options.length)throw Error('DUPLICATE_POLICY_OPTION');
 const options=input.options.map(o=>({...o,withinDeclaredBudget:o.cost<=input.budget,budgetGap:Math.max(0,o.cost-input.budget),dominatedBy:input.options.filter(p=>p.id!==o.id&&p.cost<=o.cost&&p.coverage>=o.coverage&&(p.cost<o.cost||p.coverage>o.coverage)).map(p=>p.id)}));
 const feasible=options.filter(o=>o.withinDeclaredBudget);const bestCoverage=feasible.length?Math.max(...feasible.map(o=>o.coverage)):null;
 const highestCoverageWithinDeclaredBudget=feasible.filter(o=>o.coverage===bestCoverage).map(o=>o.id);
 const markdown=`# 政策选项备忘录（待人工审核）\n\n问题：${safe(input.policyQuestion)}\n\n声明预算：${input.budget}；成本单位须由使用者核实。覆盖率为输入声明百分比，未独立验证。\n\n| 选项 | 成本 | 覆盖率 | 预算内 | 预算缺口 | 被支配于 |\n|---|---|---|---|---|---|\n`+options.map(o=>`| ${safe(o.id)} | ${o.cost} | ${o.coverage}% | ${o.withinDeclaredBudget?'是':'否'} | ${o.budgetGap} | ${o.dominatedBy.map(safe).join(', ')} |`).join('\n')+`\n\n预算内声明覆盖率最高：${highestCoverageWithinDeclaredBudget.map(safe).join(', ')||'无可行选项'}。这不是政策批准或建议自动采纳。\n\n待核：公平性、执行风险、法律约束及其他未提供的影响均未知；不得将缺失影响视为零。\n\n声明来源（未抓取/认证）：${input.sources.map(safe).join(', ')}\n`;
 return {roleRef:'D061' as const,status:'draft' as const,humanReviewRequired:true,options,highestCoverageWithinDeclaredBudget,unknownImpacts:['equity','implementation_risk','legal_constraints'],sources:input.sources,markdown,contentHash:hash(markdown)};
}
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const n=Date.parse(v+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;},'invalid_calendar_date');
export const GrantProgramInput=z.object({programRef:id,startDate:date,deadline:date,requirements:z.array(id).min(1).max(100),applicant:z.record(z.string(),z.boolean().nullable()),milestones:z.array(z.object({id,days:z.number().int().min(0).max(3650),dependsOn:z.array(id).max(100)}).strict()).min(1).max(100)}).strict();
export function draftGrantProgram(raw:unknown){
 const input=GrantProgramInput.parse(raw);if(new Set(input.requirements).size!==input.requirements.length||new Set(input.milestones.map(m=>m.id)).size!==input.milestones.length)throw Error('DUPLICATE_REQUIREMENT_OR_MILESTONE');
 const checks=input.requirements.map(requirement=>({requirement,status:input.applicant[requirement]===true?'declared_met' as const:input.applicant[requirement]===false?'declared_not_met' as const:'evidence_missing' as const}));
 const eligibility=checks.some(c=>c.status==='declared_not_met')?'declared_ineligible' as const:checks.some(c=>c.status==='evidence_missing')?'undetermined' as const:'declared_conditions_met' as const;
 const byId=new Map(input.milestones.map(m=>[m.id,m])),visiting=new Set<string>(),ends=new Map<string,number>();
 function end(id:string):number{const cached=ends.get(id);if(cached!==undefined)return cached;const m=byId.get(id);if(!m)throw Error('UNKNOWN_MILESTONE_DEPENDENCY');if(visiting.has(id))throw Error('CYCLIC_MILESTONES');visiting.add(id);const start=m.dependsOn.length?Math.max(...m.dependsOn.map(end)):0;const value=start+m.days;visiting.delete(id);ends.set(id,value);return value;}
 const startMs=Date.parse(input.startDate+'T00:00:00Z'),deadlineMs=Date.parse(input.deadline+'T00:00:00Z');
 const iso=(day:number)=>new Date(startMs+day*86400000).toISOString().slice(0,10);
 const milestones=input.milestones.map(m=>{const finishDay=end(m.id),startDay=finishDay-m.days;return {...m,startDate:iso(startDay),finishDate:iso(finishDay),afterDeadline:startMs+finishDay*86400000>deadlineMs};});
 const markdown=`# 资助资格与里程碑草稿（待人工审核）\n\n项目：${safe(input.programRef)}；开始：${input.startDate}；截止：${input.deadline}。\n\n声明资格：${eligibility}。false与缺失证据独立列出；不是机构作出的资格决定，不提交申请。\n\n| 要求 | 声明/证据状态 |\n|---|---|\n`+checks.map(c=>`| ${safe(c.requirement)} | ${c.status} |`).join('\n')+'\n\n时程采用UTC日历天、前置完成后开始（可并行），不包含节假日或资源可用性。\n\n| 里程碑 | 前置 | 开始 | 完成 | 超期 |\n|---|---|---|---|---|\n'+milestones.map(m=>`| ${safe(m.id)} | ${m.dependsOn.map(safe).join(', ')} | ${m.startDate} | ${m.finishDate} | ${m.afterDeadline?'是':'否'} |`).join('\n')+'\n';
 return {roleRef:'D062' as const,status:'draft' as const,humanReviewRequired:true,eligibility,checks,milestones,calendarBasis:'UTC-calendar-days' as const,markdown,contentHash:hash(markdown)};
}
