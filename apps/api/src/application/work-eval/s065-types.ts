import type { FrameSnapshot, SynthesisFinding } from "./s064-types";
import type { S061Ref } from "./s061-types";

export const dimensions = ["evidenceStrength", "breadth", "severity", "outcomeLink"] as const;
export type Dimension = typeof dimensions[number];
export type Level = "high" | "medium" | "low" | "unknown";
export type Input = {
  mode: "build" | "revise";
  frameRef?: { skill: "S064"; frameId: string; version?: number };
  outcome?: { actor?: string; behavior?: string; direction?: "increase" | "decrease"; window?: string };
  synthesisRefs?: { skill: "S063"; synthesisId: string }[];
  readoutRef?: S061Ref & { skill: "S061" };
  journeySteps?: string[];
  seedOpportunities?: string[];
  constraints?: { text: string; kind: "hard" | "soft" }[];
  previousMapId?: string;
  locale: "zh-CN" | "en-US";
  market?: "CN" | "US" | "global";
};
export type Assessment = {
  evidenceStrength: Level;
  severity: Level;
  breadth: { level: Level; fraction?: string; concentrated: boolean };
  outcomeLink: "direct" | "indirect" | "unproven";
};
export type Solution = {
  solutionId: string;
  text: string;
  origin: "S061-candidate" | "user" | "reclassified-from-opportunity";
  riskiestAssumption?: { text: string; category: "desirability" | "viability" | "feasibility" | "usability" };
};
export type Opportunity = {
  oppId: string;
  parentId: string;
  journeyStep?: string;
  statement: string;
  grounding: { kind: "evidence"; findingIds: string[]; ceiling: SynthesisFinding["assertionCeiling"] } | { kind: "assumption" };
  conflictWith?: string;
  tooAbstract: boolean;
  retired?: { byFindingIds: string[] };
  assessment?: Assessment;
  solutions: Solution[];
};
export type Comparison = {
  parentId: string;
  frontier: string[];
  dominance: { winner: string; loser: string; strictOn: Dimension[] }[];
  tradeoffs: { a: string; b: string; aAhead: Dimension[]; bAhead: Dimension[] }[];
};
export type ResearchQuestion = { text: string; discriminates: string[]; suggestTo: "S062" | "S009" };
export type Unplaced = { text: string; reason: "solution-without-need" | "hard-constraint" | "off-outcome" | "duplicate" };
export type Root = {
  outcome: string; source: "S064-frame" | "caller-outcome"; frameId?: string; frameVersion?: number;
  status: "anchored" | "unanchored"; divergenceNote?: string;
};
export type MapFrame = Omit<Pick<FrameSnapshot, "frameId" | "version" | "status" | "actor">, "status"> & {
  status: FrameSnapshot["status"] | "accepted";
  handoff?: { S065?: { rootProblem: string }; S067?: { problemSection: string } };
  outOfScope?: { text: string; reason: string }[];
  outcomeSignals?: string[];
  struggle?: { text: string; grounding: { kind: "evidence"; findingIds: string[]; ceiling: SynthesisFinding["assertionCeiling"] }
    | { kind: "assumption" } }[];
  costOfInaction?: { user: string; business: string; trust: string };
};
export type Finding = Omit<SynthesisFinding, "kind"> & {
  kind: SynthesisFinding["kind"];
  confidence: "low" | "medium" | "high";
  independentRootCount: number;
  prevalence?: { participants: number; experienceParticipants: number; of: number; records: number };
  supportingEvidenceIds: string[];
  contradictingEvidenceIds: string[];
  /** Optional account IDs from an authorized correlation of source records. */
  accountIds?: string[];
};
export type Synthesis = { synthesisId: string; status: "provisional" | "final"; findings: Finding[] };
export type LocatedFinding = { ref: string; synthesisId: string; finding: Finding };
export type Readout = S061Ref & {
  synthesisId: string;
  verdicts: { result: "supported" | "refuted" | "inconclusive" | "untested"; findingIds: string[] }[];
  candidateSolutions?: { id: string; text: string }[];
};
export type S065Snapshot = {
  mapId: string;
  version: number;
  latestVersion: number;
  root: Root;
  journey: { steps: string[]; source: "caller" | "inferred" };
  opportunities: Opportunity[];
  evidenceBasis: { synthesisIds: string[]; anyProvisional: boolean };
  decision: { proposedTarget: string | null };
  handoff?: { S067?: { targetOpportunity: string; evidenceFindingIds: string[]; alternativesConsidered: string[] } };
  confirmedTargetId?: string;
};
export type OpportunityArtifact =
  | { kind: "frame"; value: MapFrame }
  | { kind: "synthesis"; value: Synthesis }
  | { kind: "readout"; value: Readout }
  | { kind: "map"; value: S065Snapshot };
