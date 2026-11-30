import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, programId: id, intent: z.literal("review-synthetic-orientation-materials"),
}).strict();
const slot = z.enum(["orientation-guide", "workspace-instructions", "training-outline", "support-directory", "feedback-guide"]);
const phase = z.enum(["before-orientation", "orientation", "follow-up"]);
const requirement = z.object({ slot, phase, required: z.boolean(), stewardRef: id.nullable() }).strict();
const material = z.object({
  materialId: id, slot, source, policy: source, status: z.enum(["available-in-fixture", "pending-review"]),
}).strict();

export const OnboardingCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, policy: source,
  requirements: z.array(requirement).min(1).max(5),
  materials: z.array(material).max(20),
}).strict();

export const OnboardingCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope, policy: source,
  phases: z.array(z.object({
    phase,
    state: z.enum(["materials-ready-for-review", "materials-held", "prior-phase-held"]),
    checks: z.array(requirement.extend({
      result: z.enum(["available-for-review", "missing-current-material", "pending-review", "conflicting-materials", "steward-unknown"]),
      matched: z.array(material).max(20),
      staleMaterialIds: z.array(id).max(20),
    })).min(1).max(5),
  }).strict()).min(1).max(3),
  unusedMaterialIds: z.array(id).max(20),
  assumptions: z.tuple([z.literal("synthetic-orientation-program-only")]),
  validation: z.literal("matched-policy-versions-and-material-slots"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("orientation-materials-only")]),
  recommendation: z.literal("review-material-and-steward-gaps"),
  humanReviewRequired: z.literal(true),
}).strict();
