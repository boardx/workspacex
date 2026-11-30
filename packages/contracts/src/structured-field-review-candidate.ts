import { z } from "zod";

const field = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const valueType = z.enum(["text", "number", "boolean"]);
export const StructuredFieldReviewInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-structured-field-review"),
  rules: z.array(z.object({ field, type: valueType, required: z.boolean() }).strict()).min(1).max(32),
  observations: z.array(z.object({ field, value: z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]) }).strict()).max(48),
}).strict();

export const StructuredFieldReviewOutput = z.object({
  checks: z.array(z.object({
    field, expectedType: valueType, observedType: valueType.nullable(),
    status: z.enum(["matches", "wrong-type", "required-missing", "optional-missing", "empty-text"]),
  }).strict()).min(1).max(32),
  undeclared: z.array(field).max(48),
  humanReviewRequired: z.literal(true),
}).strict();
