import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.object({ versionId: id, sha256: digest }).strict();
const wording = z.string().min(1).max(1500);
const section = z.object({ sectionId: id, text: wording, anchor: id }).strict();
const replacement = z.object({
  intent: z.literal("replace"), sectionId: id, expectedTextSha256: digest, proposedText: wording, anchor: id,
}).strict();
const addition = z.object({
  intent: z.literal("add"), sectionId: id, proposedText: wording, anchor: id,
}).strict();

export const PolicyDraftingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("assemble-policy-review-draft"),
  scope: z.object({ projectId: id, policyId: id, jurisdiction: overlay }).strict(),
  baseline: z.object({
    source, policyId: id, jurisdiction: overlay, sections: z.array(section).max(20),
  }).strict(),
  changeBrief: z.object({
    source, policyId: id, jurisdiction: overlay, baselineVersionId: id,
    changes: z.array(z.discriminatedUnion("intent", [replacement, addition])).min(1).max(20),
  }).strict(),
}).strict();

export const PolicyDraftingCandidateOutput = z.object({
  scope: PolicyDraftingCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-source", "blocked-overlay"]),
  evidence: z.object({ baseline: source, changeBrief: source }).strict(),
  draftSections: z.array(z.object({
    sectionId: id, text: wording,
    origin: z.enum(["baseline", "change-brief"]), anchor: id,
  }).strict()).max(40),
  findings: z.array(z.object({
    sectionId: id,
    status: z.enum(["drafted-replacement", "drafted-addition", "section-missing", "already-present", "expected-text-mismatch"]),
    briefAnchor: id,
    baselineAnchor: id.nullable(),
  }).strict()).max(20),
  assumptions: z.tuple([z.literal("synthetic-review-draft-only")]),
  recommendedActions: z.array(z.enum(["select-matching-policy-and-brief", "confirm-current-section", "review-proposed-draft"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), baselineMatchesBrief: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
