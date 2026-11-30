import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const date = z.string().date();
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const event = z.object({ eventId: id, label: z.string().min(1).max(160) }).strict();
const statement = z.object({ eventId: id, statedOn: date.nullable(), source, anchor: id }).strict();

export const LegalChronologyCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("organize-supplied-chronology-evidence"),
  scope: z.object({ projectId: id, matterId: id, jurisdiction: overlay }).strict(),
  eventIndex: z.object({
    source, matterId: id, jurisdiction: overlay, events: z.array(event).min(1).max(30),
  }).strict(),
  evidence: z.object({ source, statements: z.array(statement).max(60) }).strict(),
}).strict();

export const LegalChronologyCandidateOutput = z.object({
  scope: LegalChronologyCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  sourceRefs: z.object({ eventIndex: source, evidence: source }).strict(),
  chronology: z.array(z.object({
    date,
    entries: z.array(event.extend({ evidence: z.array(statement).min(1).max(60) })).min(1).max(30),
  }).strict()).max(30),
  unresolved: z.array(event.extend({
    status: z.enum(["date-unknown", "date-incomplete", "conflicting-dates"]), evidence: z.array(statement).max(60),
  })).max(30),
  assumptions: z.tuple([z.literal("synthetic-stated-dates-only"), z.literal("shared-date-does-not-establish-order")]),
  recommendedActions: z.array(z.enum(["select-matching-event-index", "collect-missing-dates", "review-conflicting-dates", "review-assembled-chronology"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), allEventsDated: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
