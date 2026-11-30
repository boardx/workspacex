import { z } from "zod";

const identifier = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const field = z.object({
  name: identifier,
  kind: z.enum(["group-label", "numeric-measure", "timestamp-with-zone", "restricted"]),
}).strict();
const measure = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("count") }).strict(),
  z.object({ kind: z.literal("sum"), field: identifier }).strict(),
  z.object({ kind: z.literal("ratio"), numerator: identifier, denominator: identifier }).strict(),
]);
const utcTimestamp = z.string().datetime({ precision: 3 });

export const SqlQueryPlanCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  question: z.string().min(1).max(2000),
  fixtureView: z.object({
    name: identifier,
    snapshotSha256: digest,
    columns: z.array(field).min(1).max(50),
  }).strict(),
  spec: z.object({
    grain: z.array(identifier).min(1).max(3),
    measure,
    filters: z.array(z.object({ field: identifier, equals: z.string().min(1).max(120) }).strict()).max(4),
    timeWindow: z.object({
      field: identifier, from: utcTimestamp, to: utcTimestamp, timezone: z.literal("UTC"),
    }).strict(),
    expectedMaxRows: z.number().int().min(1).max(100_000),
  }).strict(),
}).strict();

const base = z.object({ sourceAuthorityVerified: z.literal(false), toolCalls: z.literal(0) });
export const SqlQueryPlanCandidateOutput = z.discriminatedUnion("status", [
  base.extend({
    status: z.literal("prepared-not-executed"),
    dialect: z.literal("postgresql"),
    sql: z.string().min(1).max(16_384),
    sqlSha256: digest,
    parameters: z.array(z.string().min(1).max(120)).min(2).max(6),
    schemaSnapshot: z.object({
      fixtureView: identifier, snapshotSha256: digest, usedColumns: z.array(identifier).min(1).max(12),
    }).strict(),
    resultRowCap: z.literal(100),
    overflowSentinel: z.literal(101),
    probeColumns: z.array(z.literal("zero_denominator")).max(1),
  }).strict(),
  base.extend({
    status: z.literal("needs-clarification"),
    code: z.literal("RESULT_ROW_BUDGET_EXCEEDED"),
    proposedAction: z.literal("choose-coarser-grain"),
  }).strict(),
]);
