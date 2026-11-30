import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const day = z.number().int().min(0).max(3650);
export const CrmRecordReviewInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-crm-record-review"), asOfDay: day,
  rows: z.array(z.object({
    id, organizationKey: id, opportunityKey: id, stage: z.enum(["open", "won", "lost"]),
    amountMinor: z.number().int().min(0).max(1_000_000_000).nullable(), expectedCloseDay: day.nullable(),
  }).strict()).min(1).max(40),
}).strict();
export const CrmRecordReviewOutput = z.object({
  rows: z.array(z.object({
    id, issues: z.array(z.enum(["duplicate-key", "missing-open-amount", "missing-close-day", "past-due"])).max(4),
    state: z.enum(["usable", "usable-with-caveats", "quarantine"]),
  }).strict()).min(1).max(40),
  duplicateGroups: z.array(z.array(id).min(2).max(40)).max(20),
  humanReviewRequired: z.literal(true),
}).strict();
