import type {z} from 'zod';
import type * as C from '@repo/contracts/medinfo-candidates';
export const MEDINFO_CANDIDATES=Symbol('MedinfoCandidates');
export class MedinfoCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface MedinfoCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
