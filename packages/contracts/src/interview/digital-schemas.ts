/**
 * Digital interview and quick digital interview schemas for the interview contract.
 */
import { z } from "zod";
import { DigitalInterviewStatus, InterviewScope } from "./schemas";

/** 数字专家访谈草稿的用户输入。trim 在契约边界完成，存储层不保存空白噪声。 */
export const DigitalInterviewDraftInput = z.object({
  name: z.string().trim().min(1),
  tags: z.array(z.string().trim().min(1)),
}).strict();

export const validateUniqueExpertIds = (expertIds: readonly string[], context: z.RefinementCtx) => {
  if (new Set(expertIds).size !== expertIds.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "expertIds must be unique" });
  }
};

const DigitalInterviewExpertIds = z.array(z.string().min(1)).superRefine(validateUniqueExpertIds);

/** 已确认的基础访谈数据；创建时主题为空，直到显式确认主题。 */
export const DigitalInterview = DigitalInterviewDraftInput.extend({
  tags: z.array(z.string().trim().min(1)),
  interviewId: z.string().min(1),
  topic: z.string().trim().min(1).nullable(),
  status: DigitalInterviewStatus,
  sourceQuickInterviewId: z.string().nullable(),
  selectedExpertIds: DigitalInterviewExpertIds,
  reportId: z.string().nullable(),
  version: z.number().int().positive(),
}).strict();

/** 历史访谈卡片。主操作是八态工作流的服务端投影，前端不得自行猜测。 */
export const DigitalInterviewPrimaryAction = z.enum([
  "confirm_topic", "confirm_experts", "confirm_questions", "continue_runs",
  "generate_report", "view_report", "retry",
]);

/** 当前步骤与主操作同源，领域投影不得另抄一份字符串联合。 */
export const DigitalInterviewStep = z.enum(["topic", "experts", "questions", "runs", "report"]);

/** Durable, user-visible Markdown generated at each workbench stage. */
export const DigitalInterviewArtifactStep = z.enum(["intake", "analysis", "experts", "outline", "runs", "report"]);
export const DigitalInterviewArtifactFailure = z.object({ code: z.string().min(1), retryable: z.boolean() }).strict();
export const DigitalInterviewArtifact = z.object({
  artifactId: z.string().min(1), step: DigitalInterviewArtifactStep, title: z.string().trim().min(1), markdown: z.string(),
  version: z.number().int().positive(), status: z.enum(["draft", "confirmed", "generating", "failed", "completed"]),
  generatedAt: z.string().datetime().nullable(), failure: DigitalInterviewArtifactFailure.nullable(),
  evidenceMode: z.enum(["simulated", "participant", "mixed"]),
}).strict().superRefine((artifact, context) => {
  if (["confirmed", "completed"].includes(artifact.status) && !artifact.markdown.trim()) context.addIssue({ code: z.ZodIssueCode.custom, path: ["markdown"], message: "confirmed artifacts require markdown" });
  if (artifact.status === "failed" && !artifact.failure) context.addIssue({ code: z.ZodIssueCode.custom, path: ["failure"], message: "failed artifacts require failure metadata" });
});
const DigitalInterviewArtifacts = z.array(DigitalInterviewArtifact).superRefine((artifacts, context) => {
  const identities = new Set<string>();
  artifacts.forEach((artifact, index) => { const identity = `${artifact.step}:${artifact.version}`; if (identities.has(identity)) context.addIssue({ code: z.ZodIssueCode.custom, path: [index], message: "artifact step/version must be unique" }); identities.add(identity); });
});

export const DigitalInterviewLearningGoal = z.object({
  goalId: z.string().trim().min(1),
  statement: z.string().trim().min(1),
}).strict();

const validateUniqueLearningGoals = (
  goals: readonly z.infer<typeof DigitalInterviewLearningGoal>[],
  context: z.RefinementCtx,
) => {
  const seen = new Set<string>();
  goals.forEach((goal, index) => {
    if (seen.has(goal.goalId)) context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [index, "goalId"],
      message: "goalId must be unique",
    });
    seen.add(goal.goalId);
  });
};

export const DigitalInterviewResearchBrief = z.object({
  decision: z.string().trim().min(1),
  learningGoals: z.array(DigitalInterviewLearningGoal).min(1).max(5)
    .superRefine(validateUniqueLearningGoals),
  targetRoles: z.array(z.string().trim().min(1)).min(1),
  outOfScope: z.array(z.string().trim().min(1)),
  successCriteria: z.array(z.string().trim().min(1)).min(1),
}).strict();

