import { z } from "zod";

const id = z.string().min(1).max(160);
const evidenceRef = z.string().regex(/^artifact-version:[A-Za-z0-9_-]{1,160}$/);
const evidenceKind = z.enum(["interview", "policy-doc", "event-log", "ticket-records", "meeting-notes", "measurement"]);

// Read-only W055 preparation subset. This does not describe workflow admission.
export const ProcessInspectionInput = z.object({
  mode: z.enum(["diagnose_and_plan", "pilot_review"]),
  processKey: id,
  processName: z.string().min(1).max(200),
  processOwnerRole: id,
  policyRef: id,
  locale: z.enum(["zh-CN", "en-US"]),
  timeZone: id,
  lens: z.enum(["general", "lean", "quality"]).default("general"),
  audienceLevel: z.enum(["org-internal", "analysis-team"]).default("org-internal"),
  trigger: z.object({
    reason: z.enum(["complaint", "metric-deviation", "audit-finding", "periodic-review", "owner-request"]),
    problemStatement: z.string().min(1).max(1500),
  }).strict().optional(),
  evidence: z.array(z.object({ kind: evidenceKind, ref: evidenceRef }).strict()).max(60).default([]),
  planInstanceRef: id.optional(),
  pilotResults: z.array(z.object({
    pilotId: id, metricSeriesRef: id, counterMetricSeriesRef: id.optional(),
  }).strict()).max(60).optional(),
}).strict();

const pilotArtifact = z.object({
  versionId: id, artifactId: id,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/), sizeBytes: z.number().int().min(1).max(262144),
}).strict();

const pilotSeriesCheck = z.discriminatedUnion("status", [
  z.object({ status: z.literal("shape-verified"), pointCount: z.number().int().min(1).max(500) }).strict(),
  z.object({ status: z.literal("invalid-series"), pointCount: z.null() }).strict(),
]);

export const ProcessInspectionResult = z.object({
  scope: z.literal("W055_READ_ONLY_INPUT_QUALITY_NOT_WORKFLOW_ADMISSION"),
  processKey: id,
  mode: ProcessInspectionInput.shape.mode,
  sources: z.array(z.object({
    ref: evidenceRef, declaredKind: evidenceKind,
    versionId: id, artifactId: id,
    contentHash: z.string().regex(/^[a-f0-9]{64}$/), sizeBytes: z.number().int().min(1).max(262144),
  }).strict()).max(60),
  pilotEvidence: z.array(z.object({
    pilotId: id, metric: pilotArtifact.nullable(), counterMetric: pilotArtifact.nullable(),
    metricCheck: pilotSeriesCheck.nullable().optional(), counterMetricCheck: pilotSeriesCheck.nullable().optional(),
  }).strict()).max(60).optional(),
  issues: z.array(id),
  ownerBindingVerified: z.literal(false),
  observationVerified: z.literal(false),
  workflowReady: z.literal(false),
  writes: z.literal(false),
}).strict();

const previewDigest = z.string().regex(/^[a-f0-9]{64}$/);

export const ProcessInspectionChatInput = ProcessInspectionInput.extend({
  expectedPreviewSha256: previewDigest.optional(),
}).strict();

export const ProcessInspectionPreview = z.object({
  status: z.literal("blocked"),
  evidence: z.enum(["missing", "declared-unverified"]),
  blockedAt: z.literal("intake"),
  nextReview: z.literal("confirm-owner-and-policy"),
  sha256: previewDigest,
}).strict();

export const inspect = {
  method: "POST",
  path: "/projects/:projectId/workflows/process-input-inspection",
  in: ProcessInspectionInput,
  out: ProcessInspectionResult,
} as const;
