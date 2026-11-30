import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const currency = z.enum(["USD", "CNY"]);
const money = z.number().int().min(0).max(100_000_000);
const limit = z.number().int().min(0).max(10_000);
const tier = z.enum(["none", "manager", "deal-desk", "finance-exec", "out-of-policy"]);
const requestLine = z.object({ sku: id, quantity: z.number().int().min(1).max(10_000), requestedNetUnitMinor: money.optional() }).strict();
const catalogLine = z.object({ sku: id, currency, taxBasis: z.enum(["exclusive", "inclusive"]), listUnitMinor: money.min(1) }).strict();

export const ProposalQuoteCandidateInput = z.object({
  compatibility: z.literal("S036-synthetic-quote-v1"), syntheticOnly: z.literal(true), mode: z.literal("new-deal"),
  currency, catalog: z.object({ sourceRef: id, lines: z.array(catalogLine).min(1).max(100) }).strict(),
  discountPolicy: z.object({ sourceRef: id, managerMaxBps: limit, dealDeskMaxBps: limit, financeExecMaxBps: limit }).strict().nullable(),
  requestedLines: z.array(requestLine).min(1).max(50),
}).strict();

export const ProposalQuoteCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), status: z.literal("internal-draft"), currency, catalogRef: id, policyRef: id,
    lines: z.array(z.object({
      sku: id, quantity: requestLine.shape.quantity, listUnitMinor: catalogLine.shape.listUnitMinor,
      netUnitMinor: money, lineSubtotalExTaxMinor: z.number().int().nonnegative().max(1_000_000_000_000),
      requiredApproval: tier,
    }).strict()).min(1).max(50),
    subtotalExTaxMinor: z.number().int().nonnegative().max(50_000_000_000_000),
    taxAmount: z.literal("not-computed"), readiness: z.enum(["human-review-required", "blocked-by-policy"]),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.enum(["QUOTE_INPUT_INVALID", "QUOTE_POLICY_REQUIRED", "QUOTE_UNKNOWN_SKU", "QUOTE_INCOMPATIBLE_BASIS"]) }).strict(),
]);
