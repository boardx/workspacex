import type {z} from 'zod';
import type * as C from '@repo/contracts/riskquant-candidates';
export const RISKQUANT_CANDIDATES=Symbol('RiskquantCandidates');
export class RiskquantCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface RiskquantCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
