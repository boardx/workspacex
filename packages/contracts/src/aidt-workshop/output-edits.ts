import { z } from "zod";
import { AidtEntityId, StageId } from "../aidt-stages";

const revision = z.number().int().min(0).max(2147483647);
const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,255}$/).refine(s => !["constructor", "prototype", "__proto__"].includes(s));
const fields = z.record(key, z.string().max(100000)).refine(values => Object.keys(values).length <= 128);
export const AidtOutputEditTarget = z.object({
  projectId: z.string().min(1), stageId: StageId, entityId: AidtEntityId,
  templateId: key, sourceRevision: revision.min(1),
}).strict();
export type AidtOutputEditTarget = z.infer<typeof AidtOutputEditTarget>;
export const AidtOutputEdits = z.object({ revision, fields }).strict();
export type AidtOutputEdits = z.infer<typeof AidtOutputEdits>;
export const AidtOutputEditCommand = z.object({ expectedRevision: revision.max(2147483646), fields }).strict();
export type AidtOutputEditCommand = z.infer<typeof AidtOutputEditCommand>;
export const AIDT_OUTPUT_EDIT_PATH = "/projects/:projectId/aidt/stages/:stageId/entities/:entityId/outputs/:templateId/revisions/:sourceRevision/edits";
