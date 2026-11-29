import type {z} from 'zod';
import type * as C from '@repo/contracts/treasury-candidates';
export const TREASURY_CANDIDATES=Symbol('TreasuryCandidates');
export class TreasuryCandidateError extends Error{constructor(readonly code:z.infer<typeof C.ErrorCode>){super(code);}}
export interface TreasuryCandidates{
 create(orgId:string,actorId:string,input:z.infer<typeof C.Input>):Promise<z.infer<typeof C.Receipt>>;
 read(orgId:string,actorId:string,projectId:string,versionId:string):Promise<z.infer<typeof C.Receipt>>;
}
