import * as Q from '@repo/contracts/canonical-prd-questions';
import {PrdHandoffReference} from '@repo/contracts/work-content';
import {getContentInstanceOutput,type GetContentInstanceOutputDeps} from './get-content-instance-output';
import {WorkflowUseCaseError} from '../workflow/workflow-errors';
/** Only approved immutable file provenance can supply questions. No caller-question input or S067 attribution. */
export async function checkCanonicalPrdQuestions(deps:GetContentInstanceOutputDeps,org:string,user:string,id:string,raw:unknown){
 const source=await getContentInstanceOutput(deps,org,user,id),input=PrdHandoffReference.safeParse(raw);
 if(!input.success)throw new WorkflowUseCaseError('prd_review_required','exact reference required');
 const reference=input.data,same=source.file?.artifactId===reference.artifactId&&source.file?.versionId===reference.versionId&&source.file?.contentHash===reference.contentHash;
 let status:ReturnType<typeof Q.Output.parse>['status']='canonical_input_clear_not_s067',reason='获批文件已明确记录无阻塞问题；仅输入映射，不代表S067 readiness。';
 if(same&&source.prdApproval?.status==='superseded_requires_reapproval'){status='stale_prd';reason='该精确文件版本已过时，旧批准不覆盖新稿。';}
 else if(!same||source.prdApproval?.status!=='approved_current'){status='prd_not_approved';reason='缺少当前精确文件的正常批准。';}
 else if(!source.canonicalQuestions){status='canonical_questions_unavailable';reason='该历史文件没有canonical问题记录，不把缺失当作无问题。';}
 const blockers=source.canonicalQuestions?.record.questions.filter(q=>q.blocking).map(q=>({source:'APPROVED_PRD_INPUT_NOT_S067' as const,kind:'blocking-question' as const,questionId:q.id,text:q.text}))??[];
 if(status==='canonical_input_clear_not_s067'&&blockers.length){status='prd_not_ready';reason='G4获批的实际文件包含blocking问题，拒绝继续；未运行S067 readiness。';}
 return Q.Output.parse({status,qualification:'APPROVED_INPUT_NOT_S067_READINESS',reference,approvalGateId:source.prdApproval?.gateId??null,blockers,reason,startsWorkflow:false,writesPlanOrTasks:false});
}
