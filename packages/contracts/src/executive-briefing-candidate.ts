import { z } from "zod";

const ref = z.string().min(1).max(96);
const ceiling = z.enum(["state", "likely", "preliminary", "hypothesis-only", "omit"]);
const bodyUnit = z.enum(["cjk-chars", "words"]);

export const ExecutiveBriefingCandidateInput = z.object({
  mode: z.enum(["workflow-stage", "direct-chat"]),
  sourceReportRefs: z.array(z.object({ kind: z.literal("s171-report"), ref }).strict()).max(30),
  items: z.array(z.object({
    kind: z.literal("audited-claim"), claimId: ref, text: z.string().min(1).max(400),
    allowedAssertion: ceiling, independentSupportCount: z.number().int().min(0),
    supportClusterIds: z.array(ref).max(30), overclaimAllowed: ceiling.optional(),
    partialSupportedVersion: z.string().min(1).max(400).optional(),
    sensitivity: z.enum(["normal", "internal-only"]),
  }).strict()).min(1).max(120),
  requiredCaveats: z.array(z.string().min(1).max(400)).max(20),
  question: z.string().min(1).max(200),
  audience: z.object({ tier: z.enum(["self", "team"]), locale: z.enum(["zh-CN", "en-US"]) }).strict(),
  lengthBudget: z.object({
    bodyMax: z.number().int().positive(), bodyUnit, blufMaxChars: z.number().int().min(1).max(320),
  }).strict(),
  requireIndependentSupport: z.boolean(),
}).strict();

const assertion = z.literal("preliminary");
export const ExecutiveBriefingCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), draftKind: z.literal("preliminary-draft"), bluf: z.null(), readerQuestion: z.string().max(200),
    provisionalLead: z.object({ text: z.string().max(320), refId: ref, assertion }).strict(),
    draftNotice: z.string().min(1),
    keyPoints: z.array(z.object({
      text: z.string().max(240), refId: ref, refKind: z.literal("audited-claim"), assertion,
      comparisonShown: z.literal(false), usedPartialVersion: z.boolean(),
    }).strict()).min(1).max(5),
    caveats: z.array(z.string()), notDecided: z.string().min(1).max(200),
    conflicts: z.tuple([]), unknowns: z.tuple([]), risks: z.tuple([]),
    omittedForAudience: z.tuple([]), distributionFlags: z.tuple([]),
    sentenceMap: z.array(z.object({
      sentenceIndex: z.number().int().nonnegative(), section: z.enum(["provisionalLead", "keyPoints"]), refIds: z.array(ref).length(1),
    }).strict()),
    stats: z.object({
      bodyLength: z.number().int().nonnegative(), bodyUnit, blufChars: z.number().int().nonnegative(),
      itemsIn: z.number().int().positive(), itemsUsed: z.number().int().positive(),
    }).strict(),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.object({
    code: z.enum(["S020_INPUT_INVALID", "S020_BLUF_UNSUPPORTED", "S020_INSUFFICIENT_POINTS", "S020_BUDGET_UNSATISFIABLE", "S020_DEPENDENCY_UNAVAILABLE"]),
    retryable: z.boolean(), detail: z.string(),
  }).strict() }).strict(),
]);

// Draft-07 represents an always-empty array with maxItems, not an empty tuple.
export const ExecutiveBriefingMachineCandidateOutput = z.discriminatedUnion("ok", [
  ExecutiveBriefingCandidateOutput.options[0].extend({
    conflicts: z.array(z.never()).max(0),
    unknowns: z.array(z.never()).max(0),
    risks: z.array(z.never()).max(0),
    omittedForAudience: z.array(z.never()).max(0),
    distributionFlags: z.array(z.never()).max(0),
  }),
  ExecutiveBriefingCandidateOutput.options[1],
]);
