import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const date = z.string().date();
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const kind = z.enum(["rule-record", "decision-record", "commentary"]);
const position = z.enum(["supports", "opposes", "context"]);
const anchor = z.object({ blockId: id, quote: z.string().min(1).max(1000) }).strict();
const record = z.object({
  issueId: id, source, jurisdiction: overlay, kind, position, anchor,
  effectiveFrom: date, effectiveUntil: date.nullable(),
}).strict();

export const LegalResearchCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("check-closed-corpus-research-evidence"),
  scope: z.object({ projectId: id, jurisdiction: overlay, asOf: date }).strict(),
  researchPlan: z.object({
    source, jurisdiction: overlay,
    issues: z.array(z.object({ issueId: id, requiredKinds: z.array(kind).min(1).max(3) }).strict()).min(1).max(15),
  }).strict(),
  corpus: z.object({ source, records: z.array(record).max(60) }).strict(),
}).strict();

const citation = record.pick({ source: true, kind: true, position: true, anchor: true });
export const LegalResearchCandidateOutput = z.object({
  scope: LegalResearchCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  evidence: z.object({ researchPlan: source, corpus: source }).strict(),
  issueMatrix: z.array(z.object({
    issueId: id,
    status: z.enum(["coverage-complete", "coverage-gap", "conflicting-positions", "blocked-overlay"]),
    missingKinds: z.array(kind).max(3),
    citations: z.array(citation).max(60),
    excluded: z.array(z.object({
      source, blockId: id, reason: z.enum(["other-jurisdiction", "outside-as-of-window"]),
    }).strict()).max(60),
  }).strict()).min(1).max(15),
  assumptions: z.tuple([z.literal("coverage-of-supplied-synthetic-corpus-only")]),
  unknownIssueIds: z.array(id).max(15),
  recommendedActions: z.array(z.enum(["select-matching-research-plan", "collect-missing-source-types", "review-conflicting-positions"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), allIssueChecklistsCovered: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "corpus-gap", "conflicting-positions"])).max(3),
  humanDecisionRequired: z.literal(true),
}).strict();
