/** Local business kernels for D063/D064 candidates. Not registered Skills/roles.
 * Consumes caller-supplied, already-authorized metadata; source bytes are not fetched
 * or authenticated here. No external write, audit opinion, approval or permission issuance. */
import {createHash} from 'node:crypto';
import {z} from 'zod';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const text=z.string().min(1).max(1000);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const safe=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export const ControlWorkpaperInput=z.object({workspaceId:id,engagementRef:id,controls:z.array(z.object({controlId:id,requiredFields:z.array(id).min(1)}).strict()).min(1),samples:z.array(z.object({sampleId:id,controlId:id,evidence:z.object({workspaceId:id,sourceRef:text,contentHash:digest,fields:z.record(z.string(),z.string())}).strict().nullable()}).strict()).min(1)}).strict();
export function draftControlWorkpaper(raw:unknown){
 const input=ControlWorkpaperInput.parse(raw);const controls=new Map(input.controls.map(c=>[c.controlId,c]));
 if(controls.size!==input.controls.length||new Set(input.samples.map(s=>s.sampleId)).size!==input.samples.length)throw Error('DUPLICATE_CONTROL_OR_SAMPLE');
 const results=input.samples.map(sample=>{
  const control=controls.get(sample.controlId);if(!control)throw Error('UNKNOWN_CONTROL');
  if(!sample.evidence)return {sampleId:sample.sampleId,controlId:sample.controlId,status:'not_testable' as const,reason:'EVIDENCE_MISSING',missingFields:[...control.requiredFields],sources:[]};
  if(sample.evidence.workspaceId!==input.workspaceId)return {sampleId:sample.sampleId,controlId:sample.controlId,status:'not_testable' as const,reason:'EVIDENCE_SCOPE_DENIED',missingFields:[],sources:[]};
  const missingFields=control.requiredFields.filter(k=>!sample.evidence!.fields[k]?.trim());
  return {sampleId:sample.sampleId,controlId:sample.controlId,status:missingFields.length?'exception' as const:'fields_present_for_sample' as const,reason:missingFields.length?'REQUIRED_FIELDS_MISSING':'DECLARED_FIELD_CHECKS_ONLY',missingFields,sources:[{sourceRef:sample.evidence.sourceRef,contentHash:sample.evidence.contentHash}]};
 });
 const markdown=`# 控制测试底稿（待人工审核）\n\n委托：${safe(input.engagementRef)}\n\n本底稿只核验声明的样本字段和来源，不构成控制有效性或审计意见。\n\n| 样本 | 控制 | 检查结果 | 缺失字段 | 来源 |\n|---|---|---|---|---|\n`+results.map(r=>`| ${safe(r.sampleId)} | ${safe(r.controlId)} | ${r.status} / ${r.reason} | ${r.missingFields.map(safe).join(', ')} | ${r.sources.map(s=>`${safe(s.sourceRef)} (${s.contentHash})`).join(', ')} |`).join('\n')+'\n';
 return {roleRef:'D063' as const,status:'draft' as const,humanReviewRequired:true,results,markdown,contentHash:hash(markdown)};
}
const score=z.number().int().min(1).max(5);
export const RiskRegisterInput=z.object({workspaceId:id,registerRef:id,appetite:z.object({lowMax:z.number().int().min(1).max(25),mediumMax:z.number().int().min(1).max(25)}).strict(),risks:z.array(z.object({riskId:id,description:text,sourceRef:text,likelihood:score,impact:score,ownerRef:id.nullable(),residual:z.object({likelihood:score,impact:score,evidenceRef:text}).strict().nullable()}).strict()).min(1)}).strict();
export function draftEnterpriseRiskRegister(raw:unknown){
 const input=RiskRegisterInput.parse(raw);if(input.appetite.lowMax>=input.appetite.mediumMax)throw Error('INVALID_DECLARED_APPETITE');
 if(new Set(input.risks.map(r=>r.riskId)).size!==input.risks.length)throw Error('DUPLICATE_RISK');
 const tier=(n:number)=>n<=input.appetite.lowMax?'low':n<=input.appetite.mediumMax?'medium':'high';
 const risks=input.risks.map(r=>{const inherentScore=r.likelihood*r.impact,residualScore=r.residual?r.residual.likelihood*r.residual.impact:null;return {...r,inherentScore,inherentTier:tier(inherentScore),residualScore,residualTier:residualScore===null?null:tier(residualScore),reviewFlags:[...(!r.ownerRef?['OWNER_MISSING']:[]),...(!r.residual?['RESIDUAL_NOT_ASSESSED']:[]),...(inherentScore>input.appetite.mediumMax?['ABOVE_DECLARED_APPETITE']:[])]};});
 const markdown=`# 企业风险登记册（待人工审核）\n\n登记册：${safe(input.registerRef)}\n\n分层仅采用输入中声明的1–5量表和阈值，不构成风险接受、控制有效性或治理批准。\n\n| 风险 | 描述 | 固有分数/等级 | 剩余分数/等级 | 责任人 | 待核 | 来源 |\n|---|---|---|---|---|---|---|\n`+risks.map(r=>`| ${safe(r.riskId)} | ${safe(r.description)} | ${r.inherentScore}/${r.inherentTier} | ${r.residualScore===null?'未评估':r.residualScore+'/'+r.residualTier} | ${r.ownerRef?safe(r.ownerRef):'待指定'} | ${r.reviewFlags.join(', ')} | ${safe(r.sourceRef)}${r.residual?' / '+safe(r.residual.evidenceRef):''} |`).join('\n')+'\n';
 return {roleRef:'D064' as const,status:'draft' as const,humanReviewRequired:true,appetiteSource:'caller-declared' as const,risks,markdown,contentHash:hash(markdown)};
}
