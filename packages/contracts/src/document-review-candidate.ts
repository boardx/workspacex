import { z } from "zod";

const id = z.string().min(1).max(80);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string().min(1).max(500);
const block = z.object({ blockId: id, text }).strict();
const criterion = z.object({ criterionId: id, blockId: id, requiredText: text }).strict();
const standard = z.object({ standardId: id, standardVersion: id, criteria: z.array(criterion).max(50) }).strict();

export const SyntheticDocumentReviewInput = z.object({
  syntheticOnly: z.literal(true),
  artifactVersionId: id,
  contentHash: hash,
  expectedBlockIds: z.array(id).min(1).max(100),
  blocks: z.array(block).max(100),
  reviewStandard: standard.optional(),
}).strict();

export const SyntheticDocumentReviewOutput = z.object({
  scope: z.literal("exact-text-criteria-only"),
  artifactVersionId: id,
  contentHash: hash,
  reviewStandard: standard.pick({ standardId: true, standardVersion: true }),
  parseCoverage: z.number().min(0.95).max(1),
  notReviewed: z.array(id),
  criteria: z.array(z.object({
    criterionId: id, status: z.enum(["met", "not-met"]),
    anchor: z.object({ blockId: id, quote: z.string().max(500), absenceNote: text.optional() }).strict(),
  }).strict()).min(1),
}).strict();

const ReviewSourceLocator = z.object({ versionId: id, sha256: hash }).strict();
const ReviewSources = z.object({
  projectId: id,
  document: ReviewSourceLocator.extend({ artifactId: id }),
  standard: ReviewSourceLocator.extend({ artifactId: id }),
}).strict();

export const DocumentReviewSourceRequest = z.object({
  compatibility: z.literal("S014-project-review-v1"), projectId: id,
  document: ReviewSourceLocator, standard: ReviewSourceLocator,
}).strict();
export const ProjectReviewStandard = standard.extend({ criteria: standard.shape.criteria.min(1) });
export const BoundDocumentReviewInput = SyntheticDocumentReviewInput.extend({
  reviewStandard: ProjectReviewStandard, sources: ReviewSources,
});
export const BoundDocumentReviewOutput = SyntheticDocumentReviewOutput.extend({
  status: z.literal("pending-review"), sources: ReviewSources,
});

export const DocumentReviewDraftReadInput = z.object({ trialRunId: id, versionId: id, expectedSha256: hash }).strict();
export const DocumentReviewDraftReadOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({ status: z.literal("read"), receipt: DocumentReviewDraftReadInput, draft: BoundDocumentReviewOutput }).strict(),
]);

const criterionSeverity = z.enum(["blocker", "major", "minor"]);

export const DocumentReviewDispositionInput = BoundDocumentReviewInput.extend({
  reviewStandard: ProjectReviewStandard.extend({
    criteria: z.array(criterion.extend({ defaultSeverity: criterionSeverity })).min(1).max(50),
  }),
});

export const DocumentReviewDispositionOutput = BoundDocumentReviewOutput.extend({
  dispositionScope: z.literal("explicit-criteria-only"),
  findings: z.array(z.object({
    criterionId: id,
    severity: criterionSeverity,
    status: z.literal("open"),
    anchor: z.object({ blockId: id, quote: z.literal(""), absenceNote: text }).strict(),
    requiredOutcome: text,
  }).strict()),
  recommendedDisposition: z.enum(["revise", "approve-with-changes", "approve-recommended"]),
});
