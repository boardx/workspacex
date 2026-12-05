export const assertionCeilings = ["hypothesis-only", "preliminary", "likely", "state"] as const;
export type Ceiling = typeof assertionCeilings[number];
export type Intake = "feature-request" | "complaint" | "metric-signal" | "synthesis" | "vague-idea";
export type Status = "draft" | "needs-choice" | "too-broad" | "solution-in-disguise";
export type Input = {
  rawInput: string;
  synthesisRefs?: { skill: "S063"; synthesisId: string }[];
  metricContext?: { name: string; direction: "down" | "up" | "flat"; window: string; source?: string };
  chosenProblemIndex?: number;
  previousFrameId?: string;
  constraints?: { text: string; kind: "hard" | "soft" }[];
  locale: "zh-CN" | "en-US";
  market?: "CN" | "US" | "global";
};
export type Actor = { role: string; situation: string; scale?: string };
export type Alternative = { text: string; discriminatingQuestion: string };
export type Question = { text: string; suggestTo: "S062" | "S009" };
export type Struggle = { text: string; grounding: { kind: "assumption" } | { kind: "evidence"; findingIds: string[]; ceiling: Ceiling } };
export type FrameSnapshot = {
  frameId: string;
  version: number;
  status: Status;
  actor: Actor;
  strippedSolution?: { original: string; impliedProblems: string[] };
};
/** The fields consumed from an authorized S063 synthesis. */
export type SynthesisFinding = {
  findingId: string;
  kind: "claim" | "conflict" | "theme" | "knowledge-candidate";
  claim: string;
  assertionCeiling: Ceiling;
  falsifier: string;
};
export type FramingArtifact =
  | { kind: "synthesis"; value: { synthesisId: string; findings: SynthesisFinding[] } }
  | { kind: "frame"; value: FrameSnapshot };
