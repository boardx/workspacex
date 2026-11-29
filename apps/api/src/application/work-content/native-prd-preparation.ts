import * as Q from '@repo/contracts/canonical-prd-questions';
import type {z} from 'zod';
import {PrdHandoffReference} from '@repo/contracts/work-content';
import type {ContentInstanceOutput,GetContentInstanceOutputDeps} from './get-content-instance-output';
import {resolveNativePrdReference} from './resolve-native-prd-reference';
import {collectPrdStructuralBlockers} from './prd-candidate-review';
/** Internal verified-native preparation only. No conversion to 1.1, qualification, approval or write. */
export function prepareVerifiedNativePrd(source:Pick<ContentInstanceOutput,'file'|'prdApproval'|'canonicalQuestions'>,reference:z.infer<typeof PrdHandoffReference>){
 const same=source.file?.artifactId===reference.artifactId&&source.file?.versionId===reference.versionId&&source.file?.contentHash===reference.contentHash;
 let status:ReturnType<typeof Q.Output.parse>['status']='canonical_input_clear_not_s067',reason='获批文件已明确记录无阻塞问题；仅输入映射，不代表S067 readiness。';
 if(same&&source.prdApproval?.status==='superseded_requires_reapproval'){status='stale_prd';reason='该精确文件版本已过时，旧批准不覆盖新稿。';}
 else if(!same||source.prdApproval?.status!=='approved_current'){status='prd_not_approved';reason='缺少当前精确文件的正常批准。';}
 else if(!source.canonicalQuestions){status='canonical_questions_unavailable';reason='该历史文件没有canonical问题记录，不把缺失当作无问题。';}
 const known=source.canonicalQuestions?.record.questions??[];
 const blockers=collectPrdStructuralBlockers({questions:known}).map(issue=>({source:'APPROVED_PRD_INPUT_NOT_S067' as const,kind:'blocking-question' as const,questionId:issue.ref,text:known.find(q=>q.id===issue.ref)!.text}));
 if(status==='canonical_input_clear_not_s067'&&blockers.length){status='prd_not_ready';reason='G4获批的实际文件包含blocking问题，拒绝继续；未运行S067 readiness。';}
 const output=Q.Output.parse({status,qualification:'APPROVED_INPUT_NOT_S067_READINESS',reference,approvalGateId:source.prdApproval?.gateId??null,blockers,reason,startsWorkflow:false,writesPlanOrTasks:false});
 return {output,sourceFormat:'W029_NATIVE_PRD_NOT_S067_1_1' as const,checks:{blockingQuestions:status==='canonical_input_clear_not_s067'||status==='prd_not_ready'?'VERIFIED_CURRENT_IMMUTABLE_PROVENANCE':'NOT_CURRENT_OR_UNAVAILABLE',requirements:'UNCHECKED_LEGACY_FORMAT',goals:'UNCHECKED_LEGACY_FORMAT',semanticAssessment:'NOT_EXECUTED'},requiresSemanticReview:true as const,publishes:false as const};
}
export async function prepareNativePrdReadiness(deps:GetContentInstanceOutputDeps,org:string,user:string,raw:unknown){
 const read=await resolveNativePrdReference(deps,org,user,raw);
 return prepareVerifiedNativePrd({file:read.file,prdApproval:read.approval,canonicalQuestions:read.canonicalQuestions},{artifactId:read.file.artifactId,versionId:read.file.versionId,contentHash:read.file.contentHash});
}