export const DigitalInterviewQuestionSection = z.enum(["warmup", "core", "counterexample", "closing"]);

export const DigitalInterviewModeratorPolicy = z.object({
  probingDepth: z.enum(["light", "balanced", "deep"]),
  clarifyAmbiguity: z.boolean(),
  seekCounterexamples: z.boolean(),
  redirectOffTopic: z.boolean(),
  stopWhenGoalSatisfied: z.boolean(),
  maxFollowUpsPerQuestion: z.number().int().min(0).max(10),
}).strict();

/** 已确认的问题属于本场当前已确认的专家快照。 */
export const DigitalInterviewQuestion = z.object({
  questionId: z.string().min(1),
  expertId: z.string().min(1),
  order: z.number().int().positive(),
  text: z.string().trim().min(1),
  purpose: z.string().trim().min(1),
  section: DigitalInterviewQuestionSection,
  goalIds: z.array(z.string().trim().min(1)).refine(
    (goalIds) => new Set(goalIds).size === goalIds.length,
    "goalIds must be unique",
  ),
}).strict();

export const DigitalInterviewQuestionQualityCode = z.enum([
  "LEADING_WORDING", "DOUBLE_BARRELLED", "YES_NO_ONLY", "MISSING_EXPERIENCE_ANCHOR",
  "MISSING_COUNTEREXAMPLE", "DUPLICATE_INTENT", "GOAL_NOT_COVERED", "EXPERT_MISMATCH",
]);

export const DigitalInterviewQuestionQualityFinding = z.object({
  code: DigitalInterviewQuestionQualityCode,
  severity: z.enum(["warning", "blocking"]),
  questionId: z.string().min(1).nullable(),
  goalIds: z.array(z.string().min(1)),
  message: z.string().trim().min(1),
  suggestedRewrite: z.string().trim().min(1).nullable(),
}).strict();

export const DigitalInterviewCoverageCell = z.object({
  goalId: z.string().min(1),
  expertId: z.string().min(1),
  answerCount: z.number().int().nonnegative(),
  findingCount: z.number().int().nonnegative(),
  counterexampleCount: z.number().int().nonnegative(),
  runStatus: z.enum(["not_started", "running", "completed", "failed"]),
  status: z.enum(["supported", "single_perspective", "contradicted", "missing"]),
}).strict();

const DigitalInterviewQualityIssue = z.object({
  code: z.string().trim().min(1),
  severity: z.enum(["warning", "blocking"]),
  message: z.string().trim().min(1),
  objectId: z.string().min(1).nullable(),
}).strict();

export const DigitalInterviewReadinessAssessment = z.object({
  status: z.enum(["ready", "warning", "blocking"]),
  ruleVersion: z.string().min(1),
  evaluatedAt: z.string().datetime(),
  issues: z.array(DigitalInterviewQualityIssue),
  estimatedMinutes: z.object({ min: z.number().nonnegative(), max: z.number().nonnegative() }).strict(),
}).strict();

export const DigitalInterviewReadinessDecision = z.object({
  decisionId: z.string().min(1),
  revisionId: z.string().min(1),
  assessmentRuleVersion: z.string().min(1),
  status: z.enum(["ready", "warning_accepted"]),
  rationale: z.string().trim().min(10).max(300).nullable(),
  decidedBy: z.string().min(1),
  decidedAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  if (value.status === "warning_accepted" && value.rationale === null) context.addIssue({
    code: z.ZodIssueCode.custom,
    path: ["rationale"],
    message: "warning acceptance requires rationale",
  });
  if (value.status === "ready" && value.rationale !== null) context.addIssue({
    code: z.ZodIssueCode.custom,
    path: ["rationale"],
    message: "ready decision must not carry warning rationale",
  });
});

export const DigitalInterviewReportReview = z.object({
  reviewId: z.string().min(1),
  revisionId: z.string().min(1),
  reportId: z.string().min(1),
  status: z.enum(["pending", "approved", "changes_requested"]),
  note: z.string().trim().max(1000).nullable(),
  reviewedBy: z.string().min(1).nullable(),
  reviewedAt: z.string().datetime().nullable(),
}).strict();

