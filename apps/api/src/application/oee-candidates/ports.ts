import type {z} from 'zod';
import type * as C from '@repo/contracts/oee-candidates';
export const OEE_CANDIDATES=Symbol('OeeCandidates');
export class OeeCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface OeeCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
