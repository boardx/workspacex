import type { SynthesisFinding } from "./s064-types";

export type Input = {
  problemStatement: string;
  problemFramingRef?: { skill: "S064"; artifactId: string };
  groundingRefs?: { skill: "S063"; synthesisId: string }[];
  constraints?: { text: string; kind: "hard" | "soft"; source?: string }[];
  seedIdeas?: string[];
  mode?: "full" | "diverge-only" | "stress-test";
  minIdeas?: number;
  locale: "zh-CN" | "en-US";
  market?: "CN" | "US" | "global";
};
export type Technique = "hmw" | "analogy" | "inversion" | "decomposition" | "hat-switch"
  | `scamper:${"S" | "C" | "A" | "M" | "P" | "E" | "R"}` | "reverse-brainstorm" | "user-supplied";
export type Axes = { scope: "tweak" | "bet"; approach: "product" | "process" | "policy"; timing: "quick" | "long"; valence: "add" | "subtract" | "invert" };
export type Focus = { actor: string; objective: string; task: string; context: string };
export type Grounding = { kind: "evidence"; findingIds: string[]; ceiling: SynthesisFinding["assertionCeiling"] } | { kind: "speculative" };
export type S066Subject = { id: string; finding: SynthesisFinding & { confidence: "low" | "medium" | "high" }; topic: string };
export type Idea = {
  ideaId: string;
  title: string;
  mechanism: string;
  technique: Technique;
  fromHmwId?: string;
  axes: Axes;
  grounding: Grounding;
  hardConstraintConflict?: string;
  mergedFrom?: string[];
  author: { kind: "agent" } | { kind: "user"; userId: string };
};
export type Theme = "readiness" | "execution" | "recovery" | "risk" | "learning";
export type ProvocationKind = "who-hates-it" | "opposite-true" | "10x" | "what-we-miss";
export type Parked = { ideaId: string; reason: "soft-constraint" | "duplicate-theme" | "hard-constraint" | "user-deferred" };
export type ResearchQuestion = { text: string; suggestTo: "S062" | "S009" };
export type Test = {
  form: "fake-door" | "concierge" | "wizard-of-oz" | "paper-prototype" | "data-pull" | "5-interviews" | "desk-research";
  signal: "commitment" | "stated-interest";
  weakSignal: boolean;
};
export type Draft = { idea: Idea; theme: Theme; key: string };
