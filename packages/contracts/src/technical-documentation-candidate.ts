import { z } from "zod";

const label = z.string().regex(/^[a-z][a-z0-9-]{0,23}$/);
const sourceId = z.string().regex(/^s[1-9][0-9]{0,3}$/);
const factId = z.string().regex(/^f[1-9][0-9]{0,3}$/);
const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
const source = z.object({
  sourceId, version, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const fact = z.object({
  factId, component: label, counterpart: label, relation: z.enum(["depends-on", "reads-from", "writes-to"]),
  evidenceRef: sourceId.nullable(),
}).strict();
const metadata = z.object({ owner: label.nullable(), appliesTo: version.nullable(), reviewBy: z.enum(["before-next-release", "on-contract-change"]).nullable() }).strict();
export const TechnicalDocumentationInput = z.object({
  syntheticOnly: z.literal(true), docType: z.literal("architecture"),
  audience: z.literal("author-team"),
  readerTask: z.literal("review-component-relationships"), locale: z.enum(["zh-CN", "en-US"]),
  sources: z.array(source).max(20),
  facts: z.array(fact).min(1).max(30),
  metadata,
}).strict();

export const TechnicalDocumentationOutput = z.object({
  scope: z.literal("synthetic-technical-documentation"),
  status: z.literal("draft"),
  docType: TechnicalDocumentationInput.shape.docType,
  audience: TechnicalDocumentationInput.shape.audience,
  readerTask: TechnicalDocumentationInput.shape.readerTask,
  sections: z.array(z.object({
    kind: z.enum(["high-level-design", "data-flow"]),
    title: z.string(),
    content: z.string(),
    claims: z.array(fact.extend({ claimState: z.enum(["evidenced", "unverified"]) })).max(30),
  }).strict()).length(2),
  metadata: metadata.extend({ lastVerifiedAt: z.null(), verifiedBy: z.null() }),
  publishReadiness: z.enum(["ready-for-review", "needs-metadata"]),
  sourceVersions: z.array(source).max(20),
  unverifiedClaimCount: z.number().int().min(0).max(30),
  requiresHumanReview: z.literal(true),
}).strict();

const artifactId = z.string().min(1).max(160);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const trialRef = z.object({ trialRunId: artifactId, versionId: artifactId, sha256: digest }).strict();
export const TechnicalDocumentationSourceRequest = TechnicalDocumentationInput.pick({ locale: true, metadata: true }).extend({
  compatibility: z.literal("S179-current-architecture-draft-v1"),
  projectId: artifactId,
  architecture: trialRef,
});
const provenance = z.object({
  projectId: artifactId,
  architecture: trialRef,
  graph: z.object({ artifactId, versionId: artifactId, sha256: digest }).strict(),
}).strict();
export const BoundTechnicalDocumentationInput = TechnicalDocumentationInput.extend({ provenance });
export const BoundTechnicalDocumentationOutput = TechnicalDocumentationOutput.extend({ provenance });
