import { z } from "zod";

const id = z.string().min(1).max(80);
const channel = z.enum(["landing-page", "product-email", "in-app"]);
const rule = z.object({
  ruleId: id,
  token: z.string().max(80).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/),
  kind: z.enum(["required", "avoid"]),
}).strict();
const pack = z.object({
  styleguideVersion: id,
  channel,
  rules: z.array(rule).min(1).max(50),
}).strict();

export const BrandTerminologyInput = z.object({
  syntheticOnly: z.literal(true),
  locale: z.literal("en-US"),
  channel,
  artifactVersionId: id,
  contentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  text: z.string().min(1).max(8000),
  styleguide: pack,
}).strict();

const result = z.object({
  ruleId: id,
  token: rule.shape.token,
  status: z.enum(["required-present", "required-missing", "avoided", "forbidden-present"]),
  anchor: z.object({
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    quote: z.string().min(1).max(80),
  }).strict().nullable(),
}).strict();

export const BrandTerminologyOutput = z.object({
  scope: z.literal("brand-terminology-only"),
  result: z.enum(["terminology-aligned", "revision-requested"]),
  disposition: z.literal("human-review-required"),
  channel,
  artifactVersionId: id,
  contentSha256: BrandTerminologyInput.shape.contentSha256,
  styleguideVersion: id,
  findings: z.array(result).min(1).max(50),
}).strict();
