import { z } from "zod";

const id = z.string().min(1).max(100);
const profileId = z.string().regex(/^fixture-profile-[1-9]\d{0,7}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.object({ sourceId: id, versionId: id, sha256: digest, anchor: id }).strict();
const scope = z.object({
  projectId: id, profileId, intent: z.literal("review-synthetic-presentation-preferences"),
}).strict();
const baselineRef = z.object({ profileId, versionId: id, sha256: digest }).strict();
const fieldValues = {
  "response-language": z.enum(["en-US", "zh-CN"]),
  "response-detail": z.enum(["concise", "standard", "detailed"]),
  "date-display": z.enum(["iso", "month-first", "day-first"]),
} as const;
const baseline = z.discriminatedUnion("field", [
  z.object({ field: z.literal("response-language"), current: fieldValues["response-language"].nullable() }).strict(),
  z.object({ field: z.literal("response-detail"), current: fieldValues["response-detail"].nullable() }).strict(),
  z.object({ field: z.literal("date-display"), current: fieldValues["date-display"].nullable() }).strict(),
]);
const request = z.discriminatedUnion("field", [
  z.object({ field: z.literal("response-language"), proposed: fieldValues["response-language"], source }).strict(),
  z.object({ field: z.literal("response-detail"), proposed: fieldValues["response-detail"], source }).strict(),
  z.object({ field: z.literal("date-display"), proposed: fieldValues["date-display"], source }).strict(),
]);

export const ProfileCustomizationCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  baseline: z.object({ ref: baselineRef, preferences: z.array(baseline).max(3) }).strict(),
  request: z.object({ against: baselineRef, preferences: z.array(request).min(1).max(3) }).strict(),
}).strict();

const status = z.enum(["change-proposed", "unchanged", "prior-value-unknown", "field-not-in-snapshot"]);
const preferenceDiff = z.discriminatedUnion("field", [
  request.options[0].extend({ current: fieldValues["response-language"].nullable(), status }),
  request.options[1].extend({ current: fieldValues["response-detail"].nullable(), status }),
  request.options[2].extend({ current: fieldValues["date-display"].nullable(), status }),
]);
export const ProfileCustomizationCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope, baselineRef,
  state: z.enum(["draft-for-review", "prior-values-needed", "no-change"]),
  preferences: z.array(preferenceDiff).min(1).max(3),
  validation: z.literal("checked-exact-baseline-and-presentation-fields"),
  assumptions: z.tuple([z.literal("synthetic-presentation-preferences-only")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("not-a-profile-update")]),
  recommendation: z.literal("review-exact-preference-diff"),
  humanReviewRequired: z.literal(true),
}).strict();
