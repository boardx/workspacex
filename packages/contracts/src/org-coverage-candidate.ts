import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const responsibility = z.object({ process: id, unit: id, role: z.enum(["accountable", "executor"]), evidenceRef: id.nullable() }).strict();
export const OrgCoverageInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-unit-responsibilities"),
  processes: z.array(id).min(1).max(24), units: z.array(id).min(1).max(24),
  responsibilities: z.array(responsibility).max(72),
}).strict();

export const OrgCoverageOutput = z.object({
  processes: z.array(z.object({
    id, accountableUnits: z.array(id).max(24), executionUnits: z.array(id).max(24),
    issues: z.array(z.enum(["missing-accountable-unit", "multiple-accountable-units", "missing-execution-unit", "uncited-responsibility"])).max(4),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
