import {RiskCallerEnvelope,ErrorCode} from '@repo/contracts/risk-caller-compat';
import {RiskCandidateInput} from '@repo/contracts/risk-assessment-candidate';
import type {z} from 'zod';
import type {PinnedSkillContent} from '../agent-run/ports';
import {workSkillSourceContentDigest} from '../../domain/skill/work-skill-content-digest';
import {S010_VERSION_DIGEST} from '../work-eval/s010-runtime-subject';
export class RiskCallerInputError extends Error{constructor(readonly code:z.infer<typeof ErrorCode>){super(code);}}
export function isRiskCallerEnvelope(text:string){try{return JSON.parse(text)?.compatibility==='S010-role-trial-v1';}catch{return false;}}
/** Only supplied declarations are adapted. No risk inference, pin change, retrieval or approval. */
export function prepareRiskCallerInput(text:string,skill:PinnedSkillContent){
 const envelope=RiskCallerEnvelope.safeParse(JSON.parse(text));if(!envelope.success)throw new RiskCallerInputError('S010_COMPAT_INPUT_REQUIRED');
 const pkg=skill.package;if(!pkg||pkg.versionId!==skill.versionId||skill.stableName!=='risk-assessment')throw new RiskCallerInputError('S010_COMPAT_VERSION_UNSUPPORTED');
 const digest=workSkillSourceContentDigest(pkg.files.map(f=>({path:f.path,bytes:Buffer.from(f.contentBase64,'base64')})));
 // The published source pin is kept exact, not inferred from the latest catalog version.
 if(digest==='070d089fb35253464496ee86a07dec5efb6596f4f3804faaf9e581858756b946')return {sampleInput:envelope.data.legacySampleInput,roleRef:envelope.data.roleRef,profile:'legacy-1.0.0' as const,versionDigest:'sha256:'+digest};
 if('sha256:'+digest!==S010_VERSION_DIGEST)throw new RiskCallerInputError('S010_COMPAT_VERSION_UNSUPPORTED');
 let base:unknown;try{base=JSON.parse(envelope.data.legacySampleInput);}catch{throw new RiskCallerInputError('S010_COMPAT_INPUT_REQUIRED');}
 const oldShape=RiskCandidateInput.omit({candidateProfile:true,syntheticOnly:true,sourceProjectId:true,declaredRisks:true}).safeParse(base);
 if(!oldShape.success||!envelope.data.declaredRisks||!envelope.data.sourceProjectId)throw new RiskCallerInputError('S010_COMPAT_INPUT_REQUIRED');
 if(oldShape.data.subjectRef.projectId!==envelope.data.sourceProjectId)throw new RiskCallerInputError('S010_COMPAT_SCOPE_MISMATCH');
 const input=RiskCandidateInput.parse({...oldShape.data,candidateProfile:'synthetic-declared-risks-v1',syntheticOnly:true,sourceProjectId:envelope.data.sourceProjectId,declaredRisks:envelope.data.declaredRisks});
 return {sampleInput:JSON.stringify(input),roleRef:envelope.data.roleRef,profile:'candidate-1.0.1' as const,versionDigest:'sha256:'+digest};
}
