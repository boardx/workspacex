import { z } from "zod";

const text = z.string().min(1).max(400).regex(/\S/u);
const actor = z.object({ role: text, situation: text }).strict();
const alternative = z.object({ text, discriminatingQuestion: text }).strict();
const signals = z.array(z.enum(["less-rework", "fewer-status-requests", "fewer-missed-handoffs", "shorter-wait"])).min(1).max(3);

export const ProblemFramingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  frameId: text,
  locale: z.enum(["en-US", "zh-CN"]),
  rawFeatureRequest: text,
  featureTerms: z.array(text).min(1).max(5),
  impliedProblems: z.array(text).min(1).max(3),
  actor,
  observedStruggles: z.array(text).min(1).max(5),
  inScope: z.array(text).min(1).max(5),
  outOfScope: z.array(z.object({ text, reason: text }).strict()).max(5),
  outcomeSignals: signals,
  falsifiers: z.array(text).max(5),
  alternativeFrames: z.array(alternative).max(5),
}).strict();

export const ProblemFramingCandidateOutput = z.object({
  frameId: text,
  version: z.literal(1),
  status: z.enum(["draft", "needs-choice", "too-broad", "solution-in-disguise"]),
  locale: z.enum(["en-US", "zh-CN"]),
  intake: z.object({ kind: z.literal("feature-request") }).strict(),
  strippedSolution: z.object({ original: text, impliedProblems: ProblemFramingCandidateInput.shape.impliedProblems }).strict(),
  actor,
  struggle: z.array(z.object({ text, grounding: z.object({ kind: z.literal("assumption") }).strict() }).strict()).min(1).max(5),
  costOfInaction: z.object({ user: z.literal("unknown"), business: z.literal("unknown"), trust: z.literal("unknown") }).strict(),
  inScope: ProblemFramingCandidateInput.shape.inScope,
  outOfScope: ProblemFramingCandidateInput.shape.outOfScope,
  outcomeSignals: z.array(text).min(1).max(3),
  falsifiers: ProblemFramingCandidateInput.shape.falsifiers,
  alternativeFrames: ProblemFramingCandidateInput.shape.alternativeFrames,
  statement: z.string().max(900),
  openQuestions: z.array(z.object({ text, suggestTo: z.enum(["S062", "S009"]) }).strict()).max(20),
  handoff: z.object({}).strict(),
}).strict();
