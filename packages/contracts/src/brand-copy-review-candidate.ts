import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const term = z.string().regex(/^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/).max(80);
const rule = z.object({
  id, term, mode: z.enum(["required", "prohibited"]), evidenceRef: id.nullable(),
}).strict();

export const BrandCopyReviewInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-brand-copy-review"),
  copy: z.string().max(2000).nullable(),
  rules: z.array(rule).min(1).max(30),
}).strict();

export const BrandCopyReviewOutput = z.object({
  findings: z.array(z.object({
    id, evidenceRef: id.nullable(),
    matches: z.number().int().min(0).max(2000).nullable(),
    status: z.enum(["as-specified", "needs-revision", "missing-copy", "missing-guideline-evidence"]),
  }).strict()).min(1).max(30),
  humanReviewRequired: z.literal(true),
}).strict();
