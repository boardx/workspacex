import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const item = z.enum(["artifact-provenance", "validation-summary", "observability-plan", "recovery-plan", "handoff-owner"]);
const evidence = z.object({
  item, releaseSha256: sha, evidenceSha256: sha, state: z.enum(["documented", "open", "unknown"]),
}).strict();
export const DeployChecklistInput = z.object({
  syntheticOnly: z.literal(true),
  releaseId: id,
  releaseSha256: sha,
  materials: z.array(evidence).max(5),
}).strict();
export const DeployChecklistOutput = z.object({
  scope: z.literal("offline-synthetic-release-evidence"),
  releaseId: id,
  releaseSha256: sha,
  checklist: z.array(z.object({
    item,
    status: z.enum(["documented", "open", "unknown", "stale-release", "missing"]),
    evidence: evidence.nullable(),
  }).strict()).length(5),
  reviewState: z.enum(["evidence-ready-for-review", "needs-resolution"]),
  humanDecisionRequired: z.literal(true),
}).strict();

const coordinateId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: coordinateId, sha256: sha }).strict();
export const DeployChecklistSourceRequest = z.object({
  compatibility: z.literal("S178-project-release-evidence-v1"),
  projectId: coordinateId,
  release: sourceRef,
  materials: z.array(sourceRef).max(5),
}).strict();
export const DeployReleaseSource = DeployChecklistInput.omit({ materials: true }).extend({ kind: z.literal("release") });
export const DeployEvidenceSource = evidence.omit({ evidenceSha256: true }).extend({
  syntheticOnly: z.literal(true), kind: z.literal("evidence"), releaseId: id,
});
const source = sourceRef.extend({ artifactId: coordinateId });
const sources = z.object({ projectId: coordinateId, release: source, materials: z.array(source).max(5) }).strict();
export const BoundDeployChecklistInput = DeployChecklistInput.extend({ sources });
export const BoundDeployChecklistOutput = DeployChecklistOutput.extend({ sources });
