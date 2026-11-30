import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const requirement = z.object({
  requirementId: id, statement: z.string().min(1).max(240), evidenceRef: id.nullable(),
}).strict();
const interfaceSpec = z.object({
  interfaceId: id, consumer: id, provider: id, contractRef: id.nullable(),
  effect: z.enum(["read", "write", "unknown"]),
}).strict();
const mapping = z.object({ requirementId: id, interfaceId: id, rationaleRef: id.nullable() }).strict();
export const SystemDesignInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.string().min(1).max(180),
  requirements: z.array(requirement).min(1).max(20),
  interfaces: z.array(interfaceSpec).max(30),
  mappings: z.array(mapping).max(60),
}).strict();
const requirementBlocker = z.enum(["missing-requirement-evidence", "no-interface-mapping", "unresolved-interface"]);
const interfaceBlocker = z.enum(["missing-interface-contract", "unknown-effect", "no-requirement-mapping"]);
export const SystemDesignOutput = z.object({
  scope: z.literal("synthetic-system-design-draft"),
  intent: SystemDesignInput.shape.intent,
  requirements: z.array(requirement.extend({
    interfaceIds: z.array(id).max(30), blockers: z.array(requirementBlocker).max(3),
  })).min(1).max(20),
  interfaces: z.array(interfaceSpec.extend({
    requirementIds: z.array(id).max(20), blockers: z.array(interfaceBlocker).max(3),
  })).max(30),
  mappings: z.array(mapping.extend({
    status: z.enum(["documented", "missing-rationale", "unresolved-reference"]),
  })).max(60),
  validation: z.enum(["ready-for-review", "needs-resolution"]),
  requiresHumanReview: z.literal(true),
}).strict();

const sourceId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: sourceId, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const SystemDesignSourceRequest = z.object({
  compatibility: z.literal("S174-project-system-design-v1"),
  projectId: sourceId,
  source: sourceRef,
}).strict();
const source = sourceRef.extend({ projectId: sourceId, artifactId: sourceId });
export const BoundSystemDesignInput = SystemDesignInput.extend({ source });
export const BoundSystemDesignOutput = SystemDesignOutput.extend({ source });
