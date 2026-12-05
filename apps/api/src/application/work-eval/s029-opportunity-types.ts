export type Value = string | number | null;
export type Origin = "user-instruction" | "skill-proposal" | "call-summary" | "content-derived";
export type Evidence = { ref: string; excerpt: string };
export type Source = { kind: Origin; skillId?: string; proposalRef?: string; proposedFrom?: Value; evidence?: Evidence[] };
export type Proposal = { field: string; to: Value; currency?: string; contactRef?: string; source: Source };
export type Target = { opportunityRef?: string; accountName?: string; opportunityName?: string };
export type Entity = { sourceRecordRef: string; displayName: string; ownerId: string };
export type FieldSchema = { apiName: string; label: string; semantic?: string; type: string; picklist?: string[]; writable?: boolean; nullable?: boolean };
export type Schema = { fields: FieldSchema[]; stageOrder?: string[]; stageExitCriteria?: Record<string, string[]>; closedStages?: string[] };
export type History = { field: string; changedAt: string; from: unknown; to: unknown };
export type S029Snapshot = { sourceRecordRef: string; fields: Record<string, Value>; fieldHistory?: History[] };
export type Opportunity = S029Snapshot & {
  accountName: string; displayName: string; ownerId: string; teamId?: string; closed?: boolean; currency?: string;
  modified?: Record<string, { at: string; by?: string }>;
};
export type PlanInput = {
  asOf: string; target: Target; changes: Proposal[]; crmSchema?: Schema; recordSnapshot?: S029Snapshot;
  lockedPeriods?: { start: string; end: string }[]; thresholds?: { amountSwingPct?: number; closeSlipRepeat?: number };
  runContext: { attended: boolean };
};
export type ExitCheck = { criterion: string; state: "verified" | "not-met" | "not-evidenced" };
export type Fields = {
  field: string; label: string;
  before: { value: Value; state: "value" | "blank" | "not-queried" };
  after: Value; currency?: string; contactRef?: string;
  status: "writable" | "conflict" | "stale-proposal" | "invalid-value" | "field-not-writable" | "no-op";
  origin: Origin; sources: { kind: Origin; skillId?: string; proposalRef?: string; to: Value; currency?: string }[];
  warnings: string[]; stageExitChecks?: ExitCheck[]; approval: { requires: "per-changeset" | "per-field"; unattendedAllowed: boolean };
  precondition?: { expected: Value; baselineReadAt: string; expectedCurrency?: string };
  evidence: Evidence[];
};
export type ChangeSet = {
  changeSetId: string; changeSetDigest: string; target: Entity; baselineSource: "crm-read" | "caller-supplied";
  baselineReadAt: string | null; fields: Fields[]; writableCount: number;
  manualChecklist: { recordLink: string; label: string; from: string; to: string; sourceNote: string }[];
  injectionFlags: Evidence[];
};
export type ReceiptField = { field: string; outcome: "written" | "crm-rejected" | "precondition-failed" | "not-attempted";
  writtenAt?: string; crmError?: { code: string; message: string } };
export type Receipt = { receiptId: string; perField: ReceiptField[] };
export type VerifyInput = { changeSetId: string; changeSetDigest: string; effectReceipt: Receipt };
export type Input = { phase: "plan"; plan: PlanInput } | { phase: "verify"; verify: VerifyInput };
export type StoredReceipt = Receipt & { changeSetId: string; digest: string; sourceRecordRef: string; attended: boolean };
export type OppFixture = {
  actorId: string; editableTeams?: string[]; attended?: boolean;
  crm?: { state: "ok" | "unavailable"; records: Opportunity[]; schema: Schema };
  proposals?: Record<string, { targetRef: string; change: Proposal }>;
  exitEvidence?: Record<string, Record<string, "verified" | "not-met">>;
  archives?: ChangeSet[]; receipts?: StoredReceipt[];
};
