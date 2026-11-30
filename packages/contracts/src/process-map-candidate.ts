import { z } from "zod";

const id = z.string().min(1).max(80);
export const SyntheticProcessMapInput = z.object({
  syntheticOnly: z.literal(true),
  processKey: id,
  handoff: z.object({ fromLane: id, toLane: id }).strict(),
  observations: z.array(z.object({
    evidenceId: id,
    queuedAtMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    startedAtMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  }).strict()).max(300),
}).strict();

export const SyntheticProcessMapOutput = z.object({
  scope: z.literal("handoff-wait-preview"),
  processKey: id,
  wait: z.object({
    kind: z.literal("wait"),
    lane: id,
    timing: z.discriminatedUnion("basis", [
      z.object({ basis: z.literal("unknown") }).strict(),
      z.object({
        basis: z.literal("measured"), p50Ms: z.number().int(), p90Ms: z.number().int(),
        evidenceIds: z.array(id).min(1), sampleCount: z.number().int().min(1),
      }).strict(),
    ]),
  }).strict(),
  openQuestions: z.array(z.string()),
}).strict();

const SourceLocator = z.object({
  versionId: id,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

export const ProcessMapSourceTrialRequest = z.object({
  compatibility: z.literal("S018-project-log-v1"),
  projectId: id,
  source: SourceLocator,
}).strict();

const BoundSource = SourceLocator.extend({ artifactId: id });

export const BoundProcessMapInput = SyntheticProcessMapInput.extend({ source: BoundSource });

export const BoundProcessMapOutput = SyntheticProcessMapOutput.extend({
  status: z.literal("draft-unconfirmed"),
  source: BoundSource,
  nodes: z.array(z.object({ id, kind: z.enum(["handoff", "wait", "activity"]), lane: id }).strict()).length(3),
  edges: z.array(z.object({ from: id, to: id, kind: z.enum(["handoff", "sequence"]) }).strict()).length(2),
});

export const ProcessMapDraftReadInput = z.object({
  trialRunId: id, versionId: id, expectedSha256: SourceLocator.shape.sha256,
}).strict();

export const ProcessMapDraftReadOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({
    status: z.literal("read"),
    receipt: z.object({ trialRunId: id, versionId: id, sha256: SourceLocator.shape.sha256 }).strict(),
    draft: BoundProcessMapOutput,
  }).strict(),
]);
