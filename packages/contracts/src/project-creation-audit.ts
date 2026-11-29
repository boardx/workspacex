import {z} from 'zod';
/** Read-only provenance availability; absence never asserts that creation did not occur. */
export const Output=z.discriminatedUnion('status',[
 z.object({projectId:z.string(),status:z.literal('recorded'),eventId:z.string(),recordedAt:z.string().datetime()}).strict(),
 z.object({projectId:z.string(),status:z.literal('missing'),eventId:z.null(),recordedAt:z.null()}).strict(),
 z.object({projectId:z.string(),status:z.literal('ambiguous'),eventId:z.null(),recordedAt:z.null()}).strict(),
]);
export const read={method:'GET',path:'/projects/:projectId/creation-audit',out:Output} as const;
