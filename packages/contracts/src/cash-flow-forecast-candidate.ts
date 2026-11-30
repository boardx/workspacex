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
