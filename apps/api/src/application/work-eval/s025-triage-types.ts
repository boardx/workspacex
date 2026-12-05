export type Jurisdiction = "CN" | "US";
export type Strength = "high" | "med" | "low";
export type Priority = "P0" | "P1" | "P2";
export type Tier = "A" | "B" | "C" | "deprioritize" | "unscorable" | "fit-only" | "absent";
export type Identity = "verified" | "plausible" | "weak" | "suspect";
export type Field = string | number | null;
export type Lead = { leadRef: string; source: string; channel?: string; fields: Record<string, Field>; message?: string; ownerId?: string };
export type Tiering = { sourceAccountRef?: string; tier: Exclude<Tier, "absent">; ownerId?: string;
  accountMatch: "unique" | "ambiguous" | "none"; hardDqIds: string[] };
export type Submission = { ipHash?: string; deviceHash?: string; submittedAt: string };
export type Rule = { id: string; field: string; op: "eq" | "in" | "matches" | "lt" | "gt"; value: string | string[] | number };
export type Config = {
  framework?: "bant" | "meddicc-lite" | "custom"; customDimensions?: string[];
  hardDqRules?: Rule[]; softDqRules?: Rule[]; freeEmailDomains?: string[]; sourceWeights?: Record<string, Strength>;
  priorityMatrix?: { base?: Partial<Record<Tier, Record<Strength, Priority>>>;
    weak?: Partial<Record<Jurisdiction, "cap-P1" | "down-one" | "none">> };
  priorityQuota?: { p0MaxShare?: number }; slaHours?: Partial<Record<Priority, number>>;
  routingRules?: { id: string; when: Record<string, Field | string[]>; routeTo: string }[];
};
export type Scope = { kind: "self" | "team-queue" | "lead-refs"; queueId?: string; leadRefs?: string[] };
export type TriageInput = {
  mode: "single" | "backlog" | "workflow-gate"; asOf: string; jurisdiction: Jurisdiction | "mixed";
  callerClaims: { actingUserId: string; scope: Scope }; leads?: Lead[]; triageConfig?: Config;
  accountTiering?: { resultRef: string; byLead: Record<string, Tiering> }; customerIntelRefs?: Record<string, string>;
  submissionMeta?: Record<string, Submission>;
};
export type Calendar = { id: string; timezone: string; holidays?: string[]; workOverrides?: string[] };
export type TriageFixture = {
  actorId: string; teamQueues?: string[];
  crm?: { state: "ok" | "denied" | "unavailable"; leads: (Lead & { queueId?: string })[];
    facts?: Record<string, { knownContact?: boolean; ownerId?: string; engagement?: Strength }> };
  tiering?: Record<string, Record<string, { domain?: string; matchedOn?: "domain" | "uscc" }>>;
  intel?: Record<string, { leadRef: string; signals: { at: string; id: string }[] }>;
  calendars?: Partial<Record<Jurisdiction, Calendar>>;
};

export type IntentRow = {
  signal: "sourceQuality" | "messageSpecificity" | "priorEngagement" | "timingTrigger";
  state: "value" | "blank" | "not-queried";
  observed: string | null;
  strength: Strength | "none";
  evidenceRefs: string[];
};
export type Qualification = { dimension: string; status: "confirmed" | "indicated" | "unknown" | "contradicted"; evidenceRefs: string[] };
export type Routing = { kind: "self" | "route-to" | "coordinate-with-owner" | "unassigned" | "dq-queue";
  target?: string; ruleId?: string; existingOwnerId?: string };
