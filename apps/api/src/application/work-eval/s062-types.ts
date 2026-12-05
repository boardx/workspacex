import type { interview } from "@repo/contracts";
import type { z } from "zod";

export type S062Locale = "zh-CN" | "en-US";
export type Mode = "discovery" | "evaluative" | "learning-needs";
export type Profile = "product" | "learning";
export type Input = {
  mode: Mode;
  decision?: string;
  context: { who: string; situation: string };
  hypotheses?: { hypothesisId: string; text: string }[];
  priorEvidence?: { evidenceRef: string; summary: string }[];
  concept?: { conceptRef: string; description: string };
  targetPopulation: string;
  constraints: {
    plannedMinutes: number;
    maxSessions: number;
    channels: string[];
    modality: string[];
    incentive?: { kind: string; note?: string };
    languages: S062Locale[];
    jurisdiction: "CN" | "US" | "CN+US";
  };
  domainProfile?: Profile;
  existingInterviewId?: string;
  locale: S062Locale;
};
export type ResearchQuestion = {
  questionId: string;
  text: string;
  priorEvidence: string[] | "none";
  gap: string;
  falsifiableBy: string;
};
export type Section = z.infer<typeof interview.DigitalInterviewQuestionSection>;
export type QuestionCode = Exclude<z.infer<typeof interview.DigitalInterviewQuestionQualityCode>, "EXPERT_MISMATCH">;
export type Finding = {
  code: QuestionCode | "HYPOTHETICAL_PURCHASE" | "SOLUTION_PITCH" | "HYPOTHESIS_LEAK"
    | "SURVIVOR_ONLY_SAMPLE" | "SENSITIVE_WITHOUT_NECESSITY" | "CONSENT_AS_EXCLUSION" | "UNMAPPED_ITEM" | "OVER_TIME";
  severity: "warning" | "blocking";
  itemId: string | null;
  rqIds: string[];
  message: string;
};
export type GuideItem = { itemId: string; kind: "question" | "probe" | "script"; text: string; rqIds: string[]; parentItemId?: string };
export type GuideSection = { sectionId: string; section: Section; objective: string; minutes: number; order: number; items: GuideItem[] };
export type Stratum = { stratumId: string; label: string; criterion: string; rqIds: string[]; isNonCompleterStratum: boolean;
  plannedPerStratum: number; generalizationEligible: boolean };
export type Screener = { screenerId: string; text: string; qualifyIf: string; disqualifyIf: string | null; rqIds: string[] };
export type SuggestedMethod = "survey" | "usage-analytics" | "a-b-test" | "usability-test";
