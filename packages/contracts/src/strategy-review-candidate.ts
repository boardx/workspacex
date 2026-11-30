import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const date = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/);
const anchor = z.string().regex(/^section:[A-Za-z0-9_-]{1,80}$/);
const source = z.object({
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const row = z.object({ priorityId: id, quantity: z.number().int().min(0).max(1_000_000_000) }).strict();
const rows = z.array(row).min(1).max(100);
const betFields = z.enum(["leadingIndicator", "killCriterion", "reviewDate", "owner"]);

export const StrategyReviewFixture = z.object({
  compatibility: z.literal("S195-synthetic-strategy-v1"),
  horizon: z.object({ start: date, end: date }).strict(),
  kernel: z.object({
    diagnosis: anchor.nullable(), guidingPolicy: anchor.nullable(),
    explicitTradeoffs: z.array(anchor).max(20), coherentActions: anchor.nullable(),
  }).strict(),
  priorities: z.array(z.object({
    priorityId: id, anchor, minimumShareBps: z.number().int().min(0).max(10_000).nullable(),
  }).strict()).min(1).max(10),
  bets: z.array(z.object({
    betId: id, leadingIndicator: anchor.nullable(), killCriterion: anchor.nullable(),
    reviewDate: date.nullable(), owner: anchor.nullable(),
  }).strict()).max(20),
}).strict();

export const StrategyBudgetFixture = z.object({
  compatibility: z.literal("S195-synthetic-budget-v1"), currency: z.enum(["CNY", "USD"]), rows,
}).strict();
export const StrategyHeadcountFixture = z.object({
  compatibility: z.literal("S195-synthetic-headcount-v1"), unit: z.literal("fte-hundredths"), rows,
}).strict();

export const StrategyReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  strategy: StrategyReviewFixture,
  budget: StrategyBudgetFixture.extend({ source }).optional(),
  headcount: StrategyHeadcountFixture.extend({ source }).optional(),
  source,
}).strict();

const kernelPart = z.object({ state: z.enum(["present", "weak", "missing"]), anchor: anchor.nullable() }).strict();
const share = z.union([z.number().min(0).max(1), z.literal("not-visible")]);
export const StrategyReviewCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), status: z.literal("draft"), sensitivity: z.literal("exec-confidential"),
    source, allocations: z.object({ budget: source.optional(), headcount: source.optional() }).strict(),
    horizon: StrategyReviewFixture.shape.horizon,
    kernel: z.object({
      diagnosis: kernelPart, guidingPolicy: kernelPart.extend({ explicitTradeoffs: z.array(anchor).max(20) }),
      coherentActions: kernelPart,
    }).strict(),
    statedVsRevealed: z.array(z.object({
      priorityId: id, anchor, minimumShareBps: z.number().int().min(0).max(10_000).nullable(),
      budgetShare: share, headcountShare: share, gap: z.enum(["aligned", "under-resourced", "cannot-assess"]),
    }).strict()).min(1).max(10),
    undeclaredAllocation: z.array(z.object({ priorityId: id, budgetShare: share, headcountShare: share }).strict()).max(200),
    betHygiene: z.array(z.object({ betId: id, missing: z.array(betFields).max(4) }).strict()).max(20),
    limitations: z.tuple([z.literal("synthetic-input-only"), z.literal("allocation-comparison-requires-two-visible-dimensions")]),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.literal("STRATEGY_INPUT_INVALID") }).strict(),
]);
