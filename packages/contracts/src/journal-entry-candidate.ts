import { z } from "zod";

const id = z.string().min(1).max(100);
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const minorUnits = z.string().regex(/^(?:0|[1-9][0-9]{0,17})$/);
const total = z.string().regex(/^(?:0|[1-9][0-9]{0,21})$/);
const signedTotal = z.string().regex(/^(?:0|-?[1-9][0-9]{0,21})$/);
const journalLine = z.object({
  lineId: id,
  accountCode: id.nullable(),
  side: z.enum(["debit", "credit"]),
  amountMinorUnits: minorUnits.nullable(),
  evidenceId: id,
}).strict();

export const JournalEntryInput = z.object({
  syntheticOnly: z.literal(true),
  period,
  currency: z.enum(["CNY", "USD"]),
  lines: z.array(journalLine).min(2).max(100),
}).strict();

export const JournalEntryOutput = z.object({
  scope: z.literal("synthetic-journal-draft"),
  period,
  currency: JournalEntryInput.shape.currency,
  lines: JournalEntryInput.shape.lines,
  status: z.enum(["balanced-draft", "unbalanced", "incomplete", "no-positive-activity"]),
  knownDebitMinorUnits: total,
  knownCreditMinorUnits: total,
  deltaMinorUnits: signedTotal.nullable(),
  missing: z.array(z.object({
    lineId: id,
    fields: z.array(z.enum(["accountCode", "amountMinorUnits"])).min(1).max(2),
  }).strict()),
  requiresHumanReview: z.literal(true),
  posted: z.literal(false),
}).strict();

const sourceRef = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const JournalEntrySourceRequest = z.object({
  compatibility: z.literal("S082-project-journal-v1"),
  projectId: id,
  source: sourceRef,
}).strict();
const source = sourceRef.extend({ artifactId: id, projectId: id });
export const BoundJournalEntryInput = JournalEntryInput.extend({ source });
export const BoundJournalEntryOutput = JournalEntryOutput.extend({ source });
