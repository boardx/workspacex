import type {z} from 'zod';
import type * as C from '@repo/contracts/safety-candidates';
export const SAFETY_CANDIDATES=Symbol('SafetyCandidates');
export class SafetyCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface SafetyCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
