import {AuditSupportInput,AuditSupportOutput} from '@repo/contracts/audit-support-candidate';
import type {LoopbackAgent} from './loopback-agents';
/** Trusted composition port, never accepted from case input or an HTTP request.
 * Implementations must submit to the existing Skill runtime, read its stored output,
 * and obtain the version digest from immutable server-side version storage. */
export interface ExactSkillRuntime {
 run(input:unknown):Promise<{output:unknown;versionDigest:string;versionId:string;runtimeRunId:string}>;
}
export const S086_VERSION_DIGEST='sha256:988b72199ef66688e1ef72c7159961c2732e0fea7c953aeac686fe4a9b36805a';
export function s086RuntimeSubject(runtime?:ExactSkillRuntime):LoopbackAgent{return {
 policyVersion:'s086-http-trial-runtime-0.1.0',inputSchema:AuditSupportInput,outputSchema:AuditSupportOutput,
 async run(raw){const input=AuditSupportInput.parse(raw);if(!runtime)throw Error('S086_RUNTIME_NOT_CONFIGURED');const result=await runtime.run(input);if(result.versionDigest!==S086_VERSION_DIGEST||!result.versionId||!result.runtimeRunId)throw Error('S086_RUNTIME_VERSION_MISMATCH');return AuditSupportOutput.parse(result.output);},
};}
