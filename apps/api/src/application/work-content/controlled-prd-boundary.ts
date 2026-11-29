import * as C from '@repo/contracts/controlled-prd-boundary';
import {getContentInstanceOutput,type GetContentInstanceOutputDeps} from './get-content-instance-output';
import {WorkflowUseCaseError} from '../workflow/workflow-errors';
/** Separate read-only conservative boundary. Caller declarations are never attributed to S067 or the approved PRD body. */
export async function checkControlledPrdBoundary(deps:GetContentInstanceOutputDeps,org:string,user:string,instanceId:string,raw:unknown){
 const source=await getContentInstanceOutput(deps,org,user,instanceId);
 const parsed=C.Input.safeParse(raw);if(!parsed.success)throw new WorkflowUseCaseError('prd_review_required','valid controlled declaration required');
 const {reference,declaration}=parsed.data;
 if(new Set(declaration.openQuestions.map(q=>q.id)).size!==declaration.openQuestions.length)throw new WorkflowUseCaseError('prd_review_required','unique declared questions required');
 const same=source.file?.artifactId===reference.artifactId&&source.file?.versionId===reference.versionId&&source.file?.contentHash===reference.contentHash;
 let status:'controlled_input_clear'|'prd_not_ready'|'stale_prd'|'prd_not_approved'='controlled_input_clear';let reason='仅声明输入未发现阻塞；未运行S067 readiness，不代表正式PRD就绪。';
 if(same&&source.prdApproval?.status==='superseded_requires_reapproval'){status='stale_prd';reason='该精确版本的批准已失效；不会静默换用新稿。';}
 else if(!same||source.prdApproval?.status!=='approved_current'){status='prd_not_approved';reason='缺少当前精确文件的有效批准。';}
 const blockers=declaration.openQuestions.filter(q=>q.blocking).map(q=>({source:'DECLARED_INPUT_NOT_S067' as const,kind:'blocking-question' as const,questionId:q.id,text:q.text}));
 if(status==='controlled_input_clear'&&blockers.length){status='prd_not_ready';reason='调用者声明存在blocking open question；停止此预检，不启动后续阶段或写计划/任务。';}
 return C.Output.parse({status,qualification:'NOT_S067_READINESS',sourceInstanceId:instanceId,reference,blockers,reason,startsWorkflow:false,writesPlanOrTasks:false});
}
