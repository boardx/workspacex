import { z } from "zod";

const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const id = z.string().min(1).max(100);
export const MonthEndCloseCheck = z.enum(["bank-reconciliation", "subledger-tie-out", "cutoff-review", "journal-review"]);
const evidence = z.object({
  check: MonthEndCloseCheck,
  evidenceId: id,
  period,
  openExceptionCount: z.number().int().min(0).max(100_000).nullable(),
}).strict();
export const MonthEndCloseInput = z.object({
  syntheticOnly: z.literal(true),
  period,
  evidence: z.array(evidence).max(80),
}).strict();

const state = z.enum(["evidence-ready", "missing", "stale", "unknown", "conflicting", "open-exceptions"]);
export const MonthEndCloseOutput = z.object({
  period,
  scope: z.literal("month-end-evidence-checklist"),
  validation: z.enum(["ready-for-human-review", "needs-evidence-or-resolution"]),
  requiresHumanDecision: z.literal(true),
  summary: z.string().min(1).max(160),
  checks: z.array(z.object({
    check: MonthEndCloseCheck,
    state,
    currentEvidenceIds: z.array(id),
    staleEvidenceIds: z.array(id),
    openExceptionCount: z.number().int().nonnegative().nullable(),
    proposedAction: z.enum(["review-evidence", "obtain-current-evidence", "clarify-open-count", "reconcile-conflicting-counts", "resolve-open-exceptions"]),
  }).strict()).length(MonthEndCloseCheck.options.length),
  riskFlags: z.array(z.object({
    check: MonthEndCloseCheck, state: state.exclude(["evidence-ready"]),
  }).strict()).max(MonthEndCloseCheck.options.length),
}).strict();
