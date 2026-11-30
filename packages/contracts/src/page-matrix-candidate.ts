import { z } from "zod";

const slug = z.string().max(40).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const ref = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const item = z.object({ slug, evidenceRef: ref.nullable() }).strict();
const path = z.string().max(130).regex(/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const PageMatrixInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-page-candidates"),
  prefix: slug, categories: z.array(item).min(1).max(8), locations: z.array(item).min(1).max(8),
  excludedPairs: z.array(z.object({ category: slug, location: slug }).strict()).max(64),
  occupiedPaths: z.array(path).max(64),
}).strict();
export const PageMatrixOutput = z.object({
  candidates: z.array(z.object({
    category: slug, location: slug, path, evidenceRefs: z.array(ref).max(2),
    state: z.enum(["excluded", "path-occupied", "missing-evidence", "ready-for-review"]),
  }).strict()).min(1).max(64),
  humanReviewRequired: z.literal(true),
}).strict();
