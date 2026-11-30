import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const field = z.enum(["language", "focus", "output-format"]);
const value = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/);
const preference = z.object({ field, value, source: z.enum(["self-declared", "template"]), ref: id }).strict();
export const ProfileReadinessInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-profile-onboarding"),
  preferences: z.array(preference).max(16),
}).strict();

export const ProfileReadinessOutput = z.object({
  preferences: z.array(z.object({
    field, state: z.enum(["confirmed-input", "suggestion-only", "conflicting", "missing"]),
    value: value.nullable(), refs: z.array(id).max(16),
  }).strict()).length(3),
  humanReviewRequired: z.literal(true),
}).strict();
