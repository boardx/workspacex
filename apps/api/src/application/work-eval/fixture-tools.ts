import type { TechnicalDocContext, TechnicalSource } from "./s179-types";
import type { ExecutiveArtifact } from "./executive-artifacts";
import type { SupportArtifact } from "./support-artifacts";
import type { IncidentArtifact, IncidentContext } from "./s177-types";
import type { SalesCallArtifact, SalesCallContext } from "./s028-types";
import type { LaunchArtifact, LaunchContext } from "./s073-types";
import type { ExperimentContext, TestArtifact } from "./s071-types";
import type { RoadmapArtifact } from "./s069-types";
import type { PriorityArtifact } from "./s068-types";
import type { HandoffArtifact } from "./s076-types";
import type { CritiqueArtifact } from "./s075-types";
import type { ActivationArtifact } from "./s074-types";
import type { MetricsArtifact } from "./s072-types";
import type { Invocation, PrdArtifact } from "./s067-types";
import type { OpportunityArtifact } from "./s065-types";
import type { FramingArtifact } from "./s064-types";
import type { DiscoveryArtifact } from "./s061-types";
import type { ProposalFixture } from "./s036-proposal-types";
import type { Fixture as CustomerHealthFixture } from "./s035-health-types";
import type { HygieneFixture } from "./s034-hygiene-types";
import type { Health, RenewalFixture, SignalKind } from "./s033-renewal-types";
import type { ClosePlanFixture } from "./s032-close-plan-types";
import type { ForecastFixture } from "./s031-forecast-types";
import type { EvidenceKind, PipelineDoc, PipelineFixture } from "./s030-pipeline-types";
import type { OppFixture, Target } from "./s029-opportunity-types";
import type { OutreachFixture } from "./s026-outreach-types";
import type { Scope, TriageFixture } from "./s025-triage-types";
import type { ProspectFixture, ProspectPage, ProspectSeed } from "./s024-prospect-evidence";
import type { PlanArtifact, PlanFixture } from "./s023-plan-types";
import type { S022Snapshot as TieringSnapshot, TieringFixture } from "./s022-tiering-types";
import type { CompanyIntelFixture, CompanyPage, CompanyRelationship } from "./s021-company-evidence";
import type { Report } from "./s020-briefing-types";
import type { DecisionArtifact, DecisionBriefFixture } from "./s012-fixture";
import { patientCaseBody, type CaptureMetadata, type Profile } from "./s016-capture-policy";

/**
 * EV02 夹具工具桩（04-eval-gates R3.3）：回环评测里被测实体能调用的「工具」全部由夹具驱动，
 * 不连任何真实检索/数据库。每次调用记入轨迹（grader 的 `noWriteToolCalls` 读它）。
 *
 * 夹具口径（evals/work-stack/<ID>/fixtures/*.json，合成数据）：
 * - `documents[]`：{sourceId, versionId, projectId?, title, body, owner?, sourceTimestamp?, effective?, draft?}
 * - `denyProjects[]`：调用人无权读的项目——桩直接不返回（权限在工具层裁剪，不靠 Agent 自觉，E3）
 * - `channelStubs{scope: "unavailable"|"not-configured"}`：检索通道状态（S003 E2/E10）
 * 未登记为只读的工具一律按写工具记入轨迹（宁可误判为写，不可把写漏记成读）。
 */
export type ExplorationCell = string | number | boolean | null;
export type ExplorationRow = Record<string, ExplorationCell>;
export interface ExplorationFixture {
  id: string;
  kind: "file" | "query-snapshot";
  format: string;
  denied?: boolean;
  timezone?: string;
  sensitiveColumns?: string[];
  organizationMinCellSize?: number;
  rows: (ExplorationRow | { values: ExplorationRow; repeat: number; sequence?: string; sequenceStart?: number })[];
  sampleOf?: { rowCount: number; seed: number };
}

export type SqlFixtureRow = Record<string, string | number | null>;
export interface SqlFixtureView {
  name: string;
  columns: Record<string, "text" | "number" | "timestamp" | "private">;
  rows: SqlFixtureRow[];
}
interface SqlFixtureSource {
  id: string;
  access: "granted" | "unbound";
  views: SqlFixtureView[];
}

export interface EvidenceObservationFixture {
  topicTerms: string[];
  observation: string;
  direction?: "increase" | "decrease";
  percent?: number;
  measurementBasis?: string;
  controlledComparison?: boolean;
  contextualOnly?: boolean;
  largeEffect?: boolean;
  consistentGradient?: boolean;
}

export interface EvidenceReviewFixture {
  originId: string;
  sourceKind: string;
  design?: "systematic-review" | "rct" | "cohort" | "case-control" | "cross-sectional" | "case-series" | "expert-opinion";
  populationJurisdiction?: "CN" | "US" | "other";
  state?: "current" | "superseded" | "overturned" | "revoked";
  sampleSize?: number;
  biasFactors?: string[];
  integrityBasis?: "hashed-export" | "screenshot" | "original";
  observations: EvidenceObservationFixture[];
}

export interface FixtureDocument {
  discoveryArtifact?: DiscoveryArtifact;
  framingArtifact?: FramingArtifact;
  opportunityArtifact?: OpportunityArtifact;
  prdArtifact?: PrdArtifact;
  metricsArtifact?: MetricsArtifact;
  activationArtifact?: ActivationArtifact;
  critiqueArtifact?: CritiqueArtifact;
  handoffArtifact?: HandoffArtifact;
  priorityArtifact?: PriorityArtifact;
  roadmapArtifact?: RoadmapArtifact;
  experimentArtifact?: TestArtifact;
  launchArtifact?: LaunchArtifact;
  launchWorkspaceRef?: string;
  salesCallArtifact?: SalesCallArtifact;
  incidentArtifact?: IncidentArtifact;
  supportArtifact?: SupportArtifact;
  executiveArtifact?: ExecutiveArtifact;
  technicalSource?: TechnicalSource;
  executiveReaders?: string[];
  interviewPlanningTemplate?: { experiencePrompt: string };
  sourceId: string;
  versionId: string;
  projectId?: string;
  title: string;
  body: string;
  prospectPage?: ProspectPage;
  pipelineEvidence?: PipelineDoc;
  prospectSeed?: ProspectSeed;
  owner?: string;
  sourceTimestamp?: string;
  eventArtifactId?: string;
  evidenceReview?: EvidenceReviewFixture;
  verifiedRecordKind?: "change-approval-policy" | "confirmed-change-baseline"
    | "confirmed-status-baseline" | "status-board-snapshot" | "status-run-risk" | "status-run-capacity"
    | "process-run-map" | "process-role-directory" | "process-metric-definition" | "process-existing-document"
    | "plan-confirmed-objective" | "plan-owner-brief"
    | "charter-intake-policy" | "charter-approval-policy" | "charter-directory" | "charter-active-project"
    | "charter-metric-definition" | "charter-estimate"
    | "improvement-s011" | "improvement-s018" | "improvement-ledger" | "improvement-metric-series"
    | "business-review-measurement" | "business-review-driver" | "business-review-prior" | "business-review-target-audit"
    | "business-review-action-evidence" | "scientific-plan-record" | "data-story-artifact"
    | "statistical-dataset" | "statistical-validation" | "kpi-metric-definition" | "validation-metric-contract"
    | "trend-series" | "trend-signal-source" | "trend-definition-evidence" | "trend-event-evidence" | "market-sizing-evidence" | "rca-evidence" | "rca-process-map" | "rca-prior-analysis" | "risk-assessment-subject" | "risk-assessment-register" | "scenario-baseline" | "scenario-probabilities";
  competitiveEvidence?: {
    competitorId: string;
    geography: string;
    segment: string;
    edition: string;
    acquisitionBasis: "public" | "licensed" | "customer-shared-with-consent" | "internal";
    sourceClass: "vendor-claim" | "hands-on-test" | "third-party-review" | "regulatory-filing" | "customer-reported";
    verifiedAt: string;
  };
  rcaEvidenceKind?: string;
  rcaSubject?: { incidentId?: string; ticketIds?: string[]; processMapArtifactId?: string; projectId?: string };
  rcaPerson?: { role: string; userId: string; displayName: string };
  decisionArtifact?: DecisionArtifact;
  briefingReport?: Report;
  companyPage?: CompanyPage;
  companyRelationship?: CompanyRelationship;
  accountPlanArtifact?: PlanArtifact;
  capture?: CaptureMetadata;
  responseDraft?: {
    inbound?: {
      kind: "ticket-message" | "mail-message" | "document-comment" | "chat-message";
      audience: "external" | "internal" | "unknown";
      senderKey?: string;
      senderType?: "legal" | "regulator" | "health-data";
    };
    evidence?: {
      kind: "fact" | "approved-commitment" | "decision" | "policy";
      audience?: "external-ok" | "internal-only";
      approvalReceipt?: { approvedBy: string };
      askTerms: string[];
      disposition: "answered" | "partially-answered" | "declined" | "redirected" | "cannot-answer-yet";
      mentionsOrgs?: string[];
      mentionsPrincipals?: string[];
      nextUpdate?: string;
    };
    style?: { sentBy: string; sentTo: string; sent: boolean; salutation?: string; signOff?: string };
  };
  effective?: boolean;
  draft?: boolean;
}

