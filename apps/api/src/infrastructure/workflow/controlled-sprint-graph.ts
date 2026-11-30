import * as C from '@repo/contracts/controlled-sprint';
import type {PrdApprovalSnapshot} from '@repo/contracts/work-content';
import type {z} from 'zod';
import type {WorkflowInstanceProjection} from '@repo/contracts/workflow-runtime';
import {materializeArtifact,type MaterializeDeps} from '../../application/artifact/materialize-artifact';
import {readW030CarryoverPressure} from '../../application/work-content/read-w030-carryover-pressure';
import {loadCurrentApprovedPrd} from '../../application/work-content/approved-prd-handoff';
import {fingerprint} from '../../application/workflow/instance-commands';
import type {EffectGateway} from '../../application/workflow/effect-gateway';
import type {WorkflowInstanceRepository} from '../../application/workflow/workflow-ports';
import type {WorkflowStageOutputStore} from '../../application/workflow/workflow-runtime-ports';
import type {StageExecution} from '../../application/workflow/run-instance';
import {buildControlledSprint,renderControlledSprint} from '../../domain/work-content/controlled-sprint';
import {toOrgId} from '../../domain/org-id';
import type {LinearWorkflowGraph} from './workflow-graph-registry';
interface Deps {instances:WorkflowInstanceRepository;outputs:WorkflowStageOutputStore;files:MaterializeDeps;effects:()=>EffectGateway;get(org:string,user:string,id:string):Promise<WorkflowInstanceProjection>;assertProject(org:string,user:string,project:string,write:boolean):Promise<void>; carryoverPressure?: Parameters<typeof readW030CarryoverPressure>[0]}
function targetReviewDigest(snapshot: z.infer<typeof PrdApprovalSnapshot>): string | undefined {
 const map = snapshot.sources.filter(source => source.stageId === 'map');
 const gate = snapshot.sources.filter(source => source.stageId === 'target_gate');
 if (map.length === 0 && gate.length === 0) return undefined;
 if (map.length !== 1 || gate.length !== 1) throw Error('SPRINT_TARGET_REVIEW_INCOMPLETE');
 return fingerprint({ map: map[0], gate: gate[0] });
}

