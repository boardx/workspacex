import * as C from '@repo/contracts/work-content';
import type {GetContentInstanceOutputDeps} from './get-content-instance-output';
import {resolveNativePrdReference} from './resolve-native-prd-reference';
/** W030 P0 read-only building block; performs normal instance authorization and storage verification.
 * Does not start W030, qualify S067, fetch a prototype, estimate, approve or write a board. */
export async function loadCurrentApprovedPrd(deps:GetContentInstanceOutputDeps,orgId:string,userId:string,instanceId:string,reference:{artifactId:string;versionId:string;contentHash:string}){
 const output=await resolveNativePrdReference(deps,orgId,userId,{documentId:instanceId,versionId:reference.versionId});
 const binding=C.PrdApprovalBinding.safeParse(output.approval);
 if(binding.success&&binding.data.status==='superseded_requires_reapproval')throw Object.assign(Error('W030_PRD_REVIEW_REQUIRED'),{code:'APPROVED_PRD_STALE'});
 if(!binding.success||binding.data.status!=='approved_current'||binding.data.artifactId!==reference.artifactId||binding.data.versionId!==reference.versionId||binding.data.contentHash!==reference.contentHash)throw Error('W030_PRD_REVIEW_REQUIRED');
 return {prd:C.PrdArtifact.parse(output.prd),file:output.file!,approval:binding.data,...(output.canonicalQuestions?{canonicalQuestions:output.canonicalQuestions}:{} )};
}
