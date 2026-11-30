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

const reconciliationReceipt = z.object({
  trialRunId: id,
  versionId: id,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
export const BoundMonthEndCloseRequest = z.object({
  compatibility: z.literal("S084-finance-reconciliation-v1"),
  projectId: id,
  reconciliation: reconciliationReceipt,
}).strict();

const financeEvidence = z.object({
  receipt: reconciliationReceipt,
  reconciliationStatus: z.enum(["pass", "fail", "unverifiable"]),
  exceptionCount: z.number().int().min(0).max(10_000),
  underlyingSources: z.object({
    pbc: z.object({ artifactId: id, versionId: id, sha256: reconciliationReceipt.shape.sha256 }).strict(),
    ledger: z.object({ artifactId: id, versionId: id, sha256: reconciliationReceipt.shape.sha256 }).strict(),
  }).strict(),
}).strict();
export const BoundMonthEndCloseInput = z.object({
  period,
  projectId: id,
  financeEvidence,
}).strict();
export const BoundMonthEndCloseOutput = MonthEndCloseOutput.extend({
  validation: z.literal("needs-evidence-or-resolution"),
  financeEvidence,
});

const bankSource = z.object({
  artifactId: id, versionId: id, sha256: reconciliationReceipt.shape.sha256, anchor: id,
}).strict();

export const MonthEndBankEvidence = z.object({
  check: z.literal("bank-reconciliation"), projectId: id, accountId: id, period, currency: z.enum(["USD", "CNY"]),
  state: z.enum(["evidence-ready", "unknown", "open-exceptions"]),
  deltaMinor: z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/).nullable(),
  sourceRefs: z.object({ bank: bankSource, ledger: bankSource }).strict(),
  requiresHumanDecision: z.literal(true),
}).strict();

export const BankMonthEndCloseInput = BoundMonthEndCloseInput.extend({
  bankEvidence: MonthEndBankEvidence.nullable(),
});
export const BankMonthEndCloseOutput = BoundMonthEndCloseOutput.extend({
  bankEvidence: MonthEndBankEvidence.nullable(),
});

export const MonthEndCutoffEvidence = z.object({
  check: z.literal("cutoff-review"), projectId: id, period,
  source: bankSource.omit({ anchor: true }),
  state: z.enum(["evidence-ready", "unknown", "open-exceptions"]),
  observedExceptionCount: z.number().int().min(0).max(200),
  findings: z.array(z.object({
    entryId: id,
    servicePeriod: period.nullable(),
    postingPeriod: period.nullable(),
    anchor: id,
    status: z.enum(["unknown", "outside-period", "aligned", "cutoff-difference"]),
  }).strict()).max(200),
  requiresHumanDecision: z.literal(true),
}).strict();

export const CutoffMonthEndCloseInput = BankMonthEndCloseInput.extend({
  cutoffEvidence: MonthEndCutoffEvidence.nullable(),
});
export const CutoffMonthEndCloseOutput = BankMonthEndCloseOutput.extend({
  cutoffEvidence: MonthEndCutoffEvidence.nullable(),
});

export const MonthEndSubledgerEvidence = z.object({
  check: z.literal("subledger-tie-out"), projectId: id, period, controlGroup: id, currency: z.enum(["USD", "CNY"]),
  state: z.enum(["evidence-ready", "unknown", "open-exceptions"]),
  observedDifferences: z.number().int().min(0).max(200),
  sourceRefs: z.object({
    subledger: bankSource.omit({ anchor: true }), generalLedger: bankSource.omit({ anchor: true }),
  }).strict(),
  findings: z.array(z.object({
    accountRef: id,
    status: z.enum(["matched", "difference", "unknown", "missing-subledger", "missing-general-ledger"]),
    deltaMinor: MonthEndBankEvidence.shape.deltaMinor,
    subledgerAnchor: id.nullable(), generalLedgerAnchor: id.nullable(),
  }).strict()).max(400),
  requiresHumanDecision: z.literal(true),
}).strict();

export const SubledgerMonthEndCloseInput = CutoffMonthEndCloseInput.extend({
  subledgerEvidence: MonthEndSubledgerEvidence.nullable(),
});
export const SubledgerMonthEndCloseOutput = CutoffMonthEndCloseOutput.extend({
  subledgerEvidence: MonthEndSubledgerEvidence.nullable(),
});

export const MonthEndJournalEvidence = z.object({
  check: z.literal("journal-review"), projectId: id, period, source: bankSource.omit({ anchor: true }),
  state: z.enum(["evidence-ready", "unknown", "open-exceptions"]),
  observedExceptions: z.number().int().min(0).max(200),
  findings: z.array(z.object({
    entryId: id,
    status: z.enum(["issue-open", "same-person", "review-unverified", "no-issue-recorded"]),
    journalAnchor: id, reviewAnchor: id.nullable(),
  }).strict()).max(200),
  requiresHumanDecision: z.literal(true),
}).strict();

export const JournalMonthEndCloseInput = SubledgerMonthEndCloseInput.extend({
  journalEvidence: MonthEndJournalEvidence.nullable(),
});
export const JournalMonthEndCloseOutput = SubledgerMonthEndCloseOutput.extend({
  journalEvidence: MonthEndJournalEvidence.nullable(),
  validation: MonthEndCloseOutput.shape.validation,
});