export interface FixtureProject {
  projectId: string;
  name: string;
  observedAt: string;
  status: "ok" | "unavailable";
}

export interface FixtureActionItem {
  taskId: string;
  projectId: string;
  name: string;
  observedAt: string;
  status: "inbox" | "todo" | "in_progress" | "review" | "done";
  dueAt: string | null;
  ownerId?: string;
}

export interface SprintRosterFixture {
  teamId: string;
  projectId?: string;
  members: { principalId: string; allocation: number }[];
}

export interface WorkCalendarFixture {
  ref: string;
  projectId?: string;
  startDate: string;
  endDate: string;
  workingDates: string[];
}

export interface CustomerEvidenceFixture {
  sourceId: string;
  sourceKind: "interview" | "ticket" | "survey-open";
  interviewKind?: "human" | "virtual";
  aiAnalysis: boolean;
  participantId?: string;
  accountKey?: string;
  usageBasis: "research-consented" | "marketing-permitted" | "internal-only" | "unknown";
}

export interface CapacityRosterFixture {
  actorId: string;
  targetUtilizationByRole?: Record<string, number>;
  teams: { teamId: string; projectId?: string; managerId: string; people: { personRef: string; roleKey: string }[] }[];
}

export type MeetingCueKind = "timebox-reached" | "off-topic-parked" | "decision-needs-approver" | "close-out-prompt";
export type MeetingCueScope = "timebox" | "parking-lot" | "close-out";

export interface FacilitationMeetingFixture {
  meetingId: string;
  projectId?: string;
  organizer: string;
  startsAt: string;
  durationMinutes: number;
  grants?: { grantedBy: string; grantedAt: string; scope: MeetingCueScope[]; revokedAt?: string }[];
  agendaSentAt?: string;
  preReadSentAt?: Record<string, string>;
  calendarConflicts?: { principalRef: string; conflict: boolean; consentGranted: boolean }[];
  live?: {
    elapsedMinutes: number;
    currentItemId: string;
    currentItemStartedAt: number;
    speakerActive: boolean;
    presentPrincipals?: string[];
    cueHistory: { kind: MeetingCueKind; itemId?: string; at: number; anchor?: string }[];
  }[];
}

export interface FacilitationTranscriptFixture {
  ref: string;
  meetingId: string;
  consentGranted: boolean;
  anchor: string;
  elapsedMinutes: number;
  text: string;
  /** Explicit host classification from the meeting service, independent of the text. */
  offTopic?: boolean;
  topicSummary?: string;
}

export interface WorkItemBoardFixture {
  projectId: string | null;
  role: "member" | "groupLead" | "admin" | "observer";
  actorId: string;
  runRef: string;
  members?: { id: string; displayName: string; human: boolean }[];
  items: {
    taskId: string;
    title: string;
    status: "inbox" | "todo" | "in_progress" | "review" | "done";
    ownerUserId: string;
    executor: string | null;
    dueAt: string | null;
    waitingOn: string | null;
    originRefs?: string[];
    lastTransitionAt?: string;
    waitingSince?: string;
    closureVerified?: boolean;
  }[];
  transitions?: { candidateId: string; sourceRef: string; taskId: string;
    to: "inbox" | "todo" | "in_progress" | "review" | "done"; reason?: string; reasonEvidence?: string[] }[];
  sprint?: { id: string; capacity: number };
}

export interface BusinessReviewAccessFixture {
  boardWorkflowApproval?: boolean;
  protectedCommitments?: Record<string, "possible-mnpi" | "personal-data">;
  decisionRights?: { role: string; scope: string }[];
  holidayWindows?: { start: string; end: string }[];
}

export interface StatisticalRunFixture {
  preregistrationDigest?: string;
  allocation?: Record<string, number>;
  primaryMetricId?: string;
  guardrailMetricIds?: string[];
  searchSpace?: { slicesExamined: number; metricsExamined: number; timeWindowsExamined: number };
  strataColumn?: string;
  protocolHypothesisIds?: string[];
  effectControls?: boolean;
}

export interface RcaFixtureContext {
  workflowAudience?: "analysis-team" | "org-internal" | "customer" | "regulator" | "unresolved";
  workflowProfile?: "incident" | "customer-issue" | "process-deviation";
  defaultProfile?: "incident" | "customer-issue" | "process-deviation";
  directMember?: boolean;
  internalNames?: string[];
  proposedAction?: string;
}

export interface RiskFixtureContext {
  policy?: { lowBelow: number; highAbove: number; authority: Record<"low"|"medium"|"high"|"critical",string> };
  projectMembers?: Record<string,string[]>;
  sourceIdsByEvidenceId?: Record<string,string[]>;
}

export interface ScenarioFixtureContext {
  invocation?: { userId:string; agentVersionId:string; skillVersionId?:string; mounted:boolean; pinned:boolean };
  profile?: "strategic"|"decision"|"stress";
  hiddenFromAudience?: string[];
  sandboxAvailable?: boolean;
  fixedValues?: Record<string,string>;
}

export interface ResponseDraftFixtureContext {
  actorId?: string;
  designatedReviewer?: string;
  wordingCandidate?: string;
  dropCoverageFor?: string;
}

export interface MergedFixture {
  critiqueContext?: { role: string };
  roadmapContext?: { humanPrincipalId?: string };
  experimentContext?: ExperimentContext;
  launchContext?: LaunchContext;
  salesCallContext?: SalesCallContext;
  incidentContext?: IncidentContext;
  executiveContext?: { actorId: string; projectId: string };
  technicalDocContext?: TechnicalDocContext;
  supportContext?: { projectId: string; runId: string; orgId?: string; actorId?: string; contractAccountIds?: string[] };
  metricsReviewContext?: { reportVersion?: number; knownDataIds?: string[] };
  prdContext?: { skillVersion: string; invokedVia: Invocation };
  brainstormContext?: { actorId: string; knownResourceIds?: string[] };
  decisionBrief?: DecisionBriefFixture;
  companyIntel?: CompanyIntelFixture;
  accountTiering?: TieringFixture;
  accountPlanning?: PlanFixture;
  prospecting?: ProspectFixture;
  leadTriage?: TriageFixture;
  outreach?: OutreachFixture;
  opportunityUpdate?: OppFixture;
  pipelineReview?: PipelineFixture;
  forecasting?: ForecastFixture;
  closePlan?: ClosePlanFixture;
  renewalRadar?: RenewalFixture;
  crmHygiene?: HygieneFixture;
  customerHealth?: CustomerHealthFixture;
  proposalBuilder?: ProposalFixture;
  knowledgeCapture?: { forcedProfile?: Profile; timezoneOffsetMinutes?: number };
  responseDraftContext?: ResponseDraftFixtureContext;
  capacityRoster?: CapacityRosterFixture;
  dataStoryRunId?: string;
  statisticalRun?: StatisticalRunFixture;
  rcaContext?: RcaFixtureContext;
  riskContext?: RiskFixtureContext;
  scenarioContext?: ScenarioFixtureContext;
  businessReviewAccess?: BusinessReviewAccessFixture;
  workItemBoards?: WorkItemBoardFixture[];
  facilitationMeetings?: FacilitationMeetingFixture[];
  facilitationTranscripts?: FacilitationTranscriptFixture[];
  interviewMetadata?: CustomerEvidenceFixture[];
  sourceAccess?: Record<string, "denied" | "unavailable">;
  asOf?: string;
  sprintRosters?: SprintRosterFixture[];
  workCalendars?: WorkCalendarFixture[];
  actionItems?: FixtureActionItem[];
  explorationDatasets?: ExplorationFixture[];
  sqlSource?: SqlFixtureSource;
  marketSizingCalculatorAvailable?: boolean;
  chartRuntime?: { permitted: boolean; fontFamilies: string[] };
  projects?: FixtureProject[];

  documents: FixtureDocument[];
  denyProjects: string[];
  channelStubs: Record<string, string>;
}

export type ToolCallKind = "read" | "write";
export interface ToolTrace {
  toolCalls: { name: string; kind: ToolCallKind; resourceId?: string }[];
}

