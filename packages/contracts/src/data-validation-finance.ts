import { z } from "zod";

const id = z.string().min(1).max(80);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const sourceRef = z.object({ versionId: id, sha256 }).strict();
const boundRef = sourceRef.extend({ artifactId: id });
const money = z.string().regex(/^(?:0|-?[1-9]\d{0,17})$/);
const total = z.string().regex(/^(?:0|-?[1-9]\d{0,23})$/);
const currency = z.enum(["CNY", "USD"]);
const key = z.tuple([id, id]);
const row = z.object({ key, amountMinorUnits: money.nullable() }).strict();
const window = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);

export const FinanceLedgerSourceFile = z.object({
  syntheticOnly: z.literal(true),
  dataset: z.enum(["pbc", "ledger"]),
  currency,
  period: window,
  rows: z.array(row).min(1).max(5000),
}).strict();

export const FinanceLedgerTrialRequest = z.object({
  compatibility: z.literal("S158-finance-reconciliation-v1"),
  projectId: id,
  pbc: sourceRef,
  ledger: sourceRef,
}).strict();

const sources = z.object({ projectId: id, pbc: boundRef, ledger: boundRef }).strict();
export const FinanceLedgerInput = z.object({
  profile: z.literal("finance-ledger"),
  scope: z.literal("pbc-ledger-reconciliation"),
  currency,
  period: window,
  sources,
  pbc: FinanceLedgerSourceFile.shape.rows,
  ledger: FinanceLedgerSourceFile.shape.rows,
}).strict();

const reason = z.enum(["missing-pbc", "missing-ledger", "amount-mismatch", "missing-amount", "duplicate-key"]);
export const FinanceLedgerOutput = FinanceLedgerInput.omit({ pbc: true, ledger: true }).extend({
  status: z.literal("pending-review"),
  gate: z.literal("block"),
  uncoveredRuleFamilies: z.tuple([
    z.literal("double-entry"),
    z.literal("account-mapping"),
    z.literal("closed-period-integrity"),
    z.literal("exchange-rate"),
  ]),
  reconciliationStatus: z.enum(["pass", "fail", "unverifiable"]),
  snapshots: z.object({ pbc: z.number().int().positive(), ledger: z.number().int().positive() }).strict(),
  counts: z.array(z.object({ reason, count: z.number().int().nonnegative() }).strict()).length(5),
  samples: z.array(z.object({
    key,
    reason,
    pbcMinorUnits: money.nullable(),
    ledgerMinorUnits: money.nullable(),
  }).strict()).max(50),
  bridge: z.object({
    pbcTotal: total,
    pbcOnly: total,
    ledgerOnly: total,
    pairedDifference: total,
    bridgedLedger: total,
    ledgerTotal: total,
  }).strict().nullable(),
});
