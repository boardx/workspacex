import { z } from "zod";

const id = z.string().min(1).max(120);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const size = z.number().int().nonnegative().max(262144);
const exactRef = z.object({ artifactId: id, versionId: id, sizeBytes: size, sha256: digest }).strict();
const requested = exactRef.extend({ required: z.boolean() });
const supplied = z.object({
  artifactId: id,
  versionId: id,
  contentBase64: z.string().max(349528).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
}).strict();

export const DataPackBuilderInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("build-data-pack-manifest"),
  scope: z.object({ projectId: id, packId: id }).strict(),
  requested: z.array(requested).min(1).max(20),
  supplied: z.array(supplied).max(20),
  budgetBytes: z.number().int().positive().max(262144),
}).strict();

const state = z.enum(["verified", "missing", "version-mismatch", "size-mismatch", "digest-mismatch", "ambiguous"]);
const finding = z.object({ ref: requested, state, observedSizeBytes: z.number().int().nonnegative().max(262146).nullable() }).strict();

export const DataPackBuilderOutput = z.object({
  scope: DataPackBuilderInput.shape.scope,
  summary: z.enum(["ready-for-review", "blocked"]),
  manifest: z.object({
    budgetBytes: DataPackBuilderInput.shape.budgetBytes,
    verifiedBytes: z.number().int().nonnegative().max(5242880),
    entries: z.array(exactRef).max(20),
  }).strict(),
  evidence: z.array(finding).min(1).max(20),
  assumptions: z.tuple([z.literal("supplied-synthetic-bytes-only")]),
  unknowns: z.array(finding).max(20),
  recommendedActions: z.array(z.enum(["resolve-required-source", "resolve-optional-source", "reduce-pack-size"])).max(3),
  validation: z.object({ requiredVerified: z.boolean(), withinBudget: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["unverified-required-source", "unverified-optional-source", "over-budget"])).max(3),
  humanDecisionRequired: z.literal(true),
}).strict();
