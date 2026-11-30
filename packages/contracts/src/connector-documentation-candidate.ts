import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const fieldType = z.enum(["text", "integer", "boolean", "unknown"]);
const sourceField = z.object({ name: id, type: fieldType, evidenceRef: id.nullable() }).strict();
const destinationField = sourceField.extend({ required: z.boolean() });
const mapping = z.object({ from: id, to: id }).strict();
export const ConnectorDocumentationInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("contract-documentation"),
  sources: z.array(sourceField).max(30), destinations: z.array(destinationField).min(1).max(30),
  mappings: z.array(mapping).max(30),
}).strict();

export const ConnectorDocumentationOutput = z.object({
  scope: z.literal("synthetic-connector-contract-draft"),
  destinations: z.array(destinationField.extend({
    source: sourceField.nullable(),
    sourceFieldName: id.nullable(),
    status: z.enum(["documented", "missing-required-mapping", "optional-unmapped", "unknown-source", "unknown-type", "type-mismatch", "missing-evidence"]),
  })).min(1).max(30),
  status: z.enum(["ready-for-review", "needs-resolution"]),
  humanReviewRequired: z.literal(true),
}).strict();

const sourceId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: sourceId, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const ConnectorDocumentationSourceRequest = z.object({
  compatibility: z.literal("S184-project-connector-contract-v1"),
  projectId: sourceId,
  source: sourceRef,
}).strict();
const source = sourceRef.extend({ projectId: sourceId, artifactId: sourceId });
export const BoundConnectorDocumentationInput = ConnectorDocumentationInput.extend({ source });
export const BoundConnectorDocumentationOutput = ConnectorDocumentationOutput.extend({ source });
