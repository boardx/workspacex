import type {z} from 'zod';
import type * as C from '@repo/contracts/lean-candidates';
export const LEAN_CANDIDATES=Symbol('LeanCandidates');
export class LeanCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface LeanCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
