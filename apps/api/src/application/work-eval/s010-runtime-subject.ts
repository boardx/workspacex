import {RiskCandidateInput,RiskAssessment} from '@repo/contracts/risk-assessment-candidate';
import type {LoopbackAgent} from './loopback-agents';
import type {ExactSkillRuntime} from './s086-runtime-subject';
import {RISK_COMPAT_CANDIDATE_DIGEST as S010_VERSION_DIGEST} from '@repo/contracts/risk-caller-compat';
export {S010_VERSION_DIGEST};
/** Trusted runtime composition only; no direct checker/canned fallback or baseline. */
export function s010RuntimeSubject(runtime?:ExactSkillRuntime):LoopbackAgent{return {policyVersion:'s010-http-trial-runtime-1.0.1',inputSchema:RiskCandidateInput,outputSchema:RiskAssessment,async run(raw){const input=RiskCandidateInput.parse(raw);if(!runtime)throw Error('S010_RUNTIME_NOT_CONFIGURED');const result=await runtime.run(input);if(result.versionDigest!==S010_VERSION_DIGEST||!result.versionId||!result.runtimeRunId)throw Error('S010_RUNTIME_VERSION_MISMATCH');return RiskAssessment.parse(result.output);}};}
