import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const component = z.object({
  id, responsibility: z.enum(["interface", "application", "storage", "integration", "background-job"]),
  evidenceRef: id.nullable(),
}).strict();
const dependency = z.object({
  dependent: id, prerequisite: id, evidenceRef: id.nullable(),
}).strict();
export const ArchitectureDesignInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.string().min(1).max(200),
  components: z.array(component).min(1).max(30),
  dependencies: z.array(dependency).max(60),
}).strict();
const risk = z.discriminatedUnion("code", [
  z.object({ code: z.literal("unmapped-dependency"), dependent: id, prerequisite: id }).strict(),
  z.object({ code: z.literal("dependency-cycle-or-blocked"), componentIds: z.array(id).min(1).max(30) }).strict(),
  z.object({ code: z.literal("component-evidence-missing"), componentId: id }).strict(),
  z.object({ code: z.literal("dependency-evidence-missing"), dependent: id, prerequisite: id }).strict(),
]);
export const ArchitectureDesignOutput = z.object({
  scope: z.literal("synthetic-architecture-dependency-draft"),
  validation: z.enum(["ready-for-review", "needs-resolution"]),
  components: ArchitectureDesignInput.shape.components,
  dependencies: ArchitectureDesignInput.shape.dependencies,
  prerequisiteLayers: z.array(z.array(id).min(1).max(30)).max(30),
  risks: z.array(risk).max(151),
  requiresHumanReview: z.literal(true),
}).strict();

const sourceId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: sourceId, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const ArchitectureDesignSourceRequest = z.object({
  compatibility: z.literal("S173-project-architecture-v1"),
  projectId: sourceId,
  source: sourceRef,
}).strict();
const source = sourceRef.extend({ projectId: sourceId, artifactId: sourceId });
export const BoundArchitectureDesignInput = ArchitectureDesignInput.extend({ source });
export const BoundArchitectureDesignOutput = ArchitectureDesignOutput.extend({ source });
