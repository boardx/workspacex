import type {z} from 'zod';
import type * as C from '@repo/contracts/compliance-candidates';
export const COMPLIANCE_CANDIDATES=Symbol('ComplianceCandidates');
export class ComplianceCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface ComplianceCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
