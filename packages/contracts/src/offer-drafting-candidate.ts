import { z } from "zod";

const id = z.string().min(1).max(100);
const version = z.object({ id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const section = z.enum(["header", "review-routing", "footer"]);
const slot = z.enum(["document-reference", "review-routing-label", "revision-label"]);
const directive = z.object({ slot, section }).strict();
export const OfferDraftingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  expectedTemplate: version,
  inspectedTemplate: version,
  requiredSlots: z.array(directive).min(1).max(3),
  observedBlankSlots: z.array(directive).max(20),
}).strict();
export const OfferDraftingCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  expectedTemplate: version,
  inspectedTemplate: version,
  status: z.enum(["review-ready", "repair-needed", "template-coordinate-mismatch"]),
  slots: z.array(directive.extend({
    status: z.enum(["exact-blank-slot", "missing", "wrong-section", "repeated", "unverified"]),
    observedSections: z.array(section).max(20),
  })).min(1).max(3),
  unexpectedSlots: z.array(directive).max(20),
  validation: z.literal("checked-template-edition-and-blank-slot-placement"),
  assumptions: z.tuple([z.literal("synthetic-empty-document-only")]),
  riskFlags: z.tuple([z.literal("human-template-review-required")]),
  recommendation: z.literal("review-blank-template-structure"),
  humanReviewRequired: z.literal(true),
}).strict();
