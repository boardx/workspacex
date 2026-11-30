import { z } from "zod";

const id = z.string().min(1).max(100);
const text = z.string().min(1).max(600).regex(/^[^\u0000-\u001f\u007f\uD800-\uDFFF]+$/u);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, briefId: id, intent: z.literal("assemble-synthetic-long-form-draft"), locale: z.literal("en-US"),
}).strict();
const section = z.object({
  sectionId: id, role: z.enum(["overview", "process", "checklist", "limits"]), requiredPointIds: z.array(id).min(1).max(8),
}).strict();
const material = z.object({
  materialId: id, pointId: id, state: z.enum(["available-for-draft", "unresolved"]),
  excerpt: text, sourceText: z.string().min(1).max(4000), offset: z.number().int().min(0).max(3999), source,
}).strict();

export const ContentCreationCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, subjectLabel: id,
  outline: z.array(section).min(2).max(4),
  materials: z.array(material).max(48),
}).strict();

export const ContentCreationCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  scope,
  subjectLabel: id,
  state: z.enum(["draft-for-review", "partial-draft-for-review", "evidence-needed"]),
  sections: z.array(section.extend({
    heading: z.enum(["Overview", "Process", "Checklist", "Limits"]),
    coverage: z.array(z.object({
      pointId: id, state: z.enum(["ready", "missing-evidence", "unresolved-evidence", "conflicting-evidence"]),
      provenance: z.array(z.object({ materialId: id, source }).strict()).max(48),
    }).strict()).min(1).max(8),
    paragraphs: z.array(text).min(1).max(8).nullable(),
  })).min(2).max(4),
  unusedMaterialIds: z.array(id).max(48),
  assumptions: z.tuple([z.literal("synthetic-outline-and-literal-source-materials")]),
  validation: z.literal("checked-outline-coverage-and-verbatim-evidence"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("draft-not-approved")]),
  recommendation: z.literal("review-sections-and-resolve-gaps"),
  humanReviewRequired: z.literal(true),
}).strict();
