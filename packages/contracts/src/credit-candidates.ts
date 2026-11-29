import {z} from 'zod';
export const Role=z.literal('D051');
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),hash=z.string().regex(/^[a-f0-9]{64}$/),amount=z.number().int().min(0).max(100000000),minute=z.number().int().min(0).max(1000000);
const Source=z.object({id,sourceProjectId:id,sourceRef:z.string().regex(/^synthetic:[A-Za-z0-9:_-]{1,100}$/)}).strict();
const base={projectId:id,sourceProjectId:id,syntheticOnly:z.literal(true),label:id,sources:z.array(Source).min(1).max(100)};
const Instant=z.string().datetime({offset:true});const Pause=z.object({start:Instant,end:Instant}).strict();
const money=z.number().finite().min(0).max(1e12).nullable();
export const BusinessInput=z.object({...base,currency:z.enum(['CNY','USD']),periods:z.array(z.object({id,operatingCash:z.number().finite().min(-1e12).max(1e12).nullable(),maintenanceCapex:money,debtService:money,minimumDscr:z.number().finite().positive().max(100).nullable()}).strict()).min(1).max(24)}).strict();
export const Input=BusinessInput.extend({roleRef:Role,executorVersion:z.string(),executorDigest:hash}).strict();
export const Executor=z.object({id:z.string(),roleRef:Role,version:z.string(),sourceDigest:hash,adapterDigest:hash,dependencyLockDigest:hash,kind:z.literal('repository-native-component'),skillQualification:z.literal('NOT_A_QUALIFIED_SKILL')}).strict();
export const executor:z.infer<typeof Executor>={id:'work-stack/D051/credit-covenants',roleRef:'D051',version:'1.0.1',sourceDigest:'857db1d13b847d3ce161a9556f7741a553c1b4198c0cdb8dcff60514d75ee432',adapterDigest:'0840edefcaa4b248d01b5c6e313c169d6eeb9c8a388e08b072404f48ceb43669',dependencyLockDigest:'bf21f34ec54344b94b45183cf6973d10bab76caae7ec0bab3b707574d719a5c1',kind:'repository-native-component',skillQualification:'NOT_A_QUALIFIED_SKILL'};
/** Exact historical metadata remains readable; create still accepts only executor above. No old method is re-executed. */
export const readableExecutors:readonly z.infer<typeof Executor>[]=[{...executor,version:'1.0.0',sourceDigest:'4b5519e84750e79ed407bba2cd610fdbb34d4e296aa7b9ea030fd5272a901b23'},executor];
export const Run=z.object({schemaVersion:z.literal(1),roleRef:Role,originalId:z.literal('human/51'),qualification:z.literal('CANDIDATE_NOT_INSTALLED_OR_QUALIFIED'),executor:Executor,projectId:id,actorId:z.string(),input:Input,inputDigest:hash,markdown:z.string(),markdownDigest:hash,reviewRequired:z.literal(true),sourceVerification:z.literal('DECLARED_SYNTHETIC_FIELDS_ONLY'),createdAt:z.string().datetime()}).strict().superRefine((r,c)=>{if(r.projectId!==r.input.projectId||r.input.executorVersion!==r.executor.version||r.input.executorDigest!==r.executor.sourceDigest||!readableExecutors.some(e=>JSON.stringify(r.executor)===JSON.stringify(e)))c.addIssue({code:z.ZodIssueCode.custom,message:'candidate_coordinate_mismatch'});});
export const Receipt=z.object({artifactId:z.string(),versionId:z.string(),versionNumber:z.number().int(),contentHash:hash,run:Run}).strict();
export const ErrorCode=z.enum(['CREDIT_CANDIDATE_DENIED','CREDIT_CANDIDATE_NOT_FOUND','CREDIT_CANDIDATE_INVALID','CREDIT_CANDIDATE_STORAGE_UNAVAILABLE']);
export const operations={create:{method:'POST',path:'/projects/:projectId/credit-candidates/runs',in:Input,out:Receipt},read:{method:'GET',path:'/projects/:projectId/credit-candidates/runs/:versionId',out:Receipt}} as const;
