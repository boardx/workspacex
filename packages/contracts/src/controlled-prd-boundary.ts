import {z} from 'zod';
import {PrdHandoffReference} from './work-content';
export const Input=z.object({reference:PrdHandoffReference,declaration:z.object({kind:z.literal('caller-declared-synthetic-questions'),openQuestions:z.array(z.object({id:z.string().min(1).max(200),blocking:z.boolean(),text:z.string().min(1).max(1000)}).strict()).max(100)}).strict()}).strict();
export const Output=z.object({status:z.enum(['controlled_input_clear','prd_not_ready','stale_prd','prd_not_approved']),qualification:z.literal('NOT_S067_READINESS'),sourceInstanceId:z.string(),reference:PrdHandoffReference,blockers:z.array(z.object({source:z.literal('DECLARED_INPUT_NOT_S067'),kind:z.literal('blocking-question'),questionId:z.string(),text:z.string()}).strict()),reason:z.string(),startsWorkflow:z.literal(false),writesPlanOrTasks:z.literal(false)}).strict();
export const check={method:'POST',path:'/workflow-instances/:instanceId/controlled-prd-boundary',in:Input,out:Output} as const;
