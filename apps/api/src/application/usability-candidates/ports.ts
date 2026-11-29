import type {z} from 'zod';
import type * as C from '@repo/contracts/usability-candidates';
export const USABILITY_CANDIDATES=Symbol('UsabilityCandidates');
export class UsabilityCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface UsabilityCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
