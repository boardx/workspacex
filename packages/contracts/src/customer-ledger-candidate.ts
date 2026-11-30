import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const CustomerLedgerInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-customer-evidence-ledger"),
  observations: z.array(z.object({
    id, account: id, evidenceRef: id.nullable(),
    origin: z.enum(["direct", "relayed", "simulated"]),
    consent: z.enum(["approved-fixture", "withheld", "unknown"]),
  }).strict()).max(32),
}).strict();

export const CustomerLedgerOutput = z.object({
  customers: z.array(z.object({ account: id, directRefs: z.array(id).min(1).max(32) }).strict()).max(32),
  exclusions: z.object({
    consentUnavailable: z.number().int().min(0).max(32),
    nonDirect: z.number().int().min(0).max(32),
    missingEvidence: z.number().int().min(0).max(32),
  }).strict(),
  humanReviewRequired: z.literal(true),
}).strict();
