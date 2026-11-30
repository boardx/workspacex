import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const ReferralLedgerInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-referral-ledger"),
  events: z.array(z.object({
    id, referralCode: id.nullable(), conversion: z.boolean(), evidenceRef: id.nullable(),
  }).strict()).min(1).max(48),
}).strict();
export const ReferralLedgerOutput = z.object({
  events: z.array(z.object({
    id, status: z.enum(["attributed", "not-converted", "missing-evidence", "conflicting-record"]),
    referralCode: id.nullable(),
  }).strict()).min(1).max(48),
  repeatedEventIds: z.array(id).max(48),
  humanReviewRequired: z.literal(true),
}).strict();
