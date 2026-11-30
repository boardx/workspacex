import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const quote = z.string().min(1).max(500).regex(/\S/u);
const evidence = z.object({ segmentId: id, quote }).strict();
const dated = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const segment = z.object({ segmentId: id, side: z.enum(["us", "them", "unknown"]), text: z.string().min(1).max(1000) }).strict();

export const SalesNextStepCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  callStatus: z.literal("ended"),
  nextStepId: id,
  segments: z.array(segment).min(1).max(100),
  annotations: z.array(evidence.extend({
    posture: z.enum(["explicit-acceptance", "stated-commitment", "tentative"]),
    dateAsStated: dated.optional(),
  })).max(20),
}).strict();

export const SalesNextStepCandidateOutput = z.object({
  mode: z.literal("synthetic-next-step-evidence"),
  nextStepId: id,
  status: z.enum(["mutual-dated", "mutual-undated", "one-sided", "none"]),
  dateAsStated: dated.nullable(),
  dateIssue: z.enum(["none", "missing-shared-date", "conflicting-dates"]),
  evidence: z.array(evidence.extend({ side: z.enum(["us", "them"]) })).max(20),
  annotationAuthority: z.literal("fixture-declared"),
  crmChangeProposals: z.array(z.never()).max(0),
}).strict();
