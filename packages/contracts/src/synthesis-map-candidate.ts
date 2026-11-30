import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const time = z.string().datetime({ precision: 3 });
const scope = z.object({ projectId: id, topicId: id, questionIds: z.array(id).min(1).max(20) }).strict();
const provenance = z.object({
  sourceId: id, versionId: id, sha256: digest, anchor: id, rootKey: id,
}).strict();
const item = z.object({
  itemId: id, projectId: id, topicId: id, questionId: id, slotId: id, contextId: id,
  statement: z.string().min(1).max(500), sourceText: z.string().min(1).max(4000), quote: z.string().min(1).max(2000),
  offset: z.number().int().min(0).max(3999), provenance,
  revision: z.object({ decisionId: id, effectiveAt: time.nullable() }).strict().nullable(),
}).strict();

export const SynthesisMapCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, items: z.array(item).min(1).max(60),
}).strict();
export const SynthesisMapCandidateOutput = z.object({
  mode: z.literal("synthetic-proposition-map"),
  scope,
  units: z.array(z.object({
    unitId: id, questionId: id, slotId: id, contextId: id, statement: item.shape.statement,
    revision: item.shape.revision, knowledgeState: z.enum(["待复核", "被替代"]),
    provenance: z.array(provenance.extend({ itemId: id, quote: item.shape.quote })).min(1).max(60),
  }).strict()).max(60),
  relations: z.array(z.object({
    from: id, to: id, type: z.enum(["contradicts", "supersedes"]),
    rationale: z.enum(["different-statements-in-same-context", "later-decision-version"]),
  }).strict()).max(1770),
  gaps: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("uncovered-rq"), questionId: id }).strict(),
    z.object({ kind: z.literal("single-cluster"), unitId: id }).strict(),
    z.object({ kind: z.literal("ordering-unknown"), questionId: id, slotId: id, contextId: id }).strict(),
  ])).max(140),
  outOfScope: z.array(z.object({ itemId: id, reason: z.literal("outside-topic-or-question") }).strict()).max(60),
  mergedDuplicates: z.number().int().min(0).max(59),
  sourceAuthorityVerified: z.literal(false),
  humanReviewRequired: z.literal(true),
}).strict();
