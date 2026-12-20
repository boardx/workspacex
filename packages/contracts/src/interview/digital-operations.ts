/**
 * Digital interview and quick digital interview operations for the interview contract.
 */
import { z } from "zod";
import { DigitalInterviewStatus, InterviewScope } from "./schemas";
import {
  DigitalInterviewDraftInput,
  DigitalInterviewStep,
  DigitalInterviewResearchBrief,
  DigitalInterviewModeratorPolicy,
  DigitalInterviewQuestion,
  DigitalInterviewQuestionConfirmation,
  DigitalInterviewQualityProjection,
  DigitalExpertCatalogRow,
  DigitalInterviewSkillDraftContext,
  DigitalInterviewWorkflowView,
  DigitalInterviewHistoryRow,
  QuickDigitalInterview,
  ConvertedDigitalInterview,
  validateUniqueExpertIds,
} from "./digital-schemas";

export const digitalOperations = {
  /* ── Phase 04 · 数字专家访谈基础 ─────────────────────────────── */

  /** 只读取私有工作区里已确认的提纲，返回模拟提案，写回仍走工作区版本校验。 */
  simulateStudioAnswers: {
    method: "POST", path: "/interviews/digital/:interviewId/studio/simulate",
    in: z.object({
      interviewId: z.string().min(1),
      expectedVersion: z.number().int().positive(),
      member: z.number().int().nonnegative(),
      questionIds: z.array(z.string().min(1).max(128)).min(1).max(6),
      probe: z.string().trim().min(1).max(2000).optional(),
    }).strict(),
    out: z.object({
      items: z.array(z.object({
        questionId: z.string().min(1).max(128),
        answer: z.string().trim().min(1).max(6000),
      }).strict()).min(1).max(6),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "DIGITAL_INTERVIEW_INPUT_INVALID", "AI_GENERATION_UNAVAILABLE"] as const,
  },

  /** 保存草稿不触发专家生成；后续步骤必须由显式确认操作推进。 */
  createDigitalInterviewDraft: {
    method: "POST", path: "/interviews/digital",
    in: DigitalInterviewDraftInput.extend({
      scope: InterviewScope,
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["DIGITAL_INTERVIEW_INPUT_INVALID", "IDEMPOTENCY_KEY_REUSED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 刷新或重新进入页面时恢复同一状态和版本。 */
  getDigitalInterview: {
    method: "GET", path: "/interviews/digital/:interviewId",
    in: z.object({ interviewId: z.string() }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 主题只在显式确认时持久化，并推进到专家确认。 */
  confirmDigitalInterviewTopic: {
    method: "POST", path: "/interviews/digital/:interviewId/topic/confirm",
    in: z.object({
      interviewId: z.string().min(1),
      topic: z.string().trim().min(1),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DIGITAL_INTERVIEW_STEP_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 原子确认主题与结构化研究简报；新 Web 只使用此入口。 */
  confirmDigitalInterviewBrief: {
    method: "POST", path: "/interviews/digital/:interviewId/brief/confirm",
    in: z.object({
      interviewId: z.string().min(1),
      topic: z.string().trim().min(1),
      researchBrief: DigitalInterviewResearchBrief,
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "RESEARCH_BRIEF_REQUIRED", "DIGITAL_INTERVIEW_STEP_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 对当前草稿执行无副作用质量预览。 */
  previewDigitalInterviewQuality: {
    method: "POST", path: "/interviews/digital/:interviewId/quality/preview",
    in: z.object({
      interviewId: z.string().min(1),
      researchBrief: DigitalInterviewResearchBrief,
      expertIds: z.array(z.string().min(1)),
      questions: z.array(DigitalInterviewQuestion),
      moderatorPolicy: DigitalInterviewModeratorPolicy,
      expectedVersion: z.number().int().positive(),
    }).strict().superRefine((value, context) => {
      const validGoalIds = new Set(value.researchBrief.learningGoals.map((goal) => goal.goalId));
      value.questions.forEach((question, index) => question.goalIds.forEach((goalId) => {
        if (!validGoalIds.has(goalId)) context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["questions", index, "goalIds"],
          message: "goalId must belong to the current research brief",
        });
      }));
    }),
    out: DigitalInterviewQualityProjection,
    err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "QUALITY_PREVIEW_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 确认至少一名专家后，才允许生成并编辑该场的问题集合。 */
  confirmDigitalInterviewExperts: {
    method: "POST", path: "/interviews/digital/:interviewId/experts/confirm",
    in: z.object({
      interviewId: z.string().min(1),
      expertIds: z.array(z.string().min(1)).min(1).superRefine(validateUniqueExpertIds),
      addedExperts: z.array(DigitalExpertCatalogRow).default([]),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DIGITAL_INTERVIEW_STEP_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 每位已确认专家至少一题；确认后工作流才能进入运行阶段。 */
  confirmDigitalInterviewQuestions: {
    method: "POST", path: "/interviews/digital/:interviewId/questions/confirm",
    in: z.object({
      interviewId: z.string().min(1),
      questions: DigitalInterviewQuestionConfirmation,
      moderatorPolicy: DigitalInterviewModeratorPolicy,
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DIGITAL_INTERVIEW_STEP_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 保存当前评估版本对应的人工就绪决定。 */
  decideDigitalInterviewReadiness: {
    method: "POST", path: "/interviews/digital/:interviewId/readiness/decide",
    in: z.object({
      interviewId: z.string().min(1),
      assessmentRuleVersion: z.string().min(1),
      status: z.enum(["ready", "warning_accepted"]),
      rationale: z.string().trim().min(10).max(300).nullable(),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict().superRefine((value, context) => {
      if (value.status === "warning_accepted" && value.rationale === null) context.addIssue({
        code: z.ZodIssueCode.custom, path: ["rationale"], message: "warning acceptance requires rationale",
      });
      if (value.status === "ready" && value.rationale !== null) context.addIssue({
        code: z.ZodIssueCode.custom, path: ["rationale"], message: "ready decision must not carry rationale",
      });
    }),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "INTERVIEW_NOT_READY", "READINESS_RATIONALE_REQUIRED", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 所有专家运行终止后，由用户显式确认回答并生成可追溯报告。 */
  generateDigitalInterviewReport: {
    method: "POST", path: "/interviews/digital/:interviewId/report/generate",
    in: z.object({
      interviewId: z.string().min(1),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DIGITAL_REPORT_NOT_READY", "DIGITAL_REPORT_SOURCE_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 人工复核当前版本报告；批准动作仍受证据缺口门控。 */
  reviewDigitalInterviewReport: {
    method: "POST", path: "/interviews/digital/:interviewId/report/review",
    in: z.object({
      interviewId: z.string().min(1),
      reportId: z.string().min(1),
      status: z.enum(["approved", "changes_requested"]),
      note: z.string().trim().max(1000).nullable(),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "REPORT_REVIEW_BLOCKED", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 用户消息和由它生成的 proposal 立即持久化，并推进同一访谈 aggregate version。 */
  appendDigitalInterviewSkillMessage: {
    method: "POST", path: "/interviews/digital/:interviewId/skill/messages",
    in: z.object({
      interviewId: z.string().min(1),
      currentStep: DigitalInterviewStep,
      text: z.string().trim().min(1),
      draftContext: DigitalInterviewSkillDraftContext,
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict().superRefine((value, context) => {
      if (value.currentStep !== value.draftContext.step) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["draftContext", "step"],
          message: "draftContext.step must match currentStep",
        });
      }
    }),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 应用 proposal 只持久化其草稿状态，但仍推进同一访谈 aggregate version。 */
  applyDigitalInterviewSkillProposal: {
    method: "POST", path: "/interviews/digital/:interviewId/skill/proposals/:proposalId/apply",
    in: z.object({
      interviewId: z.string().min(1),
      proposalId: z.string().min(1),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DIGITAL_INTERVIEW_STEP_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** 拒绝 proposal 要保留生命周期审计，并推进同一访谈 aggregate version。 */
  rejectDigitalInterviewSkillProposal: {
    method: "POST", path: "/interviews/digital/:interviewId/skill/proposals/:proposalId/reject",
    in: z.object({
      interviewId: z.string().min(1),
      proposalId: z.string().min(1),
      expectedVersion: z.number().int().positive(),
      requestId: z.string().min(1),
    }).strict(),
    out: DigitalInterviewWorkflowView,
    err: ["NO_INTERVIEW_ACCESS", "DIGITAL_INTERVIEW_STEP_INVALID", "CONCURRENT_MODIFICATION", "IDEMPOTENCY_KEY_REUSED", "PERMISSION_REVOKED_MIDWAY", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** Creator-managed presentation metadata; leaves workflow version and revision intact. */
  updateDigitalInterviewMetadata: {
    method: "PATCH", path: "/interviews/digital/:interviewId/metadata",
    in: z.object({ interviewId: z.string().min(1), name: z.string().trim().min(1).max(200), tags: z.array(z.string().trim().min(1).max(80)).max(30) }).strict(),
    out: z.object({ interviewId: z.string(), name: z.string(), tags: z.array(z.string()) }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },
  deleteDigitalInterview: {
    method: "DELETE", path: "/interviews/digital/:interviewId",
    in: z.object({ interviewId: z.string().min(1) }).strict(),
    // Removes the history entry; related evidence and running workflows are retained.
    out: z.object({ interviewId: z.string(), archived: z.literal(true) }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },
  /** Studio 首屏历史列表；可见性在服务端完成。 */
  listDigitalInterviews: {
    method: "GET", path: "/interviews/digital",
    in: z.object({ status: DigitalInterviewStatus.optional() }).strict(),
    out: z.object({ items: z.array(DigitalInterviewHistoryRow) }).strict(),
    err: ["DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** Studio 首屏数字专家目录；只返回当前调用者可见且可运行的 Agent。 */
  listDigitalExperts: {
    method: "GET", path: "/interviews/digital/experts",
    in: z.object({ domain: z.string().trim().min(1).optional() }).strict(),
    out: z.object({ items: z.array(DigitalExpertCatalogRow) }).strict(),
    err: ["DEPENDENCY_UNAVAILABLE"] as const,
  },

  startQuickDigitalInterview: {
    method: "POST", path: "/interviews/digital/quick",
    in: z.object({ expertId: z.string().min(1), requestId: z.string().min(1) }).strict(),
    out: QuickDigitalInterview,
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  getQuickDigitalInterview: {
    method: "GET", path: "/interviews/digital/quick/:interviewId",
    in: z.object({ interviewId: z.string().min(1) }).strict(),
    out: QuickDigitalInterview,
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  appendQuickDigitalInterviewMessage: {
    method: "POST", path: "/interviews/digital/quick/:interviewId/messages",
    in: z.object({
      interviewId: z.string().min(1), text: z.string().trim().min(1),
      expectedVersion: z.number().int().positive(),
    }).strict(),
    out: QuickDigitalInterview,
    err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "PERMISSION_REVOKED_MIDWAY", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  convertQuickInterviewToBatch: {
    method: "POST", path: "/interviews/digital/quick/:interviewId/convert",
    in: DigitalInterviewDraftInput.extend({
      topic: z.string().trim().min(1),
      interviewId: z.string().min(1), expectedVersion: z.number().int().positive(),
    }).strict(),
    out: ConvertedDigitalInterview,
    err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "DIGITAL_INTERVIEW_INPUT_INVALID", "DEPENDENCY_UNAVAILABLE"] as const,
  },
} as const;