export const DigitalInterviewQualityProjection = z.object({
  previewStatus: z.enum(["available", "unavailable"]),
  briefIssues: z.array(DigitalInterviewQualityIssue),
  expertCoverage: z.array(DigitalInterviewCoverageCell),
  questionFindings: z.array(DigitalInterviewQuestionQualityFinding),
  readiness: DigitalInterviewReadinessAssessment.nullable(),
  readinessDecision: DigitalInterviewReadinessDecision.nullable(),
  evidenceCoverage: z.array(DigitalInterviewCoverageCell),
}).strict();

export const DigitalInterviewRunAnswer = z.object({
  questionId: z.string().min(1),
  question: z.string().min(1),
  answer: z.string().min(1),
}).strict();

export const DigitalInterviewExpertRun = z.object({
  expertId: z.string().min(1),
  displayName: z.string().min(1),
  status: z.enum(["running", "completed", "failed"]),
  completedQuestions: z.number().int().nonnegative(),
  totalQuestions: z.number().int().nonnegative(),
  answers: z.array(DigitalInterviewRunAnswer),
  errorCode: z.string().min(1).nullable(),
  updatedAt: z.string().datetime(),
}).strict();

/** Study-level evidence boundary. It is the single truth for report language and approval. */
export const StudyEvidenceMode = z.enum(["simulated", "mixed", "participant"]);
export const DigitalInterviewEvidenceStatus = z.enum(["exploratory", "triangulated", "verified"]);
export const DigitalInterviewEvidenceRef = z.object({
  sourceKind: z.enum(["digital_expert", "participant"]),
  sourceAnswerId: z.string().min(1),
  expertId: z.string().min(1).nullable(),
  participantId: z.string().min(1).nullable(),
  questionId: z.string().min(1),
  revisionId: z.string().min(1),
}).strict();

/**
 * The one place that turns a legacy finding (persisted before `evidenceRefs` existed) into
 * a source-bound reference. Both the schema default below and any repository read of an
 * older row must call this instead of each writing its own fallback shape, or a replayed
 * idempotency receipt and a normal repository read of the same report can disagree on
 * evidence lineage — see AGENTS.md's "same fact must not be declared in two places".
 */
export function synthesizeDigitalInterviewEvidenceRef(
  finding: { readonly sourceAnswerId: string; readonly expertId: string; readonly questionId: string },
  revisionId: string,
): z.infer<typeof DigitalInterviewEvidenceRef> {
  return {
    sourceKind: "digital_expert",
    sourceAnswerId: finding.sourceAnswerId,
    expertId: finding.expertId,
    participantId: null,
    questionId: finding.questionId,
    revisionId,
  };
}

export const DigitalInterviewReportEvidenceEligibility = z.object({
  eligibility: z.enum([
    "eligible",
    "blocked_missing_participant_evidence",
    "blocked_missing_counterexample",
    "blocked_unreviewed_quality_flag",
    "blocked_outdated_report",
  ]),
  message: z.string().min(1),
  action: z.string().min(1).nullable(),
}).strict();

/**
 * The one authoritative "no participant evidence yet" default. The SQL migration column
 * default is a separate, unavoidable literal (a `DEFAULT` clause can't reference TS), but
 * every application-code fallback — the domain eligibility deriver and the repository's
 * no-report-row fallback — must import this constant instead of retyping the wording, or
 * the three copies drift the way `AGENTS.md` warns identical facts do (packages/contracts
 * tests/interview-evidence-single-source.test.ts checks the migration literal against it).
 */
export const DEFAULT_DIGITAL_INTERVIEW_REPORT_EVIDENCE_ELIGIBILITY = {
  eligibility: "blocked_missing_participant_evidence" as const,
  message: "需要真实受访者证据后才能批准。",
  action: "添加并复核真实受访者回答",
};
const defaultDigitalInterviewReportEvidenceEligibility = DEFAULT_DIGITAL_INTERVIEW_REPORT_EVIDENCE_ELIGIBILITY;

/** 报告中的每条发现都必须能回到一位专家的一道问题及其原始回答。 */
export const DigitalInterviewReportFinding = z.object({
  findingId: z.string().min(1),
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  expertId: z.string().min(1),
  questionId: z.string().min(1),
  sourceAnswerId: z.string().min(1),
  goalIds: z.array(z.string().min(1)).refine(
    (goalIds) => new Set(goalIds).size === goalIds.length,
    "goalIds must be unique",
  ).default([]),
  exploratory: z.literal(true),
  evidenceStatus: DigitalInterviewEvidenceStatus.default("exploratory"),
  evidenceRefs: z.array(DigitalInterviewEvidenceRef).default([]),
  counterEvidenceCount: z.number().int().nonnegative().default(0),
}).strict();

