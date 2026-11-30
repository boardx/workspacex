import { z } from "zod";

const sourceRef = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const currency = z.enum(["USD", "CNY"]);
const month = z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/);
const minorAmount = z.number().int().max(1_000_000_000_000);
const nonnegative = minorAmount.min(0);
const signed = minorAmount.min(-1_000_000_000_000);
const basis = z.object({ currency, month }).strict();
const cash = basis.extend({ amountMinor: signed, sourceRef });
const obligation = basis.extend({ amountMinor: nonnegative, sourceRef });
const field = z.enum(["cashAvailable", "principalDue", "interestDue"]);
const issue = z.object({
  field,
  reason: z.enum(["missing", "basis-mismatch"]),
}).strict();

export const CreditAnalysisCandidateInput = z.object({
  compatibility: z.literal("S093-synthetic-debt-coverage-v1"), syntheticOnly: z.literal(true),
  mode: z.literal("debt-service-coverage"),
  overlay: z.enum(["en-US", "zh-CN"]),
  basis,
  cashAvailable: cash.nullable(), principalDue: obligation.nullable(), interestDue: obligation.nullable(),
}).strict();

export const CreditAnalysisCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), status: z.literal("draft-review-required"), basis,
    inputs: z.object({ cashAvailable: cash.nullable(), principalDue: obligation.nullable(), interestDue: obligation.nullable() }).strict(),
    debtServiceMinor: z.number().int().min(0).max(2_000_000_000_000).nullable(),
    coverage: z.discriminatedUnion("state", [
      z.object({ state: z.literal("computed"), ratio: z.number().finite(), formula: z.literal("cash-available/debt-service") }).strict(),
      z.object({ state: z.literal("not-computable"), reason: z.enum(["evidence-incomplete", "zero-debt-service"]) }).strict(),
    ]),
    issues: z.array(issue).max(3),
    reviewFlag: z.enum(["negative-cash-available", "possible-cash-shortfall", "insufficient-evidence", "zero-debt-service", "none"]),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.literal("S093_INPUT_INVALID") }).strict(),
]);
