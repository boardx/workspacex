import {z} from 'zod';
import {prdArtifactDigest} from '../../domain/work-content/prd-artifact';
import {renderPrdMarkdown} from './prd-publication';
import {appendPrdQuestions} from './prd-question-publication';
import {getContentInstanceOutput,type GetContentInstanceOutputDeps} from './get-content-instance-output';

const Reference=z.object({documentId:z.string().min(1).max(160),versionId:z.string().min(1).max(160)}).strict();
/** Uniform public refusal: never return locator, contents, storage keys or underlying exceptions. */
export class NativePrdReferenceUnavailableError extends Error{
 readonly code='PRD_REFERENCE_UNAVAILABLE';
 constructor(){super('PRD_REFERENCE_UNAVAILABLE');this.name='NativePrdReferenceUnavailableError';}
}
/**
 * Native read-only reference building block, NOT a S067 executor or readiness judgement.
 * In the existing W029 producer documentId is its workflow instance ID. No latest-version
 * lookup, caller-supplied body, fallback org, approval, migration or legacy→1.1 conversion.
 * Delegates authorization and immutable file/hash verification to the normal native reader.
 */
export async function resolveNativePrdReference(deps:GetContentInstanceOutputDeps,orgId:string,userId:string,rawReference:unknown){
 const parsed=Reference.safeParse(rawReference);
 if(!parsed.success)throw new NativePrdReferenceUnavailableError();
 const ref=parsed.data;
 try{
  const saved=await getContentInstanceOutput(deps,orgId,userId,ref.documentId);
  if(saved.instanceId!==ref.documentId||saved.output?.kind!=='prd'||!saved.file||saved.file.versionId!==ref.versionId)throw new NativePrdReferenceUnavailableError();
  const prd=saved.output;
  const baseMarkdown=renderPrdMarkdown(prd);
  const markdown=saved.canonicalQuestions?appendPrdQuestions(baseMarkdown,saved.canonicalQuestions.record.questions):baseMarkdown;
  if(prdArtifactDigest(prd)!==prd.digest||markdown!==saved.file.markdown)throw new NativePrdReferenceUnavailableError();
  return {
   reference:ref,
   nativeFormat:'W029_NATIVE_PRD_NOT_S067_1_1' as const,
   prd:saved.output,
   file:saved.file,
   ...(saved.prdApproval?{approval:saved.prdApproval}:{}),
   ...(saved.canonicalQuestions?{canonicalQuestions:saved.canonicalQuestions}:{}),
   qualification:'REFERENCE_READ_ONLY_NOT_SKILL_EXECUTION' as const,
  };
 }catch{
  // Native authorization/not-found/hash-failure details remain internal to the reader.
  // No error cause containing a rejected object's contents is attached to this boundary.
  throw new NativePrdReferenceUnavailableError();
 }
}
