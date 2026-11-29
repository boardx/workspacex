import {prepareVerifiedNativePrd} from './native-prd-preparation';
import {PrdHandoffReference} from '@repo/contracts/work-content';
import {getContentInstanceOutput,type GetContentInstanceOutputDeps} from './get-content-instance-output';
import {WorkflowUseCaseError} from '../workflow/workflow-errors';
/** Only approved immutable file provenance can supply questions. No caller-question input or S067 attribution. */
export async function checkCanonicalPrdQuestions(deps:GetContentInstanceOutputDeps,org:string,user:string,id:string,raw:unknown){
 const source=await getContentInstanceOutput(deps,org,user,id),input=PrdHandoffReference.safeParse(raw);
 if(!input.success)throw new WorkflowUseCaseError('prd_review_required','exact reference required');
 return prepareVerifiedNativePrd(source,input.data).output;
}
