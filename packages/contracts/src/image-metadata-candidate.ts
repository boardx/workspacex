import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const ImageMetadataInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-image-metadata"),
  images: z.array(z.object({
    id, role: z.enum(["decorative", "informative"]),
    alt: z.string().max(250).nullable(), evidenceRef: id.nullable(),
    payloadBytes: z.number().int().min(1).max(100_000_000).nullable(),
  }).strict()).min(1).max(40),
  maxPayloadBytes: z.number().int().min(1).max(100_000_000),
}).strict();

export const ImageMetadataOutput = z.object({
  findings: z.array(z.object({
    id, evidenceRef: id.nullable(),
    text: z.enum(["unknown", "appropriate-form", "informative-alt-missing", "decorative-alt-nonempty"]),
    payload: z.enum(["unknown", "within-budget", "above-budget"]),
  }).strict()).min(1).max(40),
  humanReviewRequired: z.literal(true),
}).strict();
