import type {z} from 'zod';
import type * as C from '@repo/contracts/valuation-candidates';
export const VALUATION_CANDIDATES=Symbol('ValuationCandidates');
export class ValuationCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface ValuationCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
