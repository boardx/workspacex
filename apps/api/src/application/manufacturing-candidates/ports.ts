import type {z} from 'zod';
import type * as C from '@repo/contracts/manufacturing-candidates';
export const MANUFACTURING_CANDIDATES=Symbol('ManufacturingCandidates');
export class ManufacturingCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface ManufacturingCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
