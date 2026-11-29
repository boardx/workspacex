import {Questions} from '@repo/contracts/canonical-prd-questions';
import {prdQuestionPublicationParts} from '../../application/work-content/prd-question-publication';
import {createHash} from 'node:crypto';
import * as C from '@repo/contracts/work-content';
import type {WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import type {MaterializeDeps} from '../../application/artifact/materialize-artifact';
import {materializeArtifact} from '../../application/artifact/materialize-artifact';
import {getContentInstanceOutput} from '../../application/work-content/get-content-instance-output';
import {prdPublicationParts,prdArtifactRefOf} from '../../application/work-content/prd-publication';
import {fingerprint} from '../../application/workflow/instance-commands';
import type {EffectGateway} from '../../application/workflow/effect-gateway';
import type {WorkflowInstanceRepository} from '../../application/workflow/workflow-ports';
import type {WorkflowStageOutputStore} from '../../application/workflow/workflow-runtime-ports';
import type {StageExecution} from '../../application/workflow/run-instance';
import {computeContentHash,versionContentHash} from '../../domain/artifact/content-hash';
import {toOrgId} from '../../domain/org-id';
import type {LinearWorkflowGraph} from './workflow-graph-registry';
interface Deps{instances:WorkflowInstanceRepository;outputs:WorkflowStageOutputStore;files:MaterializeDeps;effects:()=>EffectGateway;get(org:string,user:string,id:string):Promise<WorkflowInstanceProjection>}
/** User-authored text revisions preserve the source's problem, evidence, priorities and metrics. */
export function prdRevisionGraph(deps:Deps,questionRevision=false):LinearWorkflowGraph{
 const readEdit=async(exec:Pick<StageExecution,'lease'|'instanceId'>)=>{
  const row=await deps.outputs.find(exec.lease.orgId,exec.instanceId,'edit',1);
  if(!row)throw Error('PRD_REVISION_NOT_SAVED');
  const prd=C.PrdArtifact.parse(row.content.prd),file=C.PrdFileReceipt.parse(row.content.file);
  const version=await deps.files.repo.findVersion(toOrgId(exec.lease.orgId),file.versionId);
  if(!version||version.artifactId!==file.artifactId||version.versionNumber!==file.versionNumber||version.contentHash!==file.contentHash||await deps.files.repo.headVersionNumber(toOrgId(exec.lease.orgId),file.artifactId)!==file.versionNumber)throw Error('PRD_REVISION_VERSION_CHANGED');
  const parts=await Promise.all(file.materializedKeys.map(k=>deps.files.store.get(k)));
  if(parts.some(p=>!p?.byteLength)||versionContentHash(parts.map(p=>computeContentHash(p!)))!==file.contentHash)throw Error('PRD_REVISION_BYTES_CHANGED');
  const sources=[...C.PrdApprovalSnapshot.parse(row.content.sourceApproval).sources,{stageId:'user_edit',outputId:file.versionId,outputDigest:fingerprint(prd),pinnedSkills:[]}];
  const snapshot=C.PrdApprovalSnapshot.parse({kind:'w029-prd-review',documentId:exec.instanceId,reviewVersion:fingerprint({prd,fileVersionId:file.versionId}),prdDigest:prd.digest,contentHash:file.contentHash,sources});
  return {prd,file,snapshot,markdown:Buffer.from(parts[0]!).toString('utf8')};
 };
 return {graphRef:questionRevision?'problem-to-prd:4':'problem-to-prd:3',stages:[{stageId:'edit',work:async exec=>{
  const questionInput=questionRevision?C.PrdRevisionInput.extend({openQuestions:Questions}).parse(exec.input):null;
  const input=questionInput??C.PrdRevisionInput.parse(exec.input),orgId=exec.lease.orgId;
  const instance=await deps.instances.find(orgId,exec.instanceId);if(!instance)throw Error('PRD_REVISION_INSTANCE_MISSING');
  const source=await getContentInstanceOutput({runtime:{get:deps.get},outputs:deps.outputs,files:deps.files},orgId,instance.initiatorUserId,input.sourceInstanceId);
  const questionValues=questionInput?.openQuestions??source.canonicalQuestions?.record.questions;
  const original=await deps.instances.find(orgId,input.sourceInstanceId);
  if(!original||original.initiatorUserId!==instance.initiatorUserId||source.output?.kind!=='prd'||!source.file||!source.prdApproval||source.file.versionId!==input.expectedVersionId)throw Error('PRD_REVISION_SOURCE_DENIED_OR_STALE');
  const texts=new Map(input.requirementTexts.map(r=>[r.id,r.text]));
  if(texts.size!==input.requirementTexts.length||texts.size!==source.output.requirements.length||source.output.requirements.some(r=>!texts.has(r.id)))throw Error('PRD_REVISION_REQUIREMENT_ID_MISMATCH');
  const {digest:_digest,...originalBody}=source.output;
  const body={...originalBody,title:input.title,requirements:source.output.requirements.map(r=>({...r,text:texts.get(r.id)!}))};
  const prd=C.PrdArtifact.parse({...body,digest:createHash('sha256').update(JSON.stringify(body)).digest('hex')});
  const result=await deps.effects().execute(exec.lease,{orgId,instanceId:exec.instanceId,stageId:'edit',workflowKey:'problem-to-prd',sideEffect:'write',initiatorUserId:instance.initiatorUserId,agentId:instance.agentId,agentVersionId:instance.agentVersionId,approvalRequestId:null,effectKey:'user-revision-'+fingerprint(input),capabilityCategory:'artifact.write',fingerprint:fingerprint(input),args:{prd}},async()=>{
   // Check live head only for a fresh effect. A finalized effect can replay after a lost
   // stage output even though its own write advanced the head. Fresh edits still CAS
   // here plus the native unique index; normal capability recheck ran in gateway.
   await deps.get(orgId,instance.initiatorUserId,input.sourceInstanceId);
   if(await deps.files.repo.headVersionNumber(toOrgId(orgId),source.file!.artifactId)!==input.expectedHeadVersion)throw Error('PRD_REVISION_VERSION_CHANGED');
   const file=await materializeArtifact(deps.files,{orgId:toOrgId(orgId),artifactId:source.file!.artifactId,versionNumber:input.expectedHeadVersion+1,projectId:null,source:'ai-generated',title:prd.title,actorId:instance.initiatorUserId,versionCreatorKind:'user',versionChangeSource:'materialize',parts:questionValues!==undefined?prdQuestionPublicationParts({instanceId:exec.instanceId,initiatorUserId:instance.initiatorUserId,prd,humanRevision:{sourceInstanceId:input.sourceInstanceId,sourceVersionId:input.expectedVersionId}},questionValues):prdPublicationParts({instanceId:exec.instanceId,initiatorUserId:instance.initiatorUserId,prd,humanRevision:{sourceInstanceId:input.sourceInstanceId,sourceVersionId:input.expectedVersionId}})});
   return {file:C.PrdFileReceipt.parse(file)};
  });
  return {label:'用户修订已保存，未批准',content:{prd,file:result.result.file,sourceApproval:source.prdApproval.snapshot,humanEdited:true,sourceInstanceId:input.sourceInstanceId}};
 }},{stageId:'prd_gate',bindGatePreview:true,gatePreview:async exec=>{const current=await readEdit(exec);return {capabilityCategory:'artifact.write',targetSystem:'artifact',summary:'批准此用户修订的文件版本',payloadPreview:{contentApproval:current.snapshot,pendingFile:{artifactId:current.file.artifactId,versionId:current.file.versionId,versionNumber:current.file.versionNumber,contentHash:current.file.contentHash},body:current.markdown}};},work:async exec=>{
   const current=await readEdit(exec);if(fingerprint(exec.approval?.effectPreview?.payloadPreview.contentApproval)!==fingerprint(current.snapshot))throw Error('PRD_REVISION_REVIEW_CHANGED');
   return {label:'用户修订版本已审阅',content:{approvedContent:current.snapshot,approval:exec.approval}};
 }},{stageId:'persist',work:async exec=>{
   const orgId=exec.lease.orgId,instance=await deps.instances.find(orgId,exec.instanceId),review=await deps.outputs.find(orgId,exec.instanceId,'prd_gate',1);if(!instance)throw Error('PRD_REVISION_INSTANCE_MISSING');
   const current=await readEdit(exec),approval=review?.content.approval as {gateId:string;decidedBy:string}|undefined;
   if(!approval||fingerprint(review?.content.approvedContent)!==fingerprint(current.snapshot))throw Error('PRD_REVISION_REVIEW_CHANGED');
   await deps.effects().execute(exec.lease,{orgId,instanceId:exec.instanceId,stageId:'persist',workflowKey:'problem-to-prd',sideEffect:'write',initiatorUserId:instance.initiatorUserId,agentId:instance.agentId,agentVersionId:instance.agentVersionId,approvalRequestId:approval.gateId,effectKey:'approve-version-'+current.file.versionId,capabilityCategory:'artifact.write',fingerprint:fingerprint(current.snapshot),args:{versionId:current.file.versionId}},async()=>{await readEdit(exec);return {validated:true};});
   return {label:'批准的修订版本回执',content:{prd:current.prd,file:current.file,approvedContent:current.snapshot,approval,artifactRef:prdArtifactRefOf(exec.instanceId),humanEdited:true}};
 }}]};
}
