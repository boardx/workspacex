import {z} from 'zod';
import {PrdHandoffReference} from './work-content';
const reference=z.lazy(()=>PrdHandoffReference);
export const Questions=z.array(z.object({id:z.string().min(1).max(200),blocking:z.boolean(),text:z.string().min(1).max(1000)}).strict()).max(100).refine(q=>new Set(q.map(x=>x.id)).size===q.length,'unique question ids required');
export const Record=z.object({schemaVersion:z.literal(1),authorship:z.literal('human-user-input'),authorUserId:z.string().min(1),questions:Questions}).strict();
export const BoundRecord=z.object({reference,record:Record}).strict();
export const Output=z.object({status:z.enum(['canonical_input_clear_not_s067','prd_not_ready','stale_prd','prd_not_approved','canonical_questions_unavailable']),qualification:z.literal('APPROVED_INPUT_NOT_S067_READINESS'),reference,approvalGateId:z.string().nullable(),blockers:z.array(z.object({source:z.literal('APPROVED_PRD_INPUT_NOT_S067'),kind:z.literal('blocking-question'),questionId:z.string(),text:z.string()}).strict()),reason:z.string(),startsWorkflow:z.literal(false),writesPlanOrTasks:z.literal(false)}).strict();
export const check={method:'POST',path:'/workflow-instances/:instanceId/canonical-prd-questions',in:reference,out:Output} as const;
