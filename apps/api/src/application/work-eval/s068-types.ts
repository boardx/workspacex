import type { Ceiling } from "./s064-types";

export const factorKeys = ["reach", "impact", "confidence", "effort", "ease"] as const;
export type FactorKey = typeof factorKeys[number];
export type Source = { kind: "metric-query"; queryRef: string } | { kind: "contract"; ref: string }
  | { kind: "estimate-by"; principalId: string } | { kind: "synthesis-finding"; synthesisId: string; findingId: string }
  | { kind: "appetite" | "assumed" };
export type Factor = { value: number; unit?: string; source: Source; cappedBy?: string };
export type Factors = Partial<Record<FactorKey, Factor>>;
export const buckets = ["incremental", "big-bet", "table-stakes", "unclassified"] as const;
export type Bucket = typeof buckets[number];
export type Deadline = { date: string; kind: "regulatory" | "contract" | "certificate" | "signed-commitment"; evidenceRef: string };
export type S068Candidate = {
  candidateId: string; kind: "solution" | "requirement" | "roadmap-item"; title: string;
  sourceRef?: { skill: string; artifactId: string; itemId: string };
  factors?: Factors; deadline?: Deadline; dependsOn?: string[]; bucket?: Bucket;
};
export type Unit = "person-day" | "person-week" | "calendar-week";
export type Appetite = { amount: number; unit: Unit };
export type Input = {
  mode: "direct" | "solution-select" | "scope-cut" | "rerank";
  locale: "zh-CN" | "en-US"; candidates: S068Candidate[]; framework?: "ICE" | "RICE" | "MoSCoW"; appetite?: Appetite;
  topK?: number; allowGapFill?: boolean; previousProposalRef?: { proposalId: string; version: number };
  newInformation?: { ref: string; summary: string }[];
};
export type BandHistory = Record<string, number>;
export type PriorityArtifact =
  | { kind: "metric"; value: number; scope?: { candidateId: string; factor: FactorKey } }
  | { kind: "contract"; value?: number; candidateId: string; factor?: FactorKey }
  | { kind: "deadline"; candidateId: string; deadlineKind: Deadline["kind"]; date: string }
  | { kind: "estimator"; active: boolean }
  | { kind: "finding"; findingId: string; assertionCeiling: Ceiling }
  | { kind: "anchor"; skill: string; itemIds: string[] }
  | { kind: "prior"; version: number; bands: BandHistory }
  | { kind: "change"; candidates: string[]; cause: "new-evidence" | "estimate-revised" | "deadline-changed" | "dependency-changed" | "strategy-shift"; principalId?: string };
export type Ranked = { candidate: S068Candidate; factors: Factors; effort: number; score: number };
export type Pin = { candidateId: string; deadline: string; pinReason: Deadline["kind"]; effortReserved: number | null; evidenceRef: string };
