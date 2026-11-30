import { z } from "zod";

const id = z.string().min(1).max(100);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const amount = z.string().regex(/^(?:0|-?[1-9][0-9]{0,27})$/);
const currency = z.enum(["CNY", "USD"]);
const context = z.object({ month, currency }).strict();
const receipt = context.extend({
  trialRunId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const BoardFinanceReceiptRefs = z.object({
  operating: receipt.extend({ stableId: z.literal("S079") }).nullable(),
  variance: receipt.extend({ stableId: z.literal("S085") }).nullable(),
  liquidity: receipt.extend({ stableId: z.literal("S081") }).nullable(),
}).strict();

const section = {
  operating: z.object({ receipt: BoardFinanceReceiptRefs.shape.operating.unwrap(), resultMinorUnits: amount.nullable() }).strict(),
  variance: z.object({ receipt: BoardFinanceReceiptRefs.shape.variance.unwrap(), deltaMinorUnits: amount.nullable() }).strict(),
  liquidity: z.object({ receipt: BoardFinanceReceiptRefs.shape.liquidity.unwrap(), minimumBalanceMinorUnits: amount.nullable() }).strict(),
};
export const BoardFinanceReadinessInput = context.extend({
  syntheticOnly: z.literal(true),
  sections: z.object({
    operating: section.operating.nullable(),
    variance: section.variance.nullable(),
    liquidity: section.liquidity.nullable(),
  }).strict(),
});

const status = z.enum(["missing-source", "unknown-result", "needs-follow-up", "available-for-review"]);
const outcome = z.object({ status, observedMinorUnits: amount.nullable() }).strict();
export const BoardFinanceReadinessOutput = context.extend({
  scope: z.literal("synthetic-board-finance-readiness"),
  sections: z.object({
    operating: outcome.extend({ receipt: BoardFinanceReceiptRefs.shape.operating }),
    variance: outcome.extend({ receipt: BoardFinanceReceiptRefs.shape.variance }),
    liquidity: outcome.extend({ receipt: BoardFinanceReceiptRefs.shape.liquidity }),
  }).strict(),
  requiresHumanReview: z.literal(true),
  validation: z.enum(["available-for-review", "needs-follow-up"]),
});

const trialRef = receipt.pick({ trialRunId: true, versionId: true, sha256: true });
export const BoardFinanceReadinessRequest = context.extend({
  compatibility: z.literal("S091-current-finance-trials-v1"),
  projectId: id,
  operating: trialRef.nullable(),
  variance: trialRef.nullable(),
  liquidity: trialRef.nullable(),
});
export const BoundBoardFinanceReadinessInput = BoardFinanceReadinessInput.extend({ projectId: id });
export const BoundBoardFinanceReadinessOutput = BoardFinanceReadinessOutput.extend({ projectId: id });
