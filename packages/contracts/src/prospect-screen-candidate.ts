import { z } from "zod";
const id = z.string().min(1).max(100);
const domain = z.string().max(100).regex(/^[a-z0-9][a-z0-9.-]*\.example$/);
const sector = z.enum(["manufacturing", "software", "services"]);
const region = z.enum(["east", "west", "central"]);
const disposition = z.enum(["clear", "do-not-contact", "existing-customer", "competitor", "restricted-industry", "unchecked"]);
const row = z.object({ rowRef: id, domain, sector: sector.nullable(), region: region.nullable(), suppression: disposition }).strict();
export const ProspectScreenCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  criteria: z.object({ sector, region }).strict(),
  rows: z.array(row).max(40),
}).strict();
export const ProspectScreenCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  criteria: ProspectScreenCandidateInput.shape.criteria,
  companies: z.array(z.object({
    domain,
    sourceRowRefs: z.array(id).min(1).max(40),
    sector: sector.nullable(),
    region: region.nullable(),
    suppression: z.array(disposition).min(1).max(6),
    status: z.enum(["review-candidate", "suppressed", "criteria-mismatch", "coverage-gap", "conflicting-evidence"]),
  }).strict()).max(40),
  assumptions: z.tuple([z.literal("synthetic-company-records-only")]),
  riskFlags: z.tuple([z.literal("proposed-review-only")]),
  validation: z.literal("matched-company-criteria-and-checked-suppression"),
  recommendation: z.literal("review-coverage-gaps-with-authorized-records"),
  humanReviewRequired: z.literal(true),
}).strict();
