import { z } from "zod";
import { SurveyAppearanceSchema } from "./survey-appearance";
import { isSurveyCollectionWindowValid } from "./survey-collection-window";
import {
  SurveyAnonymitySchema,
  SurveyPublishBlockerSchema,
  SurveyStatusSchema,
  SurveyWorkflowQuestionSchema,
  SurveyResponseSchema,
  SurveyResponseAnalysisSchema,
  SurveyAnswerValueSchema,
} from "./survey";
import {
  SurveyReportTemplateSchema,
  CompiledSurveyReportSchema,
} from "./survey-report";
import { SurveyCompiledDraftSchema, SurveySourceDocumentSchema, SurveyTagsSchema } from "./survey-source";
export * from "./survey-appearance";

export const SurveySourceStateSchema = z.object({
  documents: z.object({
    design: SurveySourceDocumentSchema,
    publication: SurveySourceDocumentSchema,
    reportTemplate: SurveySourceDocumentSchema,
  }).strict(),
  compiledVersion: z.number().int().positive(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const SurveySourceDocumentsInputSchema = z.object({
  design: z.string().min(1).max(500_000),
  publication: z.string().min(1).max(500_000),
  reportTemplate: z.string().min(1).max(500_000),
}).strict();
export const SurveySourceSaveCommandSchema = z.object({
  expectedVersion: z.number().int().positive(),
  documents: SurveySourceDocumentsInputSchema,
  appearance: SurveyAppearanceSchema.optional(),
}).strict();

export const SurveyDraftInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  tags: SurveyTagsSchema.optional(),
  appearance: SurveyAppearanceSchema.optional(),
  questions: z
    .array(
      SurveyWorkflowQuestionSchema.extend({
        title: z.string().trim().min(1).max(2000),
        chapterId: z.string().max(200),
        id: z.string().min(1).max(200),
        options: z
          .array(z.string().trim().min(1).max(2000))
          .max(100)
          .default([]),
      }),
    )
    .max(200),
  template: SurveyReportTemplateSchema.refine(
    (value) => JSON.stringify(value).length <= 500000,
    "报告模板过大",
  ),
});
export const SurveySaveInputSchema = SurveyDraftInputSchema.extend({
  expectedVersion: z.number().int().positive(),
});
export const SurveyCreateCommandSchema = z
  .object({
    draft: SurveyDraftInputSchema,
    anonymity: SurveyAnonymitySchema.default("anonymous"),
  })
  .strict();
export const SurveySaveCommandSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    draft: SurveyDraftInputSchema,
    anonymity: SurveyAnonymitySchema.optional(),
    status: SurveyStatusSchema.optional(),
  })
  .strict();
