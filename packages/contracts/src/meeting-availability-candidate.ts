import { z } from "zod";

const id = z.string().min(1).max(120);
const instant = z.string().datetime({ offset: true });
const interval = z.object({ start: instant, end: instant }).strict();
export const MeetingAvailabilityCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("propose"),
  availabilitySource: z.literal("stated"),
  computedAt: instant,
  organizerTimezone: z.string().min(1).max(80),
  window: interval,
  durationMinutes: z.number().int().min(15).max(180),
  attendees: z.array(z.object({
    key: id, side: z.enum(["us", "them"]), required: z.boolean(),
    workingFree: z.array(interval).max(70), busy: z.array(interval).max(70),
  }).strict()).min(2).max(12),
}).strict();

export const MeetingAvailabilityCandidateOutput = z.object({
  mode: z.literal("availability-only"),
  status: z.enum(["draft-only", "no-common-availability"]),
  availabilitySource: z.literal("stated"),
  slots: z.array(z.object({
    startUtc: instant, endUtc: instant,
    organizerLocalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  }).strict()).max(3),
  calendarVerified: z.literal(false),
  humanApprovalGranted: z.literal(false),
}).strict();
