import {z} from 'zod';
import {PrdHandoffReference,PrdFileReceipt,SavedPrdFile} from './work-content';
const id=z.string().min(1).max(200);
export const Input=z.object({sourceInstanceId:id,reference:PrdHandoffReference,projectId:id,syntheticOnly:z.literal(true),goal:z.string().min(1).max(1000),start:z.string().date(),end:z.string().date(),capacityHours:z.number().finite().positive().max(10000),items:z.array(z.object({id,requirementId:id,estimateHours:z.number().finite().min(0).max(1000).nullable()}).strict()).min(1).max(100)}).strict();
export const Proposal=z.object({kind:z.literal('controlled-sprint-proposal'),scope:z.literal('CONTROLLED_PLAN_ONLY_NOT_W030_ACCEPTANCE'),projectId:id,title:z.string(),goal:z.string(),start:z.string().date(),end:z.string().date(),capacityHours:z.number(),totalHours:z.number(),remainingHours:z.number(),items:z.array(z.object({id,requirementId:id,text:z.string(),estimateHours:z.number()}).strict()),deferredRequirementIds:z.array(id),source:z.object({instanceId:id,reference:PrdHandoffReference,approvalGateId:id}).strict(),estimationSource:z.literal('DECLARED_SYNTHETIC_NOT_TEAM_CONFIRMED'),prototypeVerification:z.literal('NOT_CONNECTED'),qualifiedSkillExecution:z.literal(false),boardWrite:z.literal(false),digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export const Stored=z.object({proposal:Proposal,file:PrdFileReceipt}).strict();
export const View=z.object({instanceId:id,proposal:Proposal,file:SavedPrdFile}).strict();
export const read={method:'GET',path:'/workflow-instances/:instanceId/sprint-proposal',out:View} as const;