export const SurveyVersionInputSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export const SurveyResponseReviewInputSchema = SurveyVersionInputSchema.extend({
  quality: z.enum(["normal", "review"]).optional(),
  analysis: SurveyResponseAnalysisSchema.optional(),
  exclusionReason: z.string().trim().min(1).max(1000).optional(),
}).strict().superRefine((value, ctx) => {
  if ((value.quality === undefined) === (value.analysis === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "选择质量或分析纳入状态" });
  }
  if (value.analysis === "excluded" && !value.exclusionReason) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "排除分析需要说明原因", path: ["exclusionReason"] });
  }
  if (value.analysis !== "excluded" && value.exclusionReason !== undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "仅排除分析时可填写原因", path: ["exclusionReason"] });
  }
});
export const SurveyPrepareCommandSchema = SurveyVersionInputSchema;
export const SurveyWithdrawCommandSchema = SurveyVersionInputSchema;
export const SurveyCloseCommandSchema = SurveyVersionInputSchema;
export const SurveyPublishInputSchema = SurveyVersionInputSchema.extend({
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
}).refine((value) => !value.startsAt || !value.expiresAt || isSurveyCollectionWindowValid(value.startsAt, value.expiresAt), {
  message: "截止时间必须晚于开始时间", path: ["expiresAt"],
});
export const SurveyStartCollectionCommandSchema = SurveyPublishInputSchema;
export const SurveySubmissionInputSchema = z.object({
  submissionId: z.string().min(8).max(128),
  uploadSessionToken: z.string().min(1).max(512).optional(),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        value: SurveyAnswerValueSchema,
      }),
    )
    .max(200),
  durationSeconds: z.number().int().nonnegative().max(604800).default(0),
  role: z.string().trim().min(1).max(200).default("未填写"),
  companySize: z.string().trim().min(1).max(200).default("未填写"),
});
export const SurveyPublicationSchema = z.object({
  token: z.string(),
  status: z.enum(["collecting", "closed"]),
  appearance: SurveyAppearanceSchema.optional(),
  questions: z.array(SurveyWorkflowQuestionSchema),
  version: z.number().int().positive(),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime(),
  sourceSnapshot: z.object({
    documents: SurveySourceStateSchema.shape.documents,
    compiled: SurveyCompiledDraftSchema,
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict().optional(),
}).strict();
export const SurveyCollectionBatchSchema = SurveyPublicationSchema.extend({
  id: z.string().min(1),
  createdAt: z.string().datetime(),
  closedAt: z.string().datetime().nullable(),
  reportSnapshot: z.object({
    report: CompiledSurveyReportSchema,
    generatedAt: z.string().datetime().nullable(),
    answersChanged: z.boolean(),
  }).strict().optional(),
}).strict();
const SurveyRuntimeBaseSchema = SurveyDraftInputSchema.extend({
  id: z.string(),
  version: z.number().int().positive(),
  status: SurveyStatusSchema,
  anonymity: SurveyAnonymitySchema,
  answerRevision: z.number().int().nonnegative().default(0),
  updatedAt: z.string().datetime(),
  responses: z.array(SurveyResponseSchema),
  publication: SurveyPublicationSchema.nullable(),
  collectionBatches: z.array(SurveyCollectionBatchSchema).optional(),
  activeCollectionBatchId: z.string().min(1).nullable().optional(),
  source: SurveySourceStateSchema.optional(),
  report: CompiledSurveyReportSchema.nullable(),
  reportCollectionBatchId: z.string().min(1).nullable().optional(),
  reportBasisVersion: z.number().int().positive().nullable(),
  reportBasisAnswerRevision: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .default(null),
  reportGeneratedAt: z.string().datetime().nullable(),
});
export const SurveyRuntimeSchema = z.preprocess((input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const value = input as Record<string, unknown>;
  const publication =
    value.publication && typeof value.publication === "object"
      ? (value.publication as Record<string, unknown>)
      : null;
  return {
    ...value,
    status:
      value.status ??
      (publication?.status === "closed" ? "closed" : publication ? "collecting" : "draft"),
    anonymity: value.anonymity ?? "anonymous",
  };
}, SurveyRuntimeBaseSchema);
export const SurveyCommandResultSchema = z
  .object({
    survey: SurveyRuntimeSchema,
    blockers: z.array(SurveyPublishBlockerSchema).default([]),
  })
  .strict();
export type SurveyRuntime = z.infer<typeof SurveyRuntimeSchema>;
export type SurveySourceState = z.infer<typeof SurveySourceStateSchema>;
export type SurveyDraftInput = z.infer<typeof SurveyDraftInputSchema>;
export type SurveySubmissionInput = z.infer<typeof SurveySubmissionInputSchema>;
export type SurveySourceSaveCommand = z.infer<typeof SurveySourceSaveCommandSchema>;
export type SurveyCreateCommand = z.infer<typeof SurveyCreateCommandSchema>;
export type SurveySaveCommand = z.infer<typeof SurveySaveCommandSchema>;
export type SurveyCommandResult = z.infer<typeof SurveyCommandResultSchema>;

export function activeSurveyBatchId(runtime: SurveyRuntime) {
  return runtime.activeCollectionBatchId ?? runtime.collectionBatches?.at(-1)?.id ?? null;
}

/** Legacy answers without a batch id are unambiguous only before a second publication. */
export function surveyBatchResponses(runtime: SurveyRuntime, batchId = activeSurveyBatchId(runtime)) {
  if (!batchId) return runtime.responses;
  const allowUntagged = (runtime.collectionBatches?.length ?? 0) <= 1;
  return runtime.responses.filter(response =>
    response.collectionBatchId === batchId || (allowUntagged && response.collectionBatchId === undefined),
  );
}

/** Reports generated before batch attribution may include multiple campaigns. */
export function currentSurveyReport(runtime: SurveyRuntime) {
  if (runtime.reportCollectionBatchId) {
    return runtime.reportCollectionBatchId === activeSurveyBatchId(runtime) ? runtime.report : null;
  }
  return (runtime.collectionBatches?.length ?? 0) <= 1 ? runtime.report : null;
}

/** Keep only the last verified report for the batch being replaced. */
export function archiveSurveyBatchReport(runtime: SurveyRuntime) {
  const report = currentSurveyReport(runtime);
  const activeId = activeSurveyBatchId(runtime);
  return (runtime.collectionBatches ?? []).map(batch => {
    if (!report || batch.id !== activeId) return batch;
    return {
      ...batch,
      reportSnapshot: {
        report, generatedAt: runtime.reportGeneratedAt,
        answersChanged: runtime.reportBasisAnswerRevision !== runtime.answerRevision,
      },
    };
  });
}
