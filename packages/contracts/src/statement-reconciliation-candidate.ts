import { z } from "zod";

const cents = z.number().int().min(-100_000_000_000).max(100_000_000_000).nullable();

export const StatementReconciliationInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("historical-statement-reconciliation"),
  openingCash: cents,
  operatingCashFlow: cents,
  investingCashFlow: cents,
  financingCashFlow: cents,
  incomeStatementProfit: cents,
  equityStatementProfit: cents,
  closingCash: cents,
  totalAssets: cents,
  totalLiabilities: cents,
  totalEquity: cents,
}).strict();

export const StatementReconciliationOutput = z.object({
  scope: z.literal("statement-reconciliation-draft"),
  status: z.enum(["balanced", "needs-review", "incomplete"]),
  checks: z.array(z.object({
    id: z.enum(["cash-roll-forward", "profit-link", "balance-sheet"]),
    expected: z.number().int().nullable(),
    reported: cents,
    difference: z.number().int().nullable(),
    state: z.enum(["matches", "differs", "missing"]),
  }).strict()).length(3),
  humanReviewRequired: z.literal(true),
}).strict();
