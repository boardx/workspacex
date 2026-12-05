export type ItemType = "approval" | "discussion" | "information" | "closed-session";
export type MeetingKind = "regular" | "special" | "committee" | "annual-shareholder-related";
export type MaterialStatus = "not-started" | "draft" | "in-review" | "final";
export type Input = {
  mode: "prepare" | "readiness-check"; meeting: { meetingId: string; kind: MeetingKind; date: string; timeZone: string; durationMinutes: number };
  governanceProfileRef?: string; directors: { directorRef: string; committees?: string[]; conflictRegisterRef?: string }[];
  candidateItems: { itemId: string; title: string; type: ItemType; ownerRole: string; materialRefs?: string[] }[];
  materials?: { materialId: string; docRef?: string; title: string; ownerRole: string; status: MaterialStatus }[];
  priorMinutesRefs?: string[]; relatedOutputs?: { kind: string; ref: string }[]; userRequest?: string; asOf: string;
  locale: "zh-CN" | "en-US"; jurisdiction?: "CN" | "US" | "other";
};
type Slot = "subject" | "amount" | "term" | "conditions";
type Item = { id: string; title: string; type: ItemType; ownerRole: string; minutes?: number; entities?: string[];
  slotValues?: Partial<Record<Slot, string>>; evidenceRefs?: string[] };
type Director = { ref: string; voting: boolean; conflictRef?: string; conflictChecked?: boolean; committees: string[] };
type Timing = { noticeDays?: number; predeliverDays?: number; freezeBeforeDays?: number; rehearsalBeforeDays?: number; legalBeforeDays?: number;
  workingDates?: string[] };
type BoardScoped = { boardId: string };
export type BoardArtifact =
  | (BoardScoped & { kind: "board-meeting"; meetingId: string; meeting: Input["meeting"]; agenda: Item[]; noticeSentOn?: string;
      votingMethod?: "in-person" | "electronic"; decisionLanguage?: string; confirmedPresent?: string[];
      completedTasks?: string[]; materialIndex?: string[] })
  | (BoardScoped & { kind: "board-profile"; timing: Timing; quorum?: number; eVotingAllowed?: boolean; minutesLanguage?: string;
      directors: Director[]; observers: { ref: string; meetingKinds: MeetingKind[] }[];
      disclosureNotes: string[]; approvalRatio?: number })
  | (BoardScoped & { kind: "board-material"; meetingId: string; materialId: string; ownerRole: string; status: MaterialStatus;
      sensitivity: string; predeliveredOn?: string; embeddedText?: string[];
      metrics?: { id: string; label: string; period: string; definition: string; unit: string; amount: number; anchor: string }[];
      answers?: { topic: string; answer: string; anchor: string }[] })
  | (BoardScoped & { kind: "board-minutes"; date: string; questions: { directorRef: string; topic: string; question: string; anchor: string }[] })
  | (BoardScoped & { kind: "board-conflicts"; directorRef: string; entries: { entityRef: string; anchor: string; active: boolean }[] })
  | (BoardScoped & { kind: "board-related"; sourceKind: string; meetingId: string; answer?: { topic: string; answer: string; anchor: string } });
