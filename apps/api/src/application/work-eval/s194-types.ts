export type Priority = "P1" | "P2" | "P3" | "P4";
export type Ticket = {
  ticketId: string; queueId: string; priority: Priority; openedAt: string; firstHumanResponseAt?: string; firstResponseAt?: string;
  closedAt?: string; reopenedAt?: string[]; status: string; statusHistory: { status: string; at: string }[];
  category?: string; accountTier?: string; csat?: { score: number; at: string }; csatInvitedAt?: string;
};
export type Input = {
  mode: "weekly-review" | "backlog-health" | "sla-audit"; period: { start: string; end: string };
  scope: { queueIds?: string[]; teamIds?: string[]; selfOnly?: boolean }; tickets: Ticket[];
  slaPolicyRef?: string; metricDefinitionsRef?: string; staffing?: { week: string; fte: number; queueId: string }[];
  incidentRefs?: string[]; historyWeeks?: number; ageBuckets?: number[]; minN?: number;
  timeZone: string; workCalendarRef?: string; userRequest?: string;
};
export type OpsArtifact =
  | { kind: "ops-scope"; actor: string; managedQueues: string[]; selfQueues?: string[]; teams: Record<string, string[]> }
  | { kind: "ops-export"; actor: string; queueIds: string[]; selfOnly: boolean; ticketDigest: string; historyFrom: string; reportedThrough: string }
  | { kind: "ops-definitions"; version: string; response: "first-human-reply" | "first-any-reply";
      resolutionExcludesStatuses: string[]; reopenWindowDays: number; ageBuckets: number[]; longTailMinutes: number;
      minN: number; csatMin: number; invitesOnClose: boolean; categoryLabels: Record<string, string>; kbThreshold: number; catalogRef?: string }
  | { kind: "ops-sla"; version: string; timeZone: string; hours: { start: string; end: string }; workWeek: number[];
      pauseStatuses: string[]; tiers: Record<string, Partial<Record<Priority, number>>> }
  | { kind: "ops-calendar"; timeZone: string; startDate: string; endDate: string;
      holidayWeeks: string[]; nonWorkingDates: string[]; makeUpDates: string[] }
  | { kind: "ops-catalog"; queueIds: string[]; kbCategories: string[]; macroCategories: string[] }
  | { kind: "ops-staffing"; queueId: string; week: string; fte: number }
  | { kind: "ops-incident"; queueIds: string[]; week: string };
export type Interval = { start: number; end: number };
export type TimedTicket = { ticket: Ticket; opened: number; closed?: number; closingEvents: number[]; reopens: number[]; response?: number;
  owner: "waitingOnUs" | "waitingOnCustomer" | "waitingOnThirdParty"; slaPauses: Interval[]; resolutionPauses: Interval[]; openAtEnd: boolean };
