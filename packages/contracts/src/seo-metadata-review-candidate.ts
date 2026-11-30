import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const metadata = z.string().max(350).nullable();
export const SeoMetadataReviewInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-seo-metadata-review"),
  pages: z.array(z.object({ id, evidenceRef: id.nullable(), title: metadata, description: metadata }).strict()).min(1).max(40),
}).strict();
const field = z.object({
  state: z.enum(["distinct", "duplicate", "observed-empty", "unknown"]),
  duplicates: z.array(id).max(39),
}).strict();
export const SeoMetadataReviewOutput = z.object({
  pages: z.array(z.object({ id, evidenceRef: id.nullable(), title: field, description: field }).strict()).min(1).max(40),
  humanReviewRequired: z.literal(true),
}).strict();
