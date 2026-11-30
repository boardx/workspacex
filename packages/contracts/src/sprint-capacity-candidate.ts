import { z } from "zod";

const id = z.string().min(1).max(120);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const nonnegative = z.number().min(0).max(10_000);
const deduction = z.object({
  principalId: id,
  workingDays: nonnegative,
  ptoDays: nonnegative,
  meetingDays: nonnegative,
  onCallDaysLost: nonnegative,
  allocation: z.number().gt(0).max(1),
  availablePersonDays: nonnegative,
  source: z.literal("declared-by-caller"),
}).strict();

export const SprintCapacityCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  market: z.enum(["US", "CN"]),
  startDate: date,
  endDate: date,
  hoursPerDay: z.number().min(4).max(10).optional(),
  ceremonyHours: nonnegative,
  onCallDrag: z.number().min(0).max(1).optional(),
  loadCeiling: z.number().min(0.6).max(0.85).optional(),
  members: z.array(z.object({
    principalId: id,
    allocation: z.number().gt(0).max(1),
    ptoDates: z.array(date).max(42),
    onCallDates: z.array(date).max(42),
    recurringMeetingHoursPerWeek: z.number().min(0).max(40),
  }).strict()).min(1).max(50),
  mustItems: z.array(z.object({
    candidateId: id,
    estimateSource: z.enum(["team", "skill-proposed", "missing"]),
  }).strict()).max(100),
}).strict();

export const SprintCapacityCandidateOutput = z.object({
  mode: z.literal("capacity-preflight"),
  capacity: z.object({
    basis: z.literal("cold-start"),
    unit: z.literal("person-days"),
    people: z.array(deduction).min(1).max(50),
    capacity: nonnegative,
    loadCeiling: z.literal(0.6),
    committedLoadLimit: nonnegative,
  }).strict(),
  assumptions: z.tuple([z.literal("undeclared-us-holidays-not-deducted"), z.literal("roster-declared-by-caller")]),
  risks: z.tuple([z.literal("no-velocity-baseline")]),
  needsEstimate: z.array(id).max(100),
}).strict();