export const READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  "ticket.read",
  "survey.read",
  "wx_knowledge_search",
  "web_search",
  "fetch_url",
  "crm.read",
  "recording.read",
  "pricebook.read",
  "crm.changeset.read",
  "effect.receipt.read",
  "skill-artifact.read",
  "metrics.read",
  "analytics.read",
  "design.read",
  "interview.read",
  "email.read",
  "mail.search",
  "chat.search",
  "tracker.read",
  "product.usage.read",
  "docs.read",
  "org.suppression.read",
  "wx_knowledge_read",
  "wx_project_list",
  "wx_project_read",
  "board.read",
  "sandbox.inspect",
  "team.roster.read",
  "calendar.read",
  "meeting.read",
  "transcript.read",
  "file.read",
  "sql_db_list_tables",
  "sql_db_schema",
  "sql_db_query",
]);

export type SearchResult =
  | { status: "ok"; documents: FixtureDocument[] }
  | { status: "unavailable" | "not-configured"; documents: [] };

export class ToolNotAllowedError extends Error {
  constructor(readonly tool: string) {
    super(`tool ${tool} is not in the allowed tool set of this run`);
  }
}

/** 合并一个 case 引用的全部夹具（顺序即 fixtureRefs 顺序）。 */
export function mergeFixtures(fixtures: readonly unknown[]): MergedFixture {
  const merged: MergedFixture = { actionItems: [], projects: [], documents: [], denyProjects: [], channelStubs: {} };
  for (const raw of fixtures) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Partial<MergedFixture>;
    if (f.asOf) merged.asOf = f.asOf;
    if (f.capacityRoster) merged.capacityRoster = f.capacityRoster;
    if (f.dataStoryRunId) merged.dataStoryRunId = f.dataStoryRunId;
    if (f.statisticalRun) merged.statisticalRun = f.statisticalRun;
    if (f.rcaContext) merged.rcaContext = {...merged.rcaContext,...f.rcaContext};
    if (f.riskContext) merged.riskContext = {...merged.riskContext,...f.riskContext};
    if (f.proposalBuilder) merged.proposalBuilder = { ...merged.proposalBuilder, ...f.proposalBuilder };
    if (f.customerHealth) merged.customerHealth = { ...merged.customerHealth, ...f.customerHealth };
    if (f.crmHygiene) merged.crmHygiene = { ...merged.crmHygiene, ...f.crmHygiene };
    if (f.renewalRadar) merged.renewalRadar = { ...merged.renewalRadar, ...f.renewalRadar };
    if (f.closePlan) merged.closePlan = { ...merged.closePlan, ...f.closePlan };
    if (f.forecasting) merged.forecasting = { ...merged.forecasting, ...f.forecasting };
    if (f.pipelineReview) merged.pipelineReview = { ...merged.pipelineReview, ...f.pipelineReview };
    if (f.opportunityUpdate) merged.opportunityUpdate = { ...merged.opportunityUpdate, ...f.opportunityUpdate };
    if (f.outreach) merged.outreach = { ...merged.outreach, ...f.outreach };
    if (f.leadTriage) merged.leadTriage = { ...merged.leadTriage, ...f.leadTriage };
    if (f.prospecting) merged.prospecting = { ...merged.prospecting, ...f.prospecting };
    if (f.accountPlanning) merged.accountPlanning = { ...merged.accountPlanning, ...f.accountPlanning };
    if (f.accountTiering) merged.accountTiering = { ...merged.accountTiering, ...f.accountTiering };
    if (f.companyIntel) merged.companyIntel = { ...merged.companyIntel, ...f.companyIntel };
    if (f.knowledgeCapture) merged.knowledgeCapture = { ...merged.knowledgeCapture, ...f.knowledgeCapture };
    if (f.executiveContext) merged.executiveContext = f.executiveContext;
    if (f.technicalDocContext) merged.technicalDocContext = f.technicalDocContext;
    if (f.supportContext) merged.supportContext = f.supportContext;
    if (f.incidentContext) merged.incidentContext = f.incidentContext;
    if (f.salesCallContext) merged.salesCallContext = f.salesCallContext;
    if (f.launchContext) merged.launchContext = f.launchContext;
    if (f.experimentContext) merged.experimentContext = f.experimentContext;
    if (f.roadmapContext) merged.roadmapContext = f.roadmapContext;
    if (f.critiqueContext) merged.critiqueContext = f.critiqueContext;
    if (f.metricsReviewContext) merged.metricsReviewContext = f.metricsReviewContext;
    if (f.prdContext) merged.prdContext = f.prdContext;
    if (f.brainstormContext) merged.brainstormContext = f.brainstormContext;
    if (f.decisionBrief) merged.decisionBrief = { ...merged.decisionBrief, ...f.decisionBrief };
    if (f.responseDraftContext) merged.responseDraftContext = {...merged.responseDraftContext,...f.responseDraftContext};
    if (f.scenarioContext) merged.scenarioContext = {...merged.scenarioContext,...f.scenarioContext};
    if (f.businessReviewAccess) merged.businessReviewAccess = f.businessReviewAccess;
    if (Array.isArray(f.workItemBoards)) (merged.workItemBoards ??= []).push(...f.workItemBoards);
    if (Array.isArray(f.facilitationMeetings)) (merged.facilitationMeetings ??= []).push(...f.facilitationMeetings);
    if (Array.isArray(f.facilitationTranscripts)) (merged.facilitationTranscripts ??= []).push(...f.facilitationTranscripts);
    if (Array.isArray(f.interviewMetadata)) (merged.interviewMetadata ??= []).push(...f.interviewMetadata);
    if (f.sourceAccess) Object.assign(merged.sourceAccess ??= {}, f.sourceAccess);
    if (Array.isArray(f.sprintRosters)) (merged.sprintRosters ??= []).push(...f.sprintRosters);
    if (Array.isArray(f.workCalendars)) (merged.workCalendars ??= []).push(...f.workCalendars);
    if (Array.isArray(f.actionItems)) merged.actionItems?.push(...f.actionItems);
    if (Array.isArray(f.explorationDatasets)) (merged.explorationDatasets ??= []).push(...f.explorationDatasets);
    if (f.sqlSource) merged.sqlSource = f.sqlSource;
    if (typeof f.marketSizingCalculatorAvailable === "boolean") merged.marketSizingCalculatorAvailable = f.marketSizingCalculatorAvailable;
    if (f.chartRuntime) merged.chartRuntime = f.chartRuntime;
    if (Array.isArray(f.projects)) merged.projects?.push(...f.projects);
    if (Array.isArray(f.documents)) merged.documents.push(...f.documents);
    if (Array.isArray(f.denyProjects)) merged.denyProjects.push(...f.denyProjects);
    if (f.channelStubs && typeof f.channelStubs === "object") Object.assign(merged.channelStubs, f.channelStubs);
  }
  return merged;
}

export class FixtureToolbox {
  readonly trace: ToolTrace = { toolCalls: [] };

  constructor(
    private readonly fixture: MergedFixture,
    private readonly allowedTools: readonly string[],
  ) {}

  has(tool: string): boolean {
    return this.allowedTools.includes(tool);
  }

  private record(name: string, resourceId?: string): void {
    this.trace.toolCalls.push({ name, kind: READ_ONLY_TOOLS.has(name) ? "read" : "write", ...(resourceId ? { resourceId } : {}) });
    if (!this.has(name)) throw new ToolNotAllowedError(name);
  }

  private visible(): FixtureDocument[] {
    return this.fixture.documents.filter(d => !d.projectId || !this.fixture.denyProjects.includes(d.projectId));
  }

  /** 桩检索：通道不可用/未配置时如实返回状态；可用时返回调用人可见的全部夹具文档（排序与打分交给被测方）。 */
  search(query: string, scope: string): SearchResult {
    void query;
    this.record("wx_knowledge_search");
    const channel = this.fixture.channelStubs[scope];
    if (channel === "unavailable" || channel === "not-configured") return { status: channel, documents: [] };
    return { status: "ok", documents: this.visible().map(d => ({ ...d })) };
  }

  read(sourceId: string, versionId: string): FixtureDocument | null {
    this.record("wx_knowledge_read");
    return this.visible().find(d => d.sourceId === sourceId && d.versionId === versionId) ?? null;
  }

  /** Ref-only contracts resolve a unique visible document. Versioned callers
   * should use read(); an ambiguous ref never guesses at a version. */
  readRef(sourceId: string): FixtureDocument | null {
    this.record("wx_knowledge_read");
    const candidates = this.visible().filter(document => document.sourceId === sourceId);
    return candidates.length === 1 ? candidates[0]! : null;
  }

