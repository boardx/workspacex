import { z } from "zod";

const day = z.string().regex(/^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/);
const amount = z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/);
const aggregate = z.string().regex(/^(?:0|-?[1-9][0-9]{0,21})$/);
const id = z.string().min(1).max(100);
const movement = z.object({
  id,
  date: day,
  netMinorUnits: amount.nullable(),
  evidenceId: id,
}).strict();
const scenarios = z.object({
  base: z.array(movement).max(100),
  downside: z.array(movement).max(100),
}).strict();
export const CashFlowForecastInput = z.object({
  syntheticOnly: z.literal(true),
  currency: z.enum(["CNY", "USD"]),
  startDate: day,
  endDate: day,
  opening: z.object({ amountMinorUnits: amount.nullable(), evidenceId: id }).strict(),
  scenarios,
}).strict();

const scenario = z.object({
  dates: z.array(z.object({
    date: day,
    netMinorUnits: aggregate.nullable(),
    closingBalanceMinorUnits: aggregate.nullable(),
    movementEvidence: z.array(id),
    missingMovementIds: z.array(id),
  }).strict()).min(2).max(102),
  firstKnownNegativeDate: day.nullable(),
  complete: z.boolean(),
}).strict();
export const CashFlowForecastOutput = z.object({
  scope: z.literal("synthetic-dated-cash-flow"),
  currency: CashFlowForecastInput.shape.currency,
  startDate: day,
  endDate: day,
  opening: CashFlowForecastInput.shape.opening,
  scenarios: z.object({ base: scenario, downside: scenario }).strict(),
  requiresHumanDecision: z.literal(true),
}).strict();

const sourceRef = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const receiptRef = sourceRef.extend({ artifactId: id });
const context = CashFlowForecastInput.pick({ syntheticOnly: true, currency: true, startDate: true, endDate: true });
export const CashFlowOpeningSource = context.extend({
  kind: z.literal("opening"),
  opening: CashFlowForecastInput.shape.opening,
});
export const CashFlowScenarioSource = context.extend({
  kind: z.enum(["base", "downside"]),
  movements: scenarios.shape.base,
});
export const CashFlowForecastSourceRequest = z.object({
  compatibility: z.literal("S081-project-forecast-v1"),
  projectId: id,
  opening: sourceRef,
  base: sourceRef,
  downside: sourceRef,
}).strict();
const boundSources = z.object({
  projectId: id,
  opening: receiptRef,
  base: receiptRef,
  downside: receiptRef,
}).strict();
export const BoundCashFlowForecastInput = CashFlowForecastInput.extend({ sources: boundSources });
export const BoundCashFlowForecastOutput = CashFlowForecastOutput.extend({ sources: boundSources });
