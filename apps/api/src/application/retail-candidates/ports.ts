import type {z} from 'zod';
import type * as C from '@repo/contracts/retail-candidates';
export const RETAIL_CANDIDATES=Symbol('RetailCandidates');
export class RetailCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface RetailCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
