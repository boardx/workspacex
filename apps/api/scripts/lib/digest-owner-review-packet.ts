import {z} from 'zod';
/** Offline proposal-material validator only. Never imported by application/runtime authorization. */
const id=z.string().min(1).max(160),digest=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const packet=z.object({status:z.literal('PROPOSED_NOT_APPROVED'),proposalId:z.literal('PROP-W004-OWNER-001'),orgId:id,config:z.object({id,versionId:id.refine(v=>v.toLowerCase()!=="latest","immutable version required"),contentHash:digest}).strict(),bindingVersion:z.number().int().positive(),ownerUserId:id,configurationReviewerUserId:id,maintainerRole:z.literal('org-admin-proposed'),authoritySourceRef:id,revocationRuleRef:id,runtimeH1Policy:z.literal('UNCHANGED_EXISTING_CONTRACT'),expectedCases:z.array(z.object({id,scenario:id,expected:z.enum(['ELIGIBLE_FOR_REVIEW_NOT_ACTIVE','DENY_OR_REVIEW_REQUIRED'])}).strict()).min(2).max(20)}).strict();
export function inspectDigestOwnerReviewPacket(raw:unknown){
 const parsed=packet.safeParse(raw);
 const issues:string[]=[];
 if(!parsed.success)return {scope:'DEVELOPMENT_MATERIAL_NOT_AUTHORIZATION' as const,active:false as const,issues:parsed.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`)};
 const p=parsed.data;
 if(p.ownerUserId===p.configurationReviewerUserId)issues.push('independent configuration-review recommendation needs two named people; not a change to runtime H1');
 if(new Set(p.expectedCases.map(c=>c.id)).size!==p.expectedCases.length)issues.push('duplicate development case id');
 if(!p.expectedCases.some(c=>c.expected==='ELIGIBLE_FOR_REVIEW_NOT_ACTIVE')||!p.expectedCases.some(c=>c.expected==='DENY_OR_REVIEW_REQUIRED'))issues.push('review material needs both normal and refusal examples');
 return {scope:'DEVELOPMENT_MATERIAL_NOT_AUTHORIZATION' as const,active:false as const,issues};
}
