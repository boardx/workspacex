import { z } from "zod";

const element = z.enum([
  "customer-segments", "value-propositions", "channels", "customer-relationships", "revenue-streams",
  "key-resources", "key-activities", "key-partners", "cost-structure",
]);
const reference = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const text = z.string().trim().min(1).max(500);
const subject = z.object({
  name: text,
  kind: z.enum(["existing-business", "product-line", "proposed-venture"]),
}).strict();

export const BusinessModelCandidateInput = z.object({
  compatibility: z.literal("S199-synthetic-canvas-v1"), syntheticOnly: z.literal(true), mode: z.literal("decompose"),
  subject,
  sources: z.array(z.object({
    kind: z.enum(["document", "interview-summary", "financial-extract", "s167-output", "s008-output", "s013-output"]),
    ref: reference,
    asOf: z.string().date(),
  }).strict()).max(30),
  statements: z.array(z.object({ element, statement: text, sourceRef: reference.optional() }).strict()).max(60),
}).strict();

export const BusinessModelCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), mode: z.literal("decompose"), status: z.literal("provisional"),
    sensitivity: z.literal("exec-confidential"), subject,
    canvas: z.array(z.object({
      element,
      entries: z.array(z.discriminatedUnion("evidenceState", [
        z.object({ evidenceState: z.literal("stated"), statement: text, sourceRef: reference.optional() }).strict(),
        z.object({ evidenceState: z.literal("missing"), statement: z.null() }).strict(),
      ])).min(1).max(60),
    }).strict()).length(9),
    unmappedSourceRefs: z.array(reference).max(30),
    limitations: z.tuple([z.literal("source-claims-unverified"), z.literal("unit-economics-not-evaluated")]),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.literal("BMODEL_INPUT_INVALID") }).strict(),
]);
