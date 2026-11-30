import { z } from "zod";

const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/u);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const unit = z.enum(["user", "account"]);
export const ActivationCohortCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  unit,
  dataCutoff: date,
  eventTaxonomy: z.array(id).min(1).max(40),
  consentCoverage: z.enum(["complete", "pre-consent-dropped", "unknown"]),
  retention: z.object({ event: id, horizonDays: z.number().int().min(1).max(180), activeRule: z.literal("any") }).strict(),
  candidate: z.object({ event: id, threshold: z.number().int().min(1).max(20),
    windowDays: z.number().int().min(1).max(30) }).strict(),
  subjects: z.array(z.object({
    subjectId: id, unit, signUpDate: date,
    events: z.array(z.object({ eventId: id, kind: id, at: date }).strict()).max(100),
  }).strict()).max(500),
}).strict();

export const ActivationCohortCandidateOutput = z.object({
  mode: z.literal("synthetic-activation-coverage"),
  unit,
  population: z.object({ observed: z.number().int().nonnegative(), eligible: z.number().int().nonnegative(),
    censored: z.number().int().nonnegative(), activated: z.number().int().nonnegative() }).strict(),
  activationCoverage: z.number().min(0).max(1).nullable(),
  topOfFunnelBiased: z.boolean(),
  retentionEvaluated: z.literal(false),
}).strict();