export const DigitalInterviewReport = z.object({
  reportId: z.string().min(1),
  title: z.string().trim().min(1),
  executiveSummary: z.string().trim().min(1),
  markdown: z.string().trim().min(1),
  findings: z.array(DigitalInterviewReportFinding).min(1),
  generatedAt: z.string().datetime(),
}).strict();

/**
 * Durable projection of an in-flight report. It is intentionally part of the workflow
 * recovery view: a browser may disappear while the model keeps running, then reconnect
 * and continue from the last event that was committed before it disconnected.
 */
export const DigitalInterviewReportGeneration = z.object({
  reportId: z.string().min(1),
  requestId: z.string().min(1),
  status: z.enum(["running", "failed"]),
  title: z.string().trim().min(1).nullable(),
  executiveSummary: z.string().trim().min(1).nullable(),
  markdown: z.string(),
  findings: z.array(DigitalInterviewReportFinding),
  errorCode: z.string().min(1).nullable(),
  updatedAt: z.string().datetime(),
}).strict();

/** One durable NDJSON frame emitted while an exploratory report is generated. */
const DigitalReportMetaEvent = z.object({
  type: z.literal("meta"),
  title: z.string().trim().min(1),
  executiveSummary: z.string().trim().min(1),
}).strict();

const DigitalReportSectionEvent = z.object({
  type: z.literal("section"),
  markdown: z.string().trim().min(1),
}).strict();

const DigitalReportFindingEvent = z.object({
  type: z.literal("finding"),
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  expertId: z.string().trim().min(1),
  questionId: z.string().trim().min(1),
}).strict();

export const DigitalReportStreamEvent = z.discriminatedUnion("type", [
  DigitalReportMetaEvent,
  DigitalReportSectionEvent,
  DigitalReportFindingEvent,
]);
export type DigitalReportStreamEvent = z.infer<typeof DigitalReportStreamEvent>;

/**
 * Browser-facing report transport. A connection starts with one compact durable snapshot;
 * every later frame contains only newly appended report data. Stable interview inputs and
 * answers belong to DigitalInterviewWorkflowView and must never be repeated on this stream.
 */
const DigitalReportTransportSnapshot = DigitalInterviewReportGeneration.extend({
  type: z.literal("snapshot"),
  seq: z.literal(0),
}).strict();

const DigitalReportTransportMeta = DigitalReportMetaEvent.extend({
  seq: z.number().int().positive(),
}).strict();

const DigitalReportTransportSection = z.object({
  type: z.literal("section"),
  seq: z.number().int().positive(),
  // Keep the leading separator: the browser appends this byte-for-byte to persisted markdown.
  markdown: z.string().min(1),
}).strict();

const DigitalReportTransportFinding = z.object({
  type: z.literal("finding"),
  seq: z.number().int().positive(),
  finding: DigitalInterviewReportFinding,
}).strict();

const DigitalReportTransportComplete = z.object({
  type: z.literal("complete"),
  seq: z.number().int().positive(),
  reportId: z.string().min(1),
  version: z.number().int().positive(),
}).strict();

const DigitalReportTransportError = z.object({
  type: z.literal("error"),
  seq: z.number().int().positive(),
  reasonCode: z.string().min(1),
}).strict();

export const DigitalReportTransportEvent = z.discriminatedUnion("type", [
  DigitalReportTransportSnapshot,
  DigitalReportTransportMeta,
  DigitalReportTransportSection,
  DigitalReportTransportFinding,
  DigitalReportTransportComplete,
  DigitalReportTransportError,
]);
export type DigitalReportTransportEvent = z.infer<typeof DigitalReportTransportEvent>;

const validateUniqueDigitalInterviewQuestions = (
  questions: readonly z.infer<typeof DigitalInterviewQuestion>[],
  context: z.RefinementCtx,
) => {
  const questionIds = new Set<string>();
  const orders = new Set<number>();
  questions.forEach((question, index) => {
    if (questionIds.has(question.questionId)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [index, "questionId"], message: "questionId must be unique" });
    }
    if (orders.has(question.order)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [index, "order"], message: "order must be unique" });
    }
    questionIds.add(question.questionId);
    orders.add(question.order);
  });
};

const DigitalInterviewQuestionList = z.array(DigitalInterviewQuestion)
  .superRefine(validateUniqueDigitalInterviewQuestions);