/** Opt-in controlled arithmetic and native file publication, never qualified W030 execution. */
export function controlledSprintGraph(deps:Deps):LinearWorkflowGraph {
 const context=async(exec:Omit<StageExecution,'approval'>,write=false)=>{
  const input=C.Input.parse(exec.input),org=exec.lease.orgId;
  const instance=await deps.instances.find(org,exec.instanceId);if(!instance)throw Error('SPRINT_INSTANCE_MISSING');
  await deps.assertProject(org,instance.initiatorUserId,input.projectId,write);
  const source=await loadCurrentApprovedPrd({runtime:{get:deps.get},outputs:deps.outputs,files:deps.files},org,instance.initiatorUserId,input.sourceInstanceId,input.reference);
  if(source.canonicalQuestions?.record.questions.some(q=>q.blocking))throw Object.assign(Error('Approved file contains blocking questions; input boundary, not S067'),{code:'APPROVED_PRD_NOT_READY'});
  const verifiedPressure = input.carryoverReceipt && deps.carryoverPressure
    ? await readW030CarryoverPressure(deps.carryoverPressure,
      { orgId: toOrgId(org), userId: instance.initiatorUserId, projectId: input.projectId }, input.carryoverReceipt) : null;
  if (input.carryoverReceipt && (!verifiedPressure || verifiedPressure.window.start !== input.start || verifiedPressure.window.end !== input.end)) {
    throw Error('SPRINT_CARRYOVER_RECEIPT_UNAVAILABLE');
  }
  const carryoverPressure = verifiedPressure ? C.CarryoverPressure.parse(verifiedPressure) : undefined;
  return {input,org,instance,source,carryoverPressure,targetReview:targetReviewDigest(source.approval.snapshot)};
 };
 const checkProposalSource = (p: z.infer<typeof C.Proposal>, c: Awaited<ReturnType<typeof context>>) => {
  if (p.source.instanceId !== c.input.sourceInstanceId ||
      fingerprint(p.source.reference) !== fingerprint(c.input.reference) ||
      p.source.approvalGateId !== c.source.approval.gateId || p.source.targetReviewDigest !== c.targetReview ||
      fingerprint(p.carryoverPressure ?? null) !== fingerprint(c.carryoverPressure ?? null)) {
    throw Error('SPRINT_SOURCE_REVIEW_CHANGED');
  }
 };
 const proposal=async(exec:Omit<StageExecution,'approval'>)=>{const row=await deps.outputs.find(exec.lease.orgId,exec.instanceId,'planning',1);return C.Proposal.parse(row?.content.proposal);};
 return {graphRef:'prd-to-sprint:2',stages:[
  {stageId:'intake',work:async exec=>{const c=await context(exec);return {label:'精确批准来源已核对',content:{prd:c.source.prd,approvalGateId:c.source.approval.gateId,reference:c.input.reference,...(c.targetReview?{targetReviewDigest:c.targetReview}:{}),...(c.carryoverPressure?{carryoverPressure:c.carryoverPressure}:{})}};}},
  {stageId:'planning',work:async exec=>{const c=await context(exec),row=await deps.outputs.find(c.org,exec.instanceId,'intake',1);if(!row)throw Error('SPRINT_INTAKE_MISSING');
   if (fingerprint(row.content.reference ?? null) !== fingerprint(c.input.reference) ||
       row.content.approvalGateId !== c.source.approval.gateId || row.content.targetReviewDigest !== c.targetReview ||
       fingerprint(row.content.prd ?? null) !== fingerprint(c.source.prd) ||
       fingerprint(row.content.carryoverPressure ?? null) !== fingerprint(c.carryoverPressure ?? null)) throw Error('SPRINT_SOURCE_REVIEW_CHANGED');
   const p=buildControlledSprint(c.input,c.source.prd,c.source.approval.gateId,c.targetReview,c.carryoverPressure);return {label:'声明容量的受控草案',content:{proposal:p}};}},
  {stageId:'plan_gate',bindGatePreview:true,gatePreview:async exec=>{const c=await context(exec);const p=await proposal(exec);checkProposalSource(p,c);return {capabilityCategory:'artifact.write',targetSystem:'artifact',summary:'审阅受控Sprint草案，不形成真实团队承诺',payloadPreview:{proposalDigest:p.digest,source:p.source,body:renderControlledSprint(p)}};},work:async exec=>{const c=await context(exec);const p=await proposal(exec);checkProposalSource(p,c);if(!exec.approval||exec.approval.effectPreview?.payloadPreview.proposalDigest!==p.digest)throw Error('SPRINT_REVIEW_CHANGED');return {label:'受控草案已审阅',content:{proposalDigest:p.digest,approval:exec.approval}};}},
  {stageId:'publish_plan',work:async exec=>{
   const input=C.Input.parse(exec.input),org=exec.lease.orgId,instance=await deps.instances.find(org,exec.instanceId);if(!instance)throw Error('SPRINT_INSTANCE_MISSING');
   const p=await proposal(exec),review=await deps.outputs.find(org,exec.instanceId,'plan_gate',1),approval=review?.content.approval as {gateId:string;decidedBy:string}|undefined;
   if(!approval?.gateId||!approval.decidedBy||review?.content.proposalDigest!==p.digest||fingerprint(p.source.reference)!==fingerprint(input.reference))throw Error('SPRINT_REVIEW_CHANGED');
   const result=await deps.effects().execute(exec.lease,{orgId:org,instanceId:exec.instanceId,stageId:'publish_plan',workflowKey:'prd-to-sprint',sideEffect:'write',initiatorUserId:instance.initiatorUserId,agentId:instance.agentId,agentVersionId:instance.agentVersionId,approvalRequestId:approval.gateId,effectKey:'sprint-proposal-'+p.digest,capabilityCategory:'artifact.write',fingerprint:fingerprint(p),args:{proposalDigest:p.digest}},async()=>{
    // Live approval and project permission are checked again only on a fresh write;
    // a finalized effect remains replayable after loss of its stage output.
    checkProposalSource(p,await context(exec,true));
    const file=await materializeArtifact(deps.files,{orgId:toOrgId(org),projectId:input.projectId,source:'ai-generated',title:p.title,actorId:instance.initiatorUserId,versionCreatorKind:'user',versionChangeSource:'materialize',parts:{'content.md':Buffer.from(renderControlledSprint(p)),'provenance.json':Buffer.from(JSON.stringify({instanceId:exec.instanceId,proposal:p,approval}))}});
    return {file};
   });
   return {label:'受控Sprint草案已保存（非完整W030）',content:C.Stored.parse({proposal:p,file:result.result.file})};
  }},
 ]};
}
