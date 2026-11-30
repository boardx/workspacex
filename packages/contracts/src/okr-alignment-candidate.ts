import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const level = z.enum(["company", "division", "team"]);
const source = z.object({
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const text = z.string().trim().min(1).max(160);
const krCount = z.number().int().min(1).max(30);
const flags = z.enum(["no-baseline", "no-target", "no-owner", "no-metric-source", "output-type"]);
const need = z.enum(["metric-definition", "baseline"]);

export const OkrAlignmentFixture = z.object({
  compatibility: z.literal("S198-synthetic-cycle-v1"),
  cycle: z.object({ name: text, start: z.string().date(), end: z.string().date() }).strict(),
  objectives: z.array(z.object({
    objectiveId: id, level, text, alignsTo: z.array(id).max(10).optional(),
  }).strict()).min(1).max(100),
  keyResults: z.array(z.object({
    krId: id, objectiveId: id, type: z.enum(["outcome", "output"]).optional(),
    baseline: z.number().finite().nullable().optional(), target: z.number().finite().nullable().optional(),
    ownerRef: id.optional(), metricRef: id.optional(),
  }).strict()).max(200),
  config: z.object({
    krPerObjective: z.object({ min: krCount, max: krCount }).strict().optional(),
    outputShareThreshold: z.number().min(0).max(1).optional(),
  }).strict().optional(),
}).strict();

export const OkrAlignmentCandidateInput = OkrAlignmentFixture.extend({
  syntheticOnly: z.literal(true), mode: z.literal("cycle-setup-check"), source,
});

export const OkrAlignmentCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), mode: z.literal("cycle-setup-check"), scope: z.literal("synthetic-structure-check"),
    cycle: OkrAlignmentFixture.shape.cycle, source,
    alignment: z.object({
      orphans: z.array(id).max(100),
      edges: z.array(z.object({ from: id, to: id }).strict()).max(1000),
      levelsCoverage: z.object({
        company: z.number().int().nonnegative(), division: z.number().int().nonnegative(), team: z.number().int().nonnegative(),
      }).strict(),
    }).strict(),
    krQuality: z.array(z.object({ krId: id, flags: z.array(flags).max(5) }).strict()).max(200),
    coverage: z.object({
      objectivesWithoutKr: z.array(id).max(100), krCountOutOfRange: z.array(id).max(100),
      krWithoutObjective: z.array(id).max(200), outputShare: z.number().min(0).max(1).nullable(),
      outputShareAboveThreshold: z.boolean().nullable(),
    }).strict(),
    definitionRequests: z.array(z.object({ krId: id, need }).strict()).max(400),
  }).strict(),
  z.object({
    ok: z.literal(false),
    error: z.enum(["OKR_INPUT_INVALID", "OKR_ALIGNS_TO_LOWER_LEVEL", "OKR_CYCLE_MISMATCH"]),
  }).strict(),
]);