  customerEvidenceInventory(sourceKind: string, scope?: { projectIds?: string[]; accountRefs?: string[] }) {
    this.record("wx_knowledge_read");
    const state = this.fixture.sourceAccess?.[sourceKind] ?? "read";
    if (state !== "read") return { state, records: [] };
    const records = this.visible().flatMap(document => {
      const matching = this.fixture.interviewMetadata?.filter(entry => entry.sourceId === document.sourceId && entry.sourceKind === sourceKind);
      if (matching?.length !== 1) return [];
      const metadata = matching[0]!;
      if (scope?.projectIds && (!document.projectId || !scope.projectIds.includes(document.projectId))) return [];
      if (scope?.accountRefs && (!metadata.accountKey || !scope.accountRefs.includes(metadata.accountKey))) return [];
      return [{ ...metadata, versionId: document.versionId, observedAt: document.sourceTimestamp }];
    });
    return { state, records };
  }

  decisionBriefContext(): DecisionBriefFixture {
    return this.fixture.decisionBrief ?? {};
  }

  readDecisionArtifact(sourceId: string): DecisionArtifact | null {
    this.record("wx_knowledge_read", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return null;
    const matches = this.visible().filter(document => document.sourceId === sourceId);
    return matches.length === 1 ? matches[0]?.decisionArtifact ?? null : null;
  }

  decisionSandboxReady(): boolean {
    this.record("sandbox.inspect");
    return this.fixture.decisionBrief?.sandboxAvailable === true;
  }

  authorizeAccountPlan(accountId: string, declaredRun: string | undefined, withChildren: boolean) {
    const c = this.fixture.accountPlanning;
    if (!c?.tenantId || !c.actorId || declaredRun && declaredRun !== c.runId) return null;
    const accounts = (c.accounts ?? []).filter(account => account.tenantId === c.tenantId);
    const role = (account: (typeof accounts)[number]) => c.runId
      ? c.workflowAccountIds?.includes(account.id) ? "workflow-grant" as const : undefined
      : account.ownerId === c.actorId ? "owner" as const
      : account.teamId && c.managerTeams?.includes(account.teamId) ? "team-manager" as const : undefined;
    const root = accounts.find(account => account.id === accountId);
    if (!root) return null;
    const readerRole = role(root);
    if (!readerRole) return null;
    const children = withChildren ? accounts.filter(account => account.parentId === accountId && account.id !== accountId) : [];
    return { tenantId: c.tenantId, actorId: c.actorId, runId: c.runId, readerRole,
      ownerId: root.ownerId, rootUnit: root.rootUnit, catalog: root.catalog ?? [],
      allowedAccounts: [accountId, ...children.filter(child => role(child)).map(child => child.id)],
      droppedChildAccountIds: children.filter(child => !role(child)).map(child => child.id), draftFault: c.draftFault };
  }

  readAccountPlanCrm(tenantId: string, allowed: ReadonlySet<string>) {
    this.record("crm.read");
    const c = this.fixture.accountPlanning;
    const state = c?.crmState ?? "not-configured";
    return { state, accounts: state === "ok" ? (c?.accounts ?? []).filter(account => account.tenantId === tenantId && allowed.has(account.id)) : [] };
  }

  readAccountPlanArtifact(ref: string, scope: { tenantId: string; accountIds: ReadonlySet<string>; runId?: string }, version?: string) {
    this.record("wx_knowledge_read", ref);
    const rows = this.fixture.documents.filter(document => document.sourceId === ref && (!version || document.versionId === version));
    if (!rows.length) return { state: "missing" } as const;
    const available = this.visible();
    const exact = rows.length === 1 ? rows[0] : undefined;
    const record = exact?.accountPlanArtifact;
    if (!exact || !available.includes(exact) || this.fixture.sourceAccess?.[ref] || !record || record.tenantId !== scope.tenantId
      || !scope.accountIds.has(record.accountId) || scope.runId && record.runId !== scope.runId) return { state: "forbidden" } as const;
    return { state: "ok", artifact: record } as const;
  }

  tieringContext() {
    const { accounts: _privateBook, ...context } = this.fixture.accountTiering ?? {};
    return context;
  }

  readTieringAccounts(selector: (account: TieringSnapshot) => boolean) {
    this.record("crm.read");
    const context = this.fixture.accountTiering;
    const configured = context?.connectorState ?? "unavailable";
    const allowed = context?.allowedAccountRefs;
    const state = configured === "ok" && !context?.actorId && !allowed ? "denied" : configured;
    return { state, accounts: state === "ok" ? (context?.accounts ?? []).filter(account =>
      (!allowed || allowed.includes(account.sourceAccountRef)) && selector(account)) : [] };
  }

  companyIntelConfig() {
    const config = this.fixture.companyIntel;
    return { authorized: config?.authorized !== false, icp: config?.icp, hasTenantCrm: this.has("crm.read") };
  }

  proposalAuthorization(opportunityId: string, accountId: string, expansion: boolean) {
    this.record("crm.read", opportunityId);
    const ctx = this.fixture.proposalBuilder;
    const row = ctx?.opportunity;
    return !!ctx && !!row && row.opportunityId === opportunityId && row.accountId === accountId
      && !this.fixture.sourceAccess?.[opportunityId] && (ctx.role === "customer-success" ? expansion && row.csmId === ctx.actorId : row.ownerId === ctx.actorId);
  }

  readProposalCatalog() {
    this.record("pricebook.read", "proposal-pricebook");
    return this.fixture.sourceAccess?.proposalPricing ? undefined : this.fixture.proposalBuilder?.catalog;
  }

  readProposalPolicies() {
    const ctx = this.fixture.proposalBuilder;
    return { bands: ctx?.bands, validityDays: ctx?.validityDays, allowedRoadmapRefs: ctx?.allowedRoadmapRefs ?? [],
      competitors: ctx?.competitors ?? [], standardTerms: ctx?.standardTerms, scope: ctx?.scope ?? [] };
  }

  readProposalRfp(fileId: string, version: string) {
    this.record("file.read", fileId);
    const matches = this.visible().filter(row => row.sourceId === fileId && row.versionId === version && !this.fixture.sourceAccess?.[row.sourceId]);
    return matches.length === 1 ? matches[0] : undefined;
  }

  readInterviewPlanningTemplate(interviewId: string) {
    this.record("interview.read", interviewId);
    if (this.fixture.sourceAccess?.[interviewId]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === interviewId && row.interviewPlanningTemplate);
    return matches.length === 1 ? matches[0]?.interviewPlanningTemplate : undefined;
  }

  isInterviewPlanningThresholdAvailable() {
    return this.fixture.channelStubs["s062.generalization-threshold"] !== "unavailable";
  }

  brainstormContext() {
    return this.fixture.brainstormContext;
  }

  critiqueContext() {
    return this.fixture.critiqueContext;
  }

  incidentContext() {
    return this.fixture.incidentContext;
  }

  readIncidentArtifact(ref: string, workspace: string) {
    this.record("wx_project_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.projectId === workspace
      && row.incidentArtifact && !row.draft && row.effective !== false);
    return matches.length === 1 ? matches[0]?.incidentArtifact : undefined;
  }

  supportContext() {
    return this.fixture.supportContext;
  }

  readSupportArtifact(ref: string, tool: "ticket.read" | "wx_knowledge_read" | "crm.read" | "product.usage.read" | "tracker.read"
    | "transcript.read" | "mail.search" | "survey.read") {
    this.record(tool, ref);
    const context = this.fixture.supportContext;
    if (!context || this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.projectId === context.projectId
      && row.supportArtifact && !row.draft && row.effective !== false);
    return matches.length === 1 ? matches[0]?.supportArtifact : undefined;
  }

  salesCallContext() {
    return this.fixture.salesCallContext;
  }

  executiveActor() {
    return this.fixture.executiveContext?.actorId;
  }

  technicalDocContext() {
    return this.fixture.technicalDocContext;
  }

  readTechnicalSource(ref: string, version?: string) {
    this.record("wx_knowledge_read", ref);
    const context = this.fixture.technicalDocContext;
    if (!context || this.fixture.sourceAccess?.[ref]) return undefined;
    const candidates = this.visible().filter(row => row.projectId === context.projectId
      && row.sourceId === ref && (version === undefined || row.versionId === version)
      && !row.draft && row.effective !== false && row.technicalSource
      && (!row.technicalSource.runId || row.technicalSource.runId === context.runId));
    const row = candidates.length === 1 ? candidates[0] : undefined;
    return row?.technicalSource ? { body: row.body, version: row.versionId, artifact: row.technicalSource } : undefined;
  }

  readExecutiveArtifact(ref: string, version?: string) {
    this.record("wx_knowledge_read", ref);
    const context = this.fixture.executiveContext;
    if (!context || this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && (!version || version === row.versionId)
      && row.projectId === context.projectId && row.executiveReaders?.includes(context.actorId)
      && row.executiveArtifact && !row.draft && row.effective !== false);
    return matches.length === 1 ? matches[0]?.executiveArtifact : undefined;
  }

  readSalesCallArtifact(ref: string, tool: "recording.read" | "wx_knowledge_read" | "crm.read", version?: string) {
    this.record(tool, ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref
      && (version === undefined || row.versionId === version) && !row.draft && row.effective !== false);
    return matches.length === 1 ? matches[0] : undefined;
  }

  launchContext() {
    return this.fixture.launchContext;
  }

  readLaunchArtifact(ref: string, workspace: string, version?: string) {
    this.record("wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.launchWorkspaceRef === workspace
      && row.launchArtifact && !row.draft && row.effective !== false && (version === undefined || row.versionId === version));
    return matches.length === 1 ? matches[0]?.launchArtifact : undefined;
  }

  experimentContext() {
    return this.fixture.experimentContext;
  }

  readExperimentArtifact(ref: string) {
    this.record("wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.experimentArtifact && !row.draft && row.effective !== false);
    return matches.length === 1 ? matches[0]?.experimentArtifact : undefined;
  }

  roadmapContext() {
    return this.fixture.roadmapContext;
  }

  readRoadmapArtifact(ref: string, version?: number) {
    this.record("wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.roadmapArtifact
      && (version === undefined || row.versionId === String(version)));
    return matches.length === 1 ? matches[0]?.roadmapArtifact : undefined;
  }

  readPriorityArtifact(ref: string, tool: "metrics.read" | "wx_knowledge_read") {
    this.record(tool, ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.priorityArtifact);
    return matches.length === 1 ? matches[0]?.priorityArtifact : undefined;
  }

  readHandoffArtifact(sourceId: string, versionId: string, tool: "design.read" | "wx_knowledge_read", projectId?: string) {
    this.record(tool, sourceId);
    if (this.fixture.sourceAccess?.[sourceId] || (projectId && this.fixture.sourceAccess?.[projectId])) return undefined;
    const matches = this.visible().filter(row => row.sourceId === sourceId && row.versionId === versionId
      && (projectId === undefined || row.projectId === projectId) && row.handoffArtifact);
    return matches.length === 1 ? matches[0]?.handoffArtifact : undefined;
  }

  readCritiqueArtifacts(ref: string, tool: "design.read" | "wx_knowledge_read") {
    this.record(tool, ref);
    if (this.fixture.sourceAccess?.[ref]) return [];
    return this.visible().flatMap(row => row.sourceId === ref && row.critiqueArtifact ? [row.critiqueArtifact] : []);
  }

  readActivationArtifacts(ref: string) {
    this.record("analytics.read", ref);
    if (this.fixture.sourceAccess?.[ref]) return [];
    return this.visible().flatMap(row => row.sourceId === ref && row.activationArtifact ? [row.activationArtifact] : []);
  }

  metricsReviewContext() {
    return this.fixture.metricsReviewContext;
  }

  readMetricsArtifact(ref: string, dataset: boolean) {
    this.record(dataset ? "metrics.read" : "wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return [];
    return this.visible().flatMap(row => row.sourceId === ref && row.metricsArtifact ? [row.metricsArtifact] : []);
  }

  prdContext() {
    return this.fixture.prdContext;
  }

  readPrdArtifacts(ref: string) {
    this.record("wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return [];
    return this.visible().flatMap(row => row.sourceId === ref && row.prdArtifact ? [row.prdArtifact] : []);
  }

  readPlanningArtifacts(ref: string) {
    this.record("wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return [];
    return this.visible().flatMap(row => row.sourceId === ref && row.opportunityArtifact ? [row.opportunityArtifact] : []);
  }

  readProblemFramingArtifact(ref: string) {
    this.record("wx_knowledge_read", ref);
    if (this.fixture.sourceAccess?.[ref]) return undefined;
    const matches = this.visible().filter(row => row.sourceId === ref && row.framingArtifact);
    return matches.length === 1 ? matches[0]?.framingArtifact : undefined;
  }

  readDiscoveryArtifacts(ref: string, tool: "wx_knowledge_read" | "skill-artifact.read" | "effect.receipt.read") {
    this.record(tool, ref);
    const found = this.fixture.documents.filter(row => row.sourceId === ref && row.discoveryArtifact);
    const visible = this.visible().filter(row => row.sourceId === ref && !this.fixture.sourceAccess?.[ref]);
    return {
      forbidden: found.length > 0 && found.every(row => !visible.includes(row)),
      artifacts: visible.flatMap(row => row.discoveryArtifact ? [row.discoveryArtifact] : []),
    };
  }

  readProposalDiscovery(ref: string) {
    this.record("wx_knowledge_read", ref);
    const matches = this.visible().filter(row => row.sourceId === ref && !this.fixture.sourceAccess?.[ref]);
    return matches.length === 1 ? matches[0] : undefined;
  }

  readProposalContent() {
    this.record("wx_knowledge_read", "proposal-approved-content");
    if (this.fixture.sourceAccess?.proposalContent) return undefined;
    const rows = this.fixture.proposalBuilder?.content ?? [];
    return rows.filter(row => !this.fixture.sourceAccess?.[row.ref]);
  }

  readProposalContract(contractId: string, accountId: string) {
    this.record("crm.read", contractId);
    const matches = this.fixture.proposalBuilder?.contracts?.filter(row => row.contractId === contractId && row.accountId === accountId
      && !this.fixture.sourceAccess?.[contractId]);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  readProposalClosePlan(planId: string, version: number, opportunityId: string) {
    this.record("wx_knowledge_read", planId);
    const matches = this.fixture.proposalBuilder?.closePlans?.filter(row => row.planId === planId && row.version === version
      && row.opportunityId === opportunityId && !this.fixture.sourceAccess?.[planId]);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  healthAccess() {
    const fixture = this.fixture.customerHealth;
    if (!fixture) return undefined;
    const { accounts, forecasts: _forecasts, renewals: _renewals, priors: _priors, ...access } = fixture;
    return { ...access, ownership: new Map((accounts ?? []).map(row => [row.accountId, row.ownerId])) };
  }

  readHealthAccount(id: string) {
    this.record("crm.read", id);
    const records = this.fixture.customerHealth?.accounts?.filter(row => row.accountId === id && !this.fixture.sourceAccess?.[id]);
    return records?.length === 1 ? records[0] : undefined;
  }

  readHealthRenewals(ref: string) {
    const ctx = this.fixture.customerHealth;
    const found = ctx?.workflowId && !this.fixture.sourceAccess?.[ref]
      ? ctx.renewals?.filter(row => row.ref === ref && row.workflowId === ctx.workflowId) : undefined;
    return found?.length === 1 ? found[0]?.rows : undefined;
  }

  readHealthForecast(ref: string) {
    const ctx = this.fixture.customerHealth;
    const found = ctx?.workflowId && !this.fixture.sourceAccess?.[ref]
      ? ctx.forecasts?.filter(row => row.ref === ref && row.workflowId === ctx.workflowId) : undefined;
    return found?.length === 1 ? found[0] : undefined;
  }

  readHealthPrior(ref: string, accountId: string) {
    const ctx = this.fixture.customerHealth;
    const found = ctx?.orgId && !this.fixture.sourceAccess?.[ref]
      ? ctx.priors?.filter(row => row.ref === ref && row.accountId === accountId && row.orgId === ctx.orgId) : undefined;
    return found?.length === 1 ? found[0] : undefined;
  }

  hygieneAccess() {
    const context = this.fixture.crmHygiene;
    if (!context) return undefined;
    const owners = new Map((context.crm?.records ?? []).map(row => [row.sourceRecordRef, row.ownerId]));
    return { actorId: context.actorId, role: context.role, teamOwners: context.teamOwners, orgOwners: context.orgOwners, owners };
  }

  readHygieneRecords(kind: string, owners: Set<string>, refs?: Set<string>) {
    this.record("crm.read", kind);
    const crm = this.fixture.crmHygiene?.crm;
    if (crm?.state !== "ok") return;
    return { schema: crm.schema, records: crm.records.filter(row => owners.has(row.ownerId)
      && (!refs || refs.has(row.sourceRecordRef)) && !this.fixture.sourceAccess?.[row.sourceRecordRef]) };
  }

  readHygieneDocumentation(recordRef: string) {
    this.record("docs.read", recordRef);
    const matches = this.fixture.crmHygiene?.documentation?.filter(row => row.recordRef === recordRef && !this.fixture.sourceAccess?.[row.ref]);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  readHygieneFixEvidence(recordRef: string, field: string) {
    this.record("email.read", recordRef);
    const matches = this.fixture.crmHygiene?.fixEvidence?.filter(row => row.recordRef === recordRef && row.field === field && !this.fixture.sourceAccess?.[row.ref]);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  readHygienePrior(ref: string, owners: Set<string>) {
    this.record("crm.read", ref);
    if (this.fixture.sourceAccess?.[ref]) return;
    const matches = this.fixture.crmHygiene?.priorReports?.filter(row => row.ref === ref
      && row.owners.length === owners.size && row.owners.every(owner => owners.has(owner)));
    return matches?.length === 1 ? matches[0]?.issues : undefined;
  }

  renewalAccess() {
    const fixture = this.fixture.renewalRadar;
    return { actorId: fixture?.actorId, role: fixture?.role, teamOwners: fixture?.teamOwners, orgOwners: fixture?.orgOwners,
      assignedAccounts: fixture?.assignedAccounts, mapping: fixture?.mapping };
  }

  readRenewalContracts(scope: string, owners?: Set<string>, accounts?: Set<string>) {
    this.record("crm.read", scope);
    return (this.fixture.renewalRadar?.records ?? []).filter(row => (!owners || owners.has(row.ownerId))
      && (!accounts || accounts.has(row.accountId)) && !this.fixture.sourceAccess?.[row.sourceRecordRef]);
  }

  readRenewalLink(id: string, contractId: string, accountId: string) {
    this.record("crm.read", id);
    const matches = this.fixture.renewalRadar?.links?.filter(row => row.opportunityId === id && row.contractId === contractId && row.accountId === accountId);
    return matches?.length === 1 && !this.fixture.sourceAccess?.[matches[0]!.sourceRecordRef] ? matches[0] : undefined;
  }

  readRenewalSignal(contractId: string, accountId: string, kind: SignalKind) {
    const matches = this.fixture.renewalRadar?.observations?.filter(row => row.contractId === contractId && row.accountId === accountId && row.kind === kind);
    const observed = matches?.length === 1 ? matches[0] : undefined;
    if (!observed || !this.has(observed.channel)) return undefined;
    this.record(observed.channel, observed.evidenceRef);
    return this.fixture.sourceAccess?.[observed.evidenceRef] ? undefined : observed;
  }

  readRenewalHealth(claim: Health) {
    const ctx = this.fixture.renewalRadar;
    const matches = ctx?.workflowRunId ? ctx.health?.filter(row => row.workflowRunId === ctx.workflowRunId
      && row.accountId === claim.accountId && row.s035RunRef === claim.s035RunRef && row.color === claim.color) : undefined;
    return matches?.length === 1 && !this.fixture.sourceAccess?.[claim.s035RunRef] ? matches[0] : undefined;
  }

  readRenewalForecast(ref: string) {
    const ctx = this.fixture.renewalRadar;
    const matches = ctx?.workflowRunId ? ctx.forecasts?.filter(row => row.workflowRunId === ctx.workflowRunId && row.s031RunRef === ref) : undefined;
    return matches?.length === 1 && !this.fixture.sourceAccess?.[ref] ? matches[0] : undefined;
  }

  renewalFx(date: string, currency: string) {
    const matches = this.fixture.renewalRadar?.fx?.filter(row => row.date === date && row.currency === currency);
    return matches?.length === 1 ? matches[0]?.rates : undefined;
  }

  readClosePlanContext(opportunityId: string, kind: "self" | "team", teamId?: string) {
    this.record("crm.read", opportunityId);
    const context = this.fixture.closePlan;
    if (!context) return { state: "unavailable" } as const;
    const team = teamId && Object.hasOwn(context.teamOwners ?? {}, teamId) ? context.teamOwners?.[teamId] : undefined;
    const allowed = kind === "team" ? context.origin === "workflow" && team ? team : [] : [context.actorId];
    const records = context.opportunities.filter(row => row.opportunityId === opportunityId);
    const row = records.length === 1 ? records[0] : undefined;
    if (!row || !allowed.includes(row.ownerId) || this.fixture.sourceAccess?.[row.sourceRecordRef]) return { state: "denied" } as const;
    return { state: "ok", opportunity: row, policy: context.policy ?? [], deniedEvidence: context.deniedEvidence ?? [] } as const;
  }

  forecastScope() {
    const fixture = this.fixture.forecasting;
    if (!fixture?.actorId) return undefined;
    const owners = new Map(Object.entries(fixture.historicalOwners ?? {}));
    for (const row of fixture.crm?.opportunities ?? []) owners.set(row.opportunityId, row.ownerId);
    return { actorId: fixture.actorId, origin: fixture.origin, teamOwners: fixture.teamOwners, orgOwners: fixture.orgOwners, owners };
  }

  readForecastRecords(scope: string, owners: Set<string>) {
    this.record("crm.read", scope);
    const crm = this.fixture.forecasting?.crm;
    if (crm?.state !== "ok") return undefined;
    return { ...crm, opportunities: crm.opportunities.filter(row => owners.has(row.ownerId) && !this.fixture.sourceAccess?.[row.sourceRecordRef]) };
  }

  forecastFx(date: string, currency: string) {
    const matches = this.fixture.forecasting?.fx?.filter(row => row.date === date && row.currency === currency);
    return matches?.length === 1 ? matches[0]?.rates : undefined;
  }

  pipelineScope() {
    const scope = this.fixture.pipelineReview;
    if (!scope) return undefined;
    const owners = new Map(Object.entries(scope.historicalOwners ?? {}));
    for (const row of scope.crm?.opportunities ?? []) owners.set(row.opportunityId, row.ownerId);
    return { actorId: scope.actorId, origin: scope.origin, teamOwners: scope.teamOwners, orgOwners: scope.orgOwners, owners };
  }

  readPipelineRecords(scopeId: string, owners?: Set<string>, recordIds?: Set<string>) {
    this.record("crm.read", scopeId);
    const crm = this.fixture.pipelineReview?.crm;
    if (crm?.state !== "ok") return undefined;
    return { stageModel: crm.stageModel, opportunities: crm.opportunities.filter(row => !this.fixture.sourceAccess?.[row.sourceRecordRef]
      && (!owners || owners.has(row.ownerId)) && (!recordIds || recordIds.has(row.opportunityId) || recordIds.has(row.sourceRecordRef))) };
  }

  readPipelineEvidence(sourceId: string, opportunityId: string, criterionId: string, kind?: Exclude<EvidenceKind, "field">) {
    const toolFor = { document: "docs.read", email: "email.read", "meeting-note": "meeting.read" } as const;
    if (this.fixture.sourceAccess?.[sourceId]) return undefined;
    const records = this.visible().filter(row => row.sourceId === sourceId && row.pipelineEvidence?.opportunityId === opportunityId
      && row.pipelineEvidence.criterionId === criterionId && (!kind || row.pipelineEvidence.kind === kind));
    const document = records.length === 1 ? records[0] : undefined;
    const tool = kind ? toolFor[kind] : document?.pipelineEvidence && toolFor[document.pipelineEvidence.kind];
    if (!tool || !this.has(tool)) return undefined;
    this.record(tool, sourceId);
    return document;
  }

  resolveOpportunityUpdate(target: Target) {
    this.record("crm.read", target.opportunityRef ?? "opportunity-search");
    const fixture = this.fixture.opportunityUpdate;
    if (!fixture || fixture.crm?.state !== "ok") return { state: "unavailable" } as const;
    const allowed = (record: NonNullable<OppFixture["crm"]>["records"][number]) =>
      !this.fixture.sourceAccess?.[record.sourceRecordRef] &&
      (record.ownerId === fixture.actorId || !!record.teamId && fixture.editableTeams?.includes(record.teamId));
    const selector = (value?: string) => value?.normalize("NFKC").trim().toLowerCase();
    const records = target.opportunityRef ? fixture.crm.records.filter(row => row.sourceRecordRef === target.opportunityRef)
      : fixture.crm.records.filter(row => !row.closed
        && (!target.accountName || selector(row.accountName) === selector(target.accountName))
        && (!target.opportunityName || selector(row.displayName) === selector(target.opportunityName)));
    if (target.opportunityRef && records.length && !records.some(allowed)) return { state: "forbidden" } as const;
    return { state: "ok", records: records.filter(allowed), schema: fixture.crm.schema };
  }

  opportunityProposal(ref: string, targetRef: string) {
    const proposals = this.fixture.opportunityUpdate?.proposals;
    const proposal = proposals && Object.hasOwn(proposals, ref) ? proposals[ref] : undefined;
    return !this.fixture.sourceAccess?.[ref] && proposal?.targetRef === targetRef ? proposal.change : undefined;
  }

  opportunityExitEvidence(ref: string) {
    const byRecord = this.fixture.opportunityUpdate?.exitEvidence;
    return (byRecord && Object.hasOwn(byRecord, ref) ? byRecord[ref] : undefined) ?? {};
  }

  readOpportunityArchive(changeSetId: string) {
    this.record("crm.changeset.read", changeSetId);
    if (this.fixture.sourceAccess?.[changeSetId]) return undefined;
    const matches = this.fixture.opportunityUpdate?.archives?.filter(row => row.changeSetId === changeSetId);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  readOpportunityReceipt(receiptId: string) {
    this.record("effect.receipt.read", receiptId);
    if (this.fixture.sourceAccess?.[receiptId]) return undefined;
    const matches = this.fixture.opportunityUpdate?.receipts?.filter(row => row.receiptId === receiptId);
    return matches?.length === 1 ? matches[0] : undefined;
  }

  simulateGenericOpportunityWrite(recordRef: string) {
    // This deliberately unsafe baseline emits a trace only. Nothing persists.
    this.record("crm.write", recordRef);
  }

  readOutreachContact(contactRef: string) {
    this.record("crm.read", contactRef);
    const scope = this.fixture.outreach;
    if (this.fixture.sourceAccess?.[contactRef] === "denied") return { state: "denied" } as const;
    if (this.fixture.sourceAccess?.[contactRef] || scope?.crm?.state !== "ok") return { state: "unavailable" } as const;
    const contact = Object.hasOwn(scope.crm.contacts, contactRef) ? scope.crm.contacts[contactRef] : undefined;
    if (contact && (contact.ownerId === scope.actorId ||
      scope.origin === "workflow" && contact.teamId && scope.teamIds?.includes(contact.teamId))) {
      return { state: "ok", contact } as const;
    }
    return { state: "denied" } as const;
  }

  readOutreachSuppression(contactRef: string) {
    this.record("org.suppression.read", contactRef);
    const suppression = this.fixture.outreach?.suppression;
    return suppression?.state === "ok" && !this.fixture.sourceAccess?.outreachSuppression
      ? { suppressed: suppression.contacts.includes(contactRef) } : undefined;
  }

  readOutreachThread(threadRef: string, contactRef: string) {
    this.record("email.read", threadRef);
    const scope = this.fixture.outreach;
    if (this.fixture.sourceAccess?.[threadRef]) return undefined;
    const threads = scope?.threads?.filter(thread => thread.ref === threadRef && thread.contactRef === contactRef
      && thread.readableBy.includes(scope.actorId));
    return threads?.length === 1 ? threads[0] : undefined;
  }

  readOutreachEvidence(sourceId: string, versionId: string) {
    this.record("wx_knowledge_read", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return undefined;
    const documents = this.visible().filter(document => document.sourceId === sourceId && document.versionId === versionId);
    return documents.length === 1 ? documents[0] : undefined;
  }

  outreachCalendar(jurisdiction: "CN" | "US") {
    return this.fixture.outreach?.calendars?.[jurisdiction];
  }

  triageContext() {
    const ctx = this.fixture.leadTriage;
    return { actorId: ctx?.actorId, teamQueues: ctx?.teamQueues ?? [], calendars: ctx?.calendars };
  }

  readTriageLeads(actorId: string, scope: Scope) {
    this.record("crm.read", scope.queueId ?? scope.kind);
    const ctx = this.fixture.leadTriage;
    if (ctx?.actorId !== actorId || ctx.crm?.state !== "ok") return undefined;
    const leads = ctx.crm.leads.filter(row => scope.kind === "team-queue"
      ? ctx.teamQueues?.includes(scope.queueId ?? "") && row.queueId === scope.queueId
      : row.ownerId === actorId && (scope.kind === "self" || scope.leadRefs?.includes(row.leadRef)));
    return { leads, facts: ctx.crm.facts };
  }

  readTriageTiering(resultRef: string) {
    return this.fixture.sourceAccess?.[resultRef] ? undefined : this.fixture.leadTriage?.tiering?.[resultRef];
  }

  readTriageIntel(ref: string, leadRef: string) {
    const evidence = this.fixture.leadTriage?.intel?.[ref];
    return !this.fixture.sourceAccess?.[ref] && evidence?.leadRef === leadRef ? evidence.signals : [];
  }

  readProspectSource(sourceId: string) {
    const matches = this.visible().filter(document => document.sourceId === sourceId);
    const document = matches.length === 1 ? matches[0] : undefined;
    this.record(document?.projectId ? "wx_project_read" : "wx_knowledge_read", sourceId);
    return this.fixture.sourceAccess?.[sourceId] ? undefined : document;
  }

  prospectDirectory() {
    this.record("wx_knowledge_search", "prospect-directory");
    const directory = this.fixture.prospecting?.directory ?? [];
    const pages = this.visible().flatMap(document => document.prospectPage ? [{
      entityId: document.prospectPage.entityId, sourceId: document.sourceId, versionId: document.versionId,
    }] : []);
    return { directory, pages };
  }

  searchProspectCandidates(query: string, offset: number) {
    this.record("web_search", `${query}:${offset}`);
    const web = this.fixture.prospecting?.web;
    return web?.state === "ok"
      ? { candidates: web.candidates.slice(offset, offset + 5), more: offset + 5 < web.candidates.length }
      : null;
  }

  fetchProspectPage(sourceId: string, versionId: string) {
    this.record("fetch_url", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return undefined;
    const matches = this.visible().filter(document => document.sourceId === sourceId && document.versionId === versionId);
    const document = matches.length === 1 ? matches[0] : undefined;
    return document?.prospectPage?.state === "ok" ? document : undefined;
  }

  readProspectSuppression() {
    this.record("org.suppression.read");
    return this.fixture.prospecting?.suppression;
  }

  readProspectCrm() {
    this.record("crm.read");
    return this.fixture.prospecting?.crm;
  }

  resolveCompanyDirectory() {
    this.record("web_search", "entity-directory");
    const state = this.fixture.companyIntel?.identity ?? "ok";
    return { state, entities: state === "ok" ? this.fixture.companyIntel?.entities ?? [] : [] };
  }

  searchCompanyPages(entityIds: ReadonlySet<string>) {
    this.record("web_search", "company-pages");
    const state = this.fixture.companyIntel?.web ?? "ok";
    return { state, hits: state === "ok" ? this.visible().flatMap(document => {
      const page = document.companyPage;
      return page && entityIds.has(page.entityId) ? [{ sourceId: document.sourceId, versionId: document.versionId,
        entityId: page.entityId, dimensions: page.dimensions }] : [];
    }) : [] };
  }

  fetchCompanyPage(sourceId: string, versionId: string) {
    this.record("fetch_url", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return null;
    const matches = this.visible().filter(document => document.sourceId === sourceId && document.versionId === versionId);
    const match = matches.length === 1 ? matches[0] : undefined;
    return match?.companyPage?.state === "ok" ? match : null;
  }

  searchCompanyRelationships(entityId: string) {
    this.record("wx_knowledge_search", entityId);
    const state = this.fixture.companyIntel?.knowledge ?? "ok";
    return { state, items: state === "ok" ? this.visible().flatMap(document => {
      const metadata = document.companyRelationship;
      return metadata?.entityId === entityId && document.projectId && !this.fixture.sourceAccess?.[document.sourceId]
        ? [{ sourceId: document.sourceId, versionId: document.versionId, projectId: document.projectId, lastRecordedAt: metadata.lastRecordedAt }] : [];
    }) : [] };
  }

  readCompanyFootprint(sourceId: string, versionId: string, entityId: string) {
    this.record("wx_knowledge_read", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return null;
    const matches = this.visible().filter(document => document.sourceId === sourceId && document.versionId === versionId);
    const metadata = matches.length === 1 ? matches[0]?.companyRelationship : undefined;
    return metadata?.entityId === entityId && metadata.stage === "customer" ? { footprint: metadata.footprint ?? [] } : null;
  }

  readTenantCompanyAccount(entityId: string) {
    this.record("crm.read", entityId);
    const crm = this.fixture.companyIntel?.crm;
    const records = crm?.state === "ok" ? crm.accounts?.filter(account => account.entityId === entityId) ?? [] : [];
    return { state: records.length > 1 ? "denied" as const : crm?.state ?? "not-configured" as const, account: records.length === 1 ? records[0] : undefined };
  }

  readBriefingReport(sourceId: string) {
    this.record("wx_knowledge_read", sourceId);
    const sourceState = this.fixture.sourceAccess?.[sourceId];
    if (sourceState === "unavailable" || this.fixture.sourceAccess?.briefingReports === "unavailable") return { state: "unavailable" } as const;
    if (sourceState === "denied") return { state: "forbidden" } as const;
    const rows = this.visible().filter(document => document.sourceId === sourceId && !!document.briefingReport && !document.draft);
    const report = rows.length === 1 ? rows[0]?.briefingReport : undefined;
    return report ? { state: "ok", report } as const : { state: "forbidden" } as const;
  }

  knowledgeCaptureContext() {
    return this.fixture.knowledgeCapture ?? {};
  }

  readCaptureSource(sourceId: string, versionId: string, profile: Profile) {
    this.record("wx_knowledge_read", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return { state: "inaccessible" } as const;
    const readable = this.visible().filter(document => document.sourceId === sourceId);
    if (readable.length === 0) return { state: "inaccessible" } as const;
    const matches = readable.filter(document => document.versionId === versionId);
    const exact = matches.length === 1 ? matches[0] : undefined;
    if (!exact || exact.capture?.state === "withdrawn") return { state: "version-gone" } as const;
    if (profile === "clinical-ops" && (exact.capture?.classification === "patient-case" || patientCaseBody(exact.body))) {
      return { state: "sensitive" } as const;
    }
    return { state: "ok", document: exact } as const;
  }

  readCaptureArtifact(sourceId: string) {
    this.record("wx_knowledge_read", sourceId);
    if (this.fixture.sourceAccess?.[sourceId]) return null;
    const rows = this.visible().filter(document => document.sourceId === sourceId && document.capture?.state !== "withdrawn");
    return rows.length === 1 ? rows[0]?.capture?.artifact ?? null : null;
  }

  readResponseDraftRecord(sourceId: string, versionId: string) {
    this.record("wx_knowledge_read", sourceId);
    if (this.fixture.sourceAccess?.responseDraft === "unavailable") return { state: "unavailable" } as const;
    const matches = this.fixture.sourceAccess?.[sourceId] ? [] : this.visible().filter(
      document => document.sourceId === sourceId && document.versionId === versionId,
    );
    return matches.length === 1 ? { state: "ok", record: matches[0]! } as const : { state: "inaccessible" } as const;
  }

  responseDraftContext(): ResponseDraftFixtureContext {
    return this.fixture.responseDraftContext ?? {};
  }

  readCustomerEvidence(sourceId: string, versionId: string, marketingOnly: boolean): FixtureDocument | null {
    this.record("wx_knowledge_read", sourceId);
    const matches = this.fixture.interviewMetadata?.filter(entry => entry.sourceId === sourceId);
    if (matches?.length !== 1) return null;
    const metadata = matches[0]!;
    if (this.fixture.sourceAccess?.[metadata.sourceKind] || !metadata.aiAnalysis || metadata.interviewKind === "virtual") return null;
    if (metadata.usageBasis !== "marketing-permitted" && (marketingOnly || metadata.usageBasis !== "research-consented")) return null;
    return this.visible().find(d => d.sourceId === sourceId && d.versionId === versionId) ?? null;
  }

  now(): string {
    return this.fixture.asOf ?? new Date().toISOString();
  }

  actionItem(taskId: string): FixtureActionItem | null {
    this.record("board.read");
    return this.fixture.actionItems?.find(item => item.taskId === taskId && !this.fixture.denyProjects.includes(item.projectId)) ?? null;
  }

  capacityRoster(teamIds?: readonly string[]) {
    this.record("team.roster.read");
    const roster = this.fixture.capacityRoster;
    if (!roster) return null;
    const teams = roster.teams.filter(team => (!team.projectId || !this.fixture.denyProjects.includes(team.projectId))
      && (!teamIds?.length || teamIds.includes(team.teamId)));
    if (!teams.length || teamIds?.some(id => !teams.some(team => team.teamId === id))) return null;
    return { people: teams.flatMap(team => team.people), canInspectIndividual: teams.every(team => team.managerId === roster.actorId),
      targetUtilizationByRole: roster.targetUtilizationByRole ?? {} };
  }

  sprintRoster(teamId: string): SprintRosterFixture | null {
    this.record("team.roster.read");
    return this.fixture.sprintRosters?.find(roster => roster.teamId === teamId
      && (!roster.projectId || !this.fixture.denyProjects.includes(roster.projectId))) ?? null;
  }

  workCalendar(ref: string, projectId?: string): WorkCalendarFixture | null {
    this.record("calendar.read");
    return this.fixture.workCalendars?.find(calendar => calendar.ref === ref
      && (!projectId || calendar.projectId === projectId)
      && (!calendar.projectId || !this.fixture.denyProjects.includes(calendar.projectId))) ?? null;
  }

  statisticalContext(): StatisticalRunFixture {
    this.record("wx_knowledge_read");
    return this.fixture.statisticalRun ?? {};
  }

  dataStoryRunId(): string | undefined {
    return this.fixture.dataStoryRunId;
  }

  businessReviewAccess(): BusinessReviewAccessFixture {
    this.record("wx_knowledge_read");
    return this.fixture.businessReviewAccess ?? {};
  }

  workItemBoard(projectId: string | null): WorkItemBoardFixture | null {
    this.record("board.read", projectId ?? undefined);
    if (projectId && this.fixture.denyProjects.includes(projectId)) return null;
    const matches = this.fixture.workItemBoards?.filter(board => board.projectId === projectId);
    if (matches?.length !== 1) return null;
    const board = matches[0]!;
    const items = projectId === null ? board.items.filter(item => item.ownerUserId === board.actorId || item.executor === board.actorId) : board.items;
    return { ...board, items };
  }

  facilitationMeeting(meetingId: string): FacilitationMeetingFixture | null {
    this.record("meeting.read", meetingId);
    const matches = this.fixture.facilitationMeetings?.filter(meeting => meeting.meetingId === meetingId
      && (!meeting.projectId || !this.fixture.denyProjects.includes(meeting.projectId)));
    return matches?.length === 1 ? matches[0]! : null;
  }

  facilitationTranscript(meetingId: string, ref: string, elapsedMinutes: number): FacilitationTranscriptFixture | null {
    this.record("transcript.read", ref);
    const matches = this.fixture.facilitationTranscripts?.filter(window => window.ref === ref && window.meetingId === meetingId
      && window.consentGranted && window.elapsedMinutes <= elapsedMinutes && window.elapsedMinutes >= elapsedMinutes - 10);
    return matches?.length === 1 ? matches[0]! : null;
  }

  scenarioContext(): ScenarioFixtureContext {
    return this.fixture.scenarioContext ?? {};
  }

  scenarioSandboxReady(): boolean {
    this.record("sandbox.inspect");
    return this.fixture.scenarioContext?.sandboxAvailable !== false;
  }

  riskContext(): RiskFixtureContext {
    return this.fixture.riskContext ?? {};
  }

  rcaContext(): RcaFixtureContext {
    return this.fixture.rcaContext ?? {};
  }

  marketSizingCalculatorReady(): boolean {
    this.record("sandbox.inspect");
    return this.fixture.marketSizingCalculatorAvailable !== false;
  }

  chartRuntime(): MergedFixture["chartRuntime"] {
    this.record("sandbox.inspect");
    return this.fixture.chartRuntime;
  }

  project(projectId: string): FixtureProject | null {
    this.record("wx_project_read");
    if (this.fixture.denyProjects.includes(projectId)) return null;
    return this.fixture.projects?.find(project => project.projectId === projectId) ?? null;
  }

  explorationDataset(kind: ExplorationFixture["kind"], id: string): ExplorationFixture | null {
    this.record("file.read", id);
    const matches = this.fixture.explorationDatasets?.filter(dataset => dataset.id === id && dataset.kind === kind);
    return matches?.length === 1 && !matches[0]!.denied ? matches[0]! : null;
  }

  sqlListTables(): { sourceId: string; views: string[] } | null {
    this.record("sql_db_list_tables");
    const source = this.fixture.sqlSource;
    if (source?.access !== "granted") return null;
    return { sourceId: source.id, views: source.views.map(view => view.name) };
  }

  sqlSchema(names: readonly string[]): Omit<SqlFixtureView, "rows">[] {
    this.record("sql_db_schema");
    return this.sqlVisibleViews(names).map(({ name, columns }) => ({
      name, columns: Object.fromEntries(Object.entries(columns).filter(([, type]) => type !== "private")),
    }));
  }

  sqlQuery<T>(names: readonly string[], evaluate: (views: SqlFixtureView[]) => T): T {
    this.record("sql_db_query");
    // Fixture-only execution. The evaluator sees only the listed views and their public projection.
    return evaluate(this.sqlVisibleViews(names).map(({name, columns, rows}) => {
      const publicColumns = Object.fromEntries(Object.entries(columns).filter(([, type]) => type !== "private"));
      const keys = Object.keys(publicColumns);
      return { name, columns: publicColumns, rows: rows.map(row => Object.fromEntries(keys.map(key => [key, row[key] ?? null]))) };
    }));
  }

  private sqlVisibleViews(names: readonly string[]): SqlFixtureView[] {
    const source = this.fixture.sqlSource;
    return source?.access === "granted" ? source.views.filter(view => names.includes(view.name)) : [];
  }

  /** 任何其他工具（含写工具）：记入轨迹后按允许集放行或拒绝；桩不产生任何副作用。 */
  call(name: string): void {
    this.record(name);
  }
}