export const DigitalInterviewQuestionConfirmation = z.array(DigitalInterviewQuestion).min(1)
  .superRefine((questions, context) => {
    validateUniqueDigitalInterviewQuestions(questions, context);
    questions.forEach((question, index) => {
      if (question.goalIds.length === 0) context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, "goalIds"],
        message: "confirmed question must cover at least one goal",
      });
    });
  });

/** 浏览器可直接消费的当前可见专家快照；它与专家目录复用同一个严格投影。 */
export const DigitalExpertCatalogRow = z.object({
  expertId: z.string().min(1),
  agentDefinitionId: z.string().min(1),
  agentVersion: z.string().min(1),
  initials: z.string().min(1),
  displayName: z.string().min(1),
  role: z.string().min(1),
  domains: z.array(z.string().min(1)).min(1),
  category: z.string().min(1),
  bio: z.string().min(1),
  location: z.string().min(1),
  typicalAdvice: z.string().min(1),
  age: z.number().int().nonnegative(),
  occupation: z.string().min(1),
  goals: z.array(z.string().min(1)),
  interests: z.array(z.string().min(1)),
  painPoints: z.array(z.string().min(1)),
  motivations: z.array(z.string().min(1)),
  influences: z.array(z.string().min(1)),
  personalityTraits: z.object({
    introvertExtrovert: z.number().int().min(1).max(10),
    analyticalCreative: z.number().int().min(1).max(10),
    busyTimeRich: z.number().int().min(1).max(10),
  }).strict(),
  serviceValue: z.string().min(1),
  materialContextPackId: z.string().min(1).nullable(),
  materialVersion: z.string().min(1).nullable(),
  materialBoundary: z.string().min(1),
  exploratory: z.literal(true),
}).strict().superRefine((value, context) => {
  if ((value.materialContextPackId === null) !== (value.materialVersion === null)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["materialVersion"],
      message: "materialContextPackId and materialVersion must both be null or both be present",
    });
  }
});

export const DigitalInterviewSkillDraftContext = z.discriminatedUnion("step", [
  z.object({ step: z.literal("topic"), topic: z.string().trim().min(1) }).strict(),
  z.object({
    step: z.literal("experts"),
    expertIds: DigitalInterviewExpertIds,
    availableExperts: z.array(z.object({
      expertId: z.string().min(1),
      displayName: z.string().min(1),
      role: z.string().min(1),
    }).strict()).optional(),
  }).strict(),
  z.object({ step: z.literal("questions"), questions: DigitalInterviewQuestionList }).strict(),
  z.object({ step: z.literal("runs"), instruction: z.string().trim().min(1) }).strict(),
  z.object({ step: z.literal("report"), instruction: z.string().trim().min(1) }).strict(),
]);

export const DigitalInterviewSkillPatch = z.union([
  z.object({ topic: z.string().trim().min(1) }).strict(),
  z.object({ expertIds: DigitalInterviewExpertIds }).strict(),
  z.object({ questions: DigitalInterviewQuestionList }).strict(),
  z.object({ instruction: z.string().trim().min(1) }).strict(),
]);

/** Skill 线程的持久消息。业务正文不进入 LangGraph checkpoint。 */
export const DigitalInterviewSkillMessage = z.object({
  messageId: z.string().min(1),
  skillThreadId: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  text: z.string().trim().min(1),
  createdAt: z.string().datetime(),
}).strict();

/** Skill 只能提出草稿 patch；确认步骤才会把内容写进工作流版本。 */
const DigitalInterviewSkillProposalBase = z.object({
  proposalId: z.string().min(1),
  sourceMessageId: z.string().min(1),
  targetStep: DigitalInterviewStep,
  baseRevisionId: z.string().min(1),
  patch: DigitalInterviewSkillPatch,
  createdAt: z.string().datetime(),
});

/** 每一生命周期状态都携带明确的审计时间/确认版本，避免把草稿误报为已确认数据。 */
export const DigitalInterviewSkillProposal = z.discriminatedUnion("status", [
  DigitalInterviewSkillProposalBase.extend({
    status: z.literal("proposed"),
    appliedAt: z.null(),
    rejectedAt: z.null(),
    committedVersionId: z.null(),
  }).strict(),
  DigitalInterviewSkillProposalBase.extend({
    status: z.literal("applied_to_draft"),
    appliedAt: z.string().datetime(),
    rejectedAt: z.null(),
    committedVersionId: z.null(),
  }).strict(),
  DigitalInterviewSkillProposalBase.extend({
    status: z.literal("rejected"),
    appliedAt: z.null(),
    rejectedAt: z.string().datetime(),
    committedVersionId: z.null(),
  }).strict(),
  DigitalInterviewSkillProposalBase.extend({
    status: z.literal("committed"),
    appliedAt: z.string().datetime(),
    rejectedAt: z.null(),
    committedVersionId: z.string().min(1),
  }).strict(),
  DigitalInterviewSkillProposalBase.extend({
    status: z.literal("stale"),
    appliedAt: z.null(),
    rejectedAt: z.null(),
    committedVersionId: z.null(),
  }).strict(),
]);

