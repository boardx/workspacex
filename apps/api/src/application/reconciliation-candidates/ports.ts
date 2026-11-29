import type {z} from 'zod';
import type * as C from '@repo/contracts/reconciliation-candidates';
export const RECONCILIATION_CANDIDATES=Symbol('ReconciliationCandidates');
export class ReconciliationCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface ReconciliationCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