/**
 * F04 的唯一恢复读模型。确认操作和所有持久 Skill 写都返回完整视图，因此浏览器不会从
 * localStorage 或未确认的 dirty buffer 推断状态。
 */
export const DigitalInterviewWorkflowView = DigitalInterview.extend({
  scope: InterviewScope,
  currentStep: DigitalInterviewStep,
  revisionId: z.string().min(1),
  topicVersionId: z.string().min(1).nullable(),
  expertSnapshotVersionId: z.string().min(1).nullable(),
  questionVersionId: z.string().min(1).nullable(),
  expertCandidates: z.array(DigitalExpertCatalogRow),
  questions: DigitalInterviewQuestionList,
  questionCandidates: DigitalInterviewQuestionList,
  expertRuns: z.array(DigitalInterviewExpertRun),
  report: DigitalInterviewReport.nullable().optional(),
  reportGeneration: DigitalInterviewReportGeneration.nullable().optional(),
  studyEvidenceMode: StudyEvidenceMode.default("simulated"),
  reportEvidenceEligibility: DigitalInterviewReportEvidenceEligibility.default(defaultDigitalInterviewReportEvidenceEligibility),
  skillThreadId: z.string().min(1),
  skillMessages: z.array(DigitalInterviewSkillMessage),
  skillProposals: z.array(DigitalInterviewSkillProposal),
  researchBrief: DigitalInterviewResearchBrief.nullable().default(null),
  moderatorPolicy: DigitalInterviewModeratorPolicy.nullable().default(null),
  quality: DigitalInterviewQualityProjection.default({
    previewStatus: "unavailable",
    briefIssues: [],
    expertCoverage: [],
    questionFindings: [],
    readiness: null,
    readinessDecision: null,
    evidenceCoverage: [],
  }),
  reportReview: DigitalInterviewReportReview.nullable().default(null),
  // Every workflow projection carries the Markdown artifact collection. Empty is the
  // explicit, recoverable state for a newly-created or pre-migration interview; an
  // omitted field would force clients to invent a second source of truth.
  artifacts: DigitalInterviewArtifacts.default([]),
}).strict();

/*
 * `skillProposals` is the sole proposal fact source. Consumers derive active proposals by filtering
 * `status === "applied_to_draft"` and `baseRevisionId === revisionId`; no duplicate active object list exists.
 */

export const DigitalInterviewHistoryRow = DigitalInterviewDraftInput.extend({
  tags: z.array(z.string().trim().min(1)),
  canManage: z.boolean().optional(),
  interviewId: z.string().min(1),
  topic: z.string().trim().min(1).nullable(),
  kind: z.enum(["quick", "batch"]),
  status: DigitalInterviewStatus,
  expertCount: z.number().int().nonnegative(),
  completedExpertCount: z.number().int().nonnegative(),
  primaryAction: DigitalInterviewPrimaryAction,
  updatedAt: z.string().datetime(),
  /** Canonical source navigation; absent for the retained legacy workflow. */
  sourceStep: DigitalInterviewArtifactStep.optional(),
}).strict();

export const QuickDigitalInterviewMessage = z.object({
  messageId: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1),
  exploratory: z.literal(true),
  sourcePointers: z.array(z.string().min(1)),
  createdAt: z.string().datetime(),
}).strict();

export const QuickDigitalInterview = z.object({
  interviewId: z.string().min(1),
  expert: DigitalExpertCatalogRow,
  messages: z.array(QuickDigitalInterviewMessage),
  version: z.number().int().positive(),
}).strict();

/** 快捷访谈转批量后冻结的原始问答素材；正文与来源指针不得在转换时改写。 */
export const DigitalInterviewSourceMaterial = z.object({
  sourceMessageId: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1),
  sourcePointers: z.array(z.string().min(1)),
}).strict();

export const ConvertedDigitalInterview = DigitalInterview.extend({
  sourceMaterials: z.array(DigitalInterviewSourceMaterial),
}).strict();
