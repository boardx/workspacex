import { survey } from "@repo/contracts";
import { surveyCollectionAccessError, surveyCollectionDeadline } from "@repo/contracts/survey-collection-window";
import { SurveyMarkdownProposalSchema } from "@repo/contracts/survey-markdown-proposal";
import { evaluateSurveyForPublish } from "@repo/contracts/survey-publish-readiness";
import { createDefaultSurveyReportTemplate } from "@repo/contracts/survey-report";
import {
  activeSurveyBatchId,
  archiveSurveyBatchReport,
  surveyBatchResponses,
  SurveyAppearanceSchema,
  SurveyDraftInputSchema,
  SurveyPublishInputSchema,
  SurveyResponseReviewInputSchema,
  SurveyRuntimeSchema,
  SurveySourceSaveCommandSchema,
  SurveySubmissionInputSchema,
  type SurveyRuntime,
  type SurveySourceState,
} from "@repo/contracts/survey-runtime";
import {
  parseSurveyDesignMarkdown,
  parseSurveyPublicationMarkdown,
  parseSurveyReportTemplateMarkdown,
  serializeSurveyDesignMarkdown,
  serializeSurveyPublicationMarkdown,
  serializeSurveyReportTemplateMarkdown,
  sourceContentHash,
} from "@repo/contracts/survey-source";
import type { z } from "zod";
import { getStoredSessionToken, type ApiRequestOptions } from "./api-client";
import {
  GUEST_SURVEYS_STORAGE_KEY,
  isGuestWorkspaceSession,
} from "./guest-workspace-store";
import { surveyRuntimeMessages } from "./survey/runtime-error-copy";
import {
  SurveyConflictError,
  SurveyPublishBlockedError,
  surveyRequest,
  SurveySystemError,
} from "./survey/runtime-client";

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function readGuestSurveys(): SurveyRuntime[] {
  const store = getStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(GUEST_SURVEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SurveyRuntime[]) : [];
  } catch {
    return [];
  }
}

function writeGuestSurveys(items: readonly SurveyRuntime[]): void {
  const store = getStorage();
  if (!store) throw new SurveySystemError(surveyRuntimeMessages.localStorage);
  try {
    store.setItem(GUEST_SURVEYS_STORAGE_KEY, JSON.stringify(items));
  } catch (cause) {
    // A logo can push the stored draft and its publication snapshots over quota.
    // Never acknowledge an updated version that cannot be reloaded.
    throw new SurveySystemError(surveyRuntimeMessages.localStorage, { cause });
  }
}

function upsertGuestSurvey(updated: SurveyRuntime): SurveyRuntime {
  const validated = SurveyRuntimeSchema.parse(updated);
  const all = readGuestSurveys();
  const exists = all.some((item) => item.id === validated.id);
  const next = exists
    ? all.map((item) => (item.id === validated.id ? validated : item))
    : [validated, ...all];
  writeGuestSurveys(next);
  return validated;
}

function buildSourceState(
  designMd: string,
  publicationMd: string,
  reportTemplateMd: string,
  compiledVersion: number,
  now: string,
): SurveySourceState {
  const docs = {
    design: {
      kind: "design" as const,
      markdown: designMd,
      revision: compiledVersion,
      updatedAt: now,
      parseStatus: "valid" as const,
    },
    publication: {
      kind: "publication" as const,
      markdown: publicationMd,
      revision: compiledVersion,
      updatedAt: now,
      parseStatus: "valid" as const,
    },
    reportTemplate: {
      kind: "report_template" as const,
      markdown: reportTemplateMd,
      revision: compiledVersion,
      updatedAt: now,
      parseStatus: "valid" as const,
    },
  };
  return {
    documents: docs,
    compiledVersion,
    contentHash: sourceContentHash([
      docs.design,
      docs.publication,
      docs.reportTemplate,
    ]),
  };
}

function isDirectGuestSurveyPath(path: string): boolean {
  if (/^\/surveys\/guest-survey-[^/?#]+/u.test(path)) return true;
  if (/^\/public\/surveys\/guest-tok-[^/?#]+/u.test(path)) return true;
  // Also match any token already stored in local guest surveys (including Desktop `tok-*` tokens).
  const pubMatch = /^\/public\/surveys\/([^/?#]+)/u.exec(path);
  if (pubMatch) {
    const token = decodeURIComponent(pubMatch[1]!);
    const hit = readGuestSurveys().some(
      (s) =>
        s.publication?.token === token ||
        s.collectionBatches?.some((b) => b.token === token),
    );
    if (hit) return true;
  }
  const srvMatch = /^\/surveys\/(srv-[^/?#]+)/u.exec(path);
  if (srvMatch) {
    const id = decodeURIComponent(srvMatch[1]!);
    if (readGuestSurveys().some((s) => s.id === id)) return true;
  }
  return false;
}

function shouldFallbackToLocalSurvey(path: string, error: unknown): boolean {
  const errorName = error instanceof Error ? error.name : "";
  if (
    errorName === "SurveyPublishBlockedError" ||
    errorName === "SurveyConflictError"
  ) {
    return false;
  }
  if (isDirectGuestSurveyPath(path)) return true;
  if (!isGuestWorkspaceSession(getStoredSessionToken())) return false;
  return errorName === "SurveySystemError";
}

function handleLocalSurveyRequest(
  rawPath: string,
  options: ApiRequestOptions = {},
): unknown {
  const method = (options.method ?? "GET").toUpperCase();
  const cleanPath = rawPath.split("?")[0] ?? rawPath;
  const segs = cleanPath
    .replace(/^\/+/u, "")
    .replace(/\/+$/u, "")
    .split("/")
    .filter(Boolean)
    .map((s) => decodeURIComponent(s));
  const now = new Date().toISOString();
  const body =
    options.body && typeof options.body === "object"
      ? (options.body as Record<string, unknown>)
      : {};

  // POST /surveys/markdown-proposals
  if (
    method === "POST" &&
    segs.length === 2 &&
    segs[0] === "surveys" &&
    segs[1] === "markdown-proposals"
  ) {
    const promptText =
      typeof body.text === "string" && body.text.trim()
        ? body.text.trim().slice(0, 60)
        : "用户体验反馈调研";
    const title = promptText.replace(/[\r\n#]+/gu, " ").trim() || "用户体验问卷";
    const markdown = [
      `# ${title}`,
      "",
      "## q1 [single, required]",
      `您对「${title}」整体体验的满意度如何？`,
      "- 非常满意",
      "- 比较满意",
      "- 一般",
      "- 需要改进",
      "",
      "## q2 [multi, required]",
      "您最看重以下哪些核心能力？",
      "- 端到端闭环可用性",
      "- 连续输入与自动保存稳定性",
      "- 统计结果与报告清晰度",
      "",
      "## q3 [open]",
      "请补充您在使用过程中的具体建议或遇到的问题：",
      "",
    ].join("\n");
    return SurveyMarkdownProposalSchema.parse({
      markdown,
      execution: {
        id: crypto.randomUUID(),
        provider: "local",
        modelId: "local-structured-synthesizer",
        generatedAt: now,
      },
      source: {
        kind: "text",
        sha256: sourceContentHash([{ kind: "design", markdown }]),
      },
    });
  }

  // GET /surveys
  if (method === "GET" && segs.length === 1 && segs[0] === "surveys") {
    return readGuestSurveys();
  }

  // POST /surveys
  if (method === "POST" && segs.length === 1 && segs[0] === "surveys") {
    const draftSource =
      body.draft && typeof body.draft === "object" ? body.draft : body;
    const parsedDraft = SurveyDraftInputSchema.safeParse(draftSource);
    if (!parsedDraft.success) {
      throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
    }
    const id = makeId("guest-survey");
    const designMd = serializeSurveyDesignMarkdown(parsedDraft.data);
    const pubMd = serializeSurveyPublicationMarkdown({
      responseLimitScope: "none",
      successMessageMarkdown: "提交成功，感谢您的参与。",
    });
    const tplMd = serializeSurveyReportTemplateMarkdown(
      parsedDraft.data.template,
    );
    const created: SurveyRuntime = {
      id,
      title: parsedDraft.data.title,
      appearance: parsedDraft.data.appearance,
      ...(parsedDraft.data.tags ? { tags: parsedDraft.data.tags } : {}),
      questions: parsedDraft.data.questions,
      template: parsedDraft.data.template,
      version: 1,
      status: "draft",
      anonymity: body.anonymity === "identified" ? "identified" : "anonymous",
      answerRevision: 0,
      updatedAt: now,
      responses: [],
      publication: null,
      source: buildSourceState(designMd, pubMd, tplMd, 1, now),
      report: null,
      reportBasisVersion: null,
      reportBasisAnswerRevision: null,
      reportGeneratedAt: null,
    };
    return upsertGuestSurvey(created);
  }

  // Public survey routes: /public/surveys/:token[/responses]
  if (segs[0] === "public" && segs[1] === "surveys" && segs[2]) {
    const token = segs[2];
    const all = readGuestSurveys();
    const target = all.find(
      (s) =>
        s.publication?.token === token ||
        s.collectionBatches?.some((b) => b.token === token),
    );
    if (!target) {
      throw new SurveySystemError(surveyRuntimeMessages.notFound);
    }
    const batch =
      target.collectionBatches?.find((b) => b.token === token) ?? null;
    const publication = batch ?? target.publication;
    if (!publication) {
      throw new SurveySystemError(surveyRuntimeMessages.notFound);
    }
    const accessErr = surveyCollectionAccessError(publication, Date.now());
    if (accessErr === "not_started") {
      throw new SurveySystemError(surveyRuntimeMessages.notStarted);
    }
    if (accessErr === "closed" || accessErr === "expired") {
      throw new SurveySystemError(surveyRuntimeMessages.closed);
    }

    const pubSettingsMd =
      publication.sourceSnapshot?.documents.publication.markdown ??
      target.source?.documents.publication.markdown ??
      "# 发布与回收\n";
    const pubSettingsParsed = parseSurveyPublicationMarkdown(pubSettingsMd);
    const successMessageMarkdown = pubSettingsParsed.ok
      ? pubSettingsParsed.settings.successMessageMarkdown
      : "提交成功，感谢您的参与。";

    // GET /public/surveys/:token
    if (method === "GET" && segs.length === 3) {
      return {
        id: target.id,
        title: target.title,
        anonymity: target.anonymity,
        appearance: publication.appearance,
        questions: publication.questions,
        version: publication.version,
        expiresAt: publication.expiresAt,
        alreadySubmitted: false,
        successMessageMarkdown,
      };
    }

    // POST /public/surveys/:token/responses
    if (method === "POST" && segs.length === 4 && segs[3] === "responses") {
      const parsedSubmission = SurveySubmissionInputSchema.safeParse(body);
      if (!parsedSubmission.success) {
        throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
      }
      const sub = parsedSubmission.data;
      if (target.responses.some((r) => r.id === sub.submissionId)) {
        throw new SurveyConflictError("SURVEY_ALREADY_SUBMITTED");
      }
      const newResponse = {
        id: sub.submissionId,
        submittedAt: now,
        durationSeconds: sub.durationSeconds,
        quality: "normal" as const,
        analysis: "included" as const,
        role: sub.role,
        companySize: sub.companySize,
        ...(batch ? { collectionBatchId: batch.id } : {}),
        answers: sub.answers,
      };
      const updated = upsertGuestSurvey({
        ...target,
        responses: [newResponse, ...target.responses],
        answerRevision: (target.answerRevision ?? 0) + 1,
        updatedAt: now,
      });
      return {
        id: newResponse.id,
        surveyId: updated.id,
        submittedAt: now,
      };
    }
  }

  // Authenticated/workspace survey routes: /surveys/:id/...
  if (segs[0] === "surveys" && segs[1]) {
    const surveyId = segs[1];
    const all = readGuestSurveys();
    const current = all.find((item) => item.id === surveyId);
    if (!current) {
      throw new SurveySystemError(surveyRuntimeMessages.notFound);
    }

    const assertExpectedVersion = (expected: unknown) => {
      if (
        typeof expected === "number" &&
        expected !== current.version
      ) {
        throw new SurveyConflictError("SURVEY_VERSION_CONFLICT");
      }
    };

    // GET /surveys/:id
    if (method === "GET" && segs.length === 2) {
      return current;
    }

    // DELETE /surveys/:id
    if (method === "DELETE" && segs.length === 2) {
      writeGuestSurveys(all.filter((item) => item.id !== surveyId));
      return { id: surveyId, deleted: true };
    }

    // PUT /surveys/:id
    if (method === "PUT" && segs.length === 2) {
      assertExpectedVersion(body.expectedVersion);
      const draftCandidate =
        body.draft && typeof body.draft === "object"
          ? body.draft
          : {
              title: body.title ?? current.title,
              tags: body.tags ?? current.tags,
              appearance: body.appearance,
              questions: body.questions ?? current.questions,
              template: body.template ?? current.template,
            };
      const parsedDraft = SurveyDraftInputSchema.safeParse(draftCandidate);
      if (!parsedDraft.success) {
        throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
      }
      const appearance = parsedDraft.data.appearance ?? current.appearance;
      // Normalize locally stored key order before checking the publication lock.
      const appearanceChanged = parsedDraft.data.appearance !== undefined &&
        JSON.stringify(appearance) !== JSON.stringify(SurveyAppearanceSchema.safeParse(current.appearance).data);
      if (current.publication && appearanceChanged) {
        throw new SurveySystemError(surveyRuntimeMessages.closed);
      }
      if (
        current.publication &&
        typeof body.anonymity === "string" &&
        body.anonymity !== current.anonymity
      ) {
        throw new SurveyConflictError("ANONYMITY_IMMUTABLE");
      }
      const nextVer = current.version + 1;
      const designMd = serializeSurveyDesignMarkdown(parsedDraft.data);
      const pubMd =
        current.source?.documents.publication.markdown ?? "# 发布与回收\n";
      const tplMd = serializeSurveyReportTemplateMarkdown(
        parsedDraft.data.template,
      );
      return upsertGuestSurvey({
        ...current,
        title: current.publication ? current.title : parsedDraft.data.title,
        tags: parsedDraft.data.tags,
        appearance,
        status: current.status === "ready" && appearanceChanged ? "draft" : current.status,
        questions: current.publication
          ? current.questions
          : parsedDraft.data.questions,
        template: parsedDraft.data.template,
        anonymity:
          body.anonymity === "identified"
            ? "identified"
            : body.anonymity === "anonymous"
              ? "anonymous"
              : current.anonymity,
        version: nextVer,
        updatedAt: now,
        source: buildSourceState(designMd, pubMd, tplMd, nextVer, now),
      });
    }

    // GET/PUT /surveys/:id/source
    if (segs.length === 3 && segs[2] === "source") {
      if (method === "GET") {
        if (current.source) return current.source;
        const designMd = serializeSurveyDesignMarkdown(current);
        const pubMd = "# 发布与回收\n";
        const tplMd = serializeSurveyReportTemplateMarkdown(current.template);
        return buildSourceState(designMd, pubMd, tplMd, current.version, now);
      }
      if (method === "PUT") {
        const parsedCmd = SurveySourceSaveCommandSchema.safeParse(body);
        if (!parsedCmd.success) {
          throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
        }
        assertExpectedVersion(parsedCmd.data.expectedVersion);
        if (current.publication) throw new SurveySystemError(surveyRuntimeMessages.closed);
        const designParsed = parseSurveyDesignMarkdown(
          parsedCmd.data.documents.design,
        );
        const pubParsed = parseSurveyPublicationMarkdown(
          parsedCmd.data.documents.publication,
        );
        const tplParsed = parseSurveyReportTemplateMarkdown(
          parsedCmd.data.documents.reportTemplate,
        );
        if (!designParsed.ok || !pubParsed.ok || !tplParsed.ok) {
          throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
        }
        const nextVer = current.version + 1;
        return upsertGuestSurvey({
          ...current,
          title: designParsed.draft.title,
          tags: designParsed.draft.tags,
          appearance: parsedCmd.data.appearance ?? current.appearance,
          status: current.status === "ready" ? "draft" : current.status,
          questions: designParsed.draft.questions,
          template: tplParsed.template,
          version: nextVer,
          updatedAt: now,
          source: buildSourceState(
            parsedCmd.data.documents.design,
            parsedCmd.data.documents.publication,
            parsedCmd.data.documents.reportTemplate,
            nextVer,
            now,
          ),
        });
      }
    }

    // POST /surveys/:id/{prepare,publish,start-collection,republish,close,withdraw,report}
    if (method === "POST" && segs.length === 3) {
      const action = segs[2];
      assertExpectedVersion(body.expectedVersion);
      const nextVer = current.version + 1;

      if (action === "prepare") {
        const blockers = evaluateSurveyForPublish(current);
        if (blockers.length > 0) throw new SurveyPublishBlockedError(blockers);
        return upsertGuestSurvey({
          ...current,
          status: "ready",
          version: nextVer,
          updatedAt: now,
        });
      }

      if (
        action === "publish" ||
        action === "start-collection" ||
        action === "republish"
      ) {
        const blockers = evaluateSurveyForPublish(current);
        if (blockers.length > 0) throw new SurveyPublishBlockedError(blockers);
        const sched = SurveyPublishInputSchema.safeParse({
          expectedVersion: current.version,
          ...(typeof body.startsAt === "string"
            ? { startsAt: body.startsAt }
            : {}),
          ...(typeof body.expiresAt === "string"
            ? { expiresAt: body.expiresAt }
            : {}),
        });
        if (!sched.success) {
          throw new SurveySystemError(surveyRuntimeMessages.invalidWindow);
        }
        const expiresAt =
          sched.data.expiresAt ??
          surveyCollectionDeadline(new Date(sched.data.startsAt ?? now)).toISOString();
        if (Date.parse(expiresAt) <= Date.parse(now)) {
          throw new SurveySystemError(surveyRuntimeMessages.endFuture);
        }
        const token = makeId("guest-tok");
        const batchId = makeId("batch");
        const designMd =
          current.source?.documents.design.markdown ??
          serializeSurveyDesignMarkdown(current);
        const pubMd =
          current.source?.documents.publication.markdown ?? "# 发布与回收\n";
        const tplMd =
          current.source?.documents.reportTemplate.markdown ??
          serializeSurveyReportTemplateMarkdown(current.template);
        const sourceState = buildSourceState(
          designMd,
          pubMd,
          tplMd,
          nextVer,
          now,
        );
        const publication = {
          token,
          status: "collecting" as const,
          questions: current.questions,
          appearance: current.appearance,
          version: nextVer,
          ...(sched.data.startsAt ? { startsAt: sched.data.startsAt } : {}),
          expiresAt,
          sourceSnapshot: {
            documents: sourceState.documents,
            compiled: {
              title: current.title,
              ...(current.tags ? { tags: current.tags } : {}),
              questions: current.questions,
              template: current.template,
            },
            contentHash: sourceState.contentHash,
          },
        };
        const closedPrevBatches = archiveSurveyBatchReport(current).map((b) =>
          b.status === "collecting"
            ? { ...b, status: "closed" as const, closedAt: now }
            : b,
        );
        const nextBatch = {
          ...publication,
          id: batchId,
          createdAt: now,
          closedAt: null,
        };
        return upsertGuestSurvey({
          ...current,
          status: "collecting",
          version: nextVer,
          updatedAt: now,
          publication,
          collectionBatches: [...closedPrevBatches, nextBatch],
          activeCollectionBatchId: batchId,
          report: null,
          reportCollectionBatchId: null,
          reportBasisVersion: null,
          reportBasisAnswerRevision: null,
          reportGeneratedAt: null,
          source: sourceState,
        });
      }

      if (action === "close") {
        const closedPublication = current.publication
          ? { ...current.publication, status: "closed" as const }
          : null;
        const closedBatches = current.collectionBatches?.map((b) =>
          b.id === current.activeCollectionBatchId || b.status === "collecting"
            ? { ...b, status: "closed" as const, closedAt: now }
            : b,
        );
        return upsertGuestSurvey({
          ...current,
          status: "closed",
          version: nextVer,
          updatedAt: now,
          publication: closedPublication,
          ...(closedBatches ? { collectionBatches: closedBatches } : {}),
        });
      }

      if (action === "withdraw") {
        return upsertGuestSurvey({
          ...current,
          status: "draft",
          version: nextVer,
          updatedAt: now,
        });
      }

      if (action === "report") {
        const responses = surveyBatchResponses(current);
        if (!responses.length) throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
        const activeQuestions =
          current.publication?.questions ?? current.questions;
        const effectiveTemplate =
          current.template.sections.length > 0
            ? current.template
            : createDefaultSurveyReportTemplate(
                current.title,
                activeQuestions,
                responses,
              );
        const compiled = survey.compileSurveyReport(
          effectiveTemplate,
          activeQuestions,
          responses,
        );
        return upsertGuestSurvey({
          ...current,
          version: nextVer,
          updatedAt: now,
          report: compiled,
          reportCollectionBatchId: activeSurveyBatchId(current),
          reportBasisVersion: current.version,
          reportBasisAnswerRevision: current.answerRevision,
          reportGeneratedAt: now,
        });
      }
    }

    // PATCH /surveys/:id/responses/:responseId
    if (
      method === "PATCH" &&
      segs.length === 4 &&
      segs[2] === "responses" &&
      segs[3]
    ) {
      const responseId = segs[3];
      const parsedReview = SurveyResponseReviewInputSchema.safeParse(body);
      if (!parsedReview.success) {
        throw new SurveySystemError(surveyRuntimeMessages.invalidRequest);
      }
      assertExpectedVersion(parsedReview.data.expectedVersion);
      if (!surveyBatchResponses(current).some(response => response.id === responseId)) {
        throw new SurveySystemError(surveyRuntimeMessages.notFound);
      }
      let found = false;
      const updatedResponses = current.responses.map((resp) => {
        if (resp.id !== responseId) return resp;
        found = true;
        if (parsedReview.data.quality !== undefined) {
          return { ...resp, quality: parsedReview.data.quality };
        }
        const nextAnalysis: "included" | "excluded" =
          parsedReview.data.analysis ?? resp.analysis ?? "included";
        return {
          ...resp,
          analysis: nextAnalysis,
          exclusionReason:
            nextAnalysis === "excluded"
              ? parsedReview.data.exclusionReason
              : undefined,
          analysisHistory: [
            ...(resp.analysisHistory ?? []),
            {
              analysis: nextAnalysis,
              ...(nextAnalysis === "excluded" &&
              parsedReview.data.exclusionReason
                ? { reason: parsedReview.data.exclusionReason }
                : {}),
              actor: "local-guest",
              changedAt: now,
            },
          ],
        };
      });
      if (!found) {
        throw new SurveySystemError(surveyRuntimeMessages.notFound);
      }
      return upsertGuestSurvey({
        ...current,
        version: current.version + 1,
        answerRevision: (current.answerRevision ?? 0) + 1,
        responses: updatedResponses,
        updatedAt: now,
      });
    }
  }

  throw new SurveySystemError(surveyRuntimeMessages.notFound);
}

function validateAgainstSchema<T>(
  raw: unknown,
  schema?: z.ZodType<T, z.ZodTypeDef, unknown>,
): T {
  if (!schema) return raw as T;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new SurveySystemError(surveyRuntimeMessages.invalidData);
  }
  return parsed.data;
}

export async function guestAwareSurveyRequest<T>(
  path: string,
  options?: ApiRequestOptions,
  schema?: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<T> {
  if (isDirectGuestSurveyPath(path)) {
    return validateAgainstSchema(
      handleLocalSurveyRequest(path, options ?? {}),
      schema,
    );
  }
  try {
    if (schema !== undefined) {
      return await surveyRequest<T>(path, options ?? {}, schema);
    }
    if (options !== undefined) {
      return await surveyRequest<T>(path, options);
    }
    return await surveyRequest<T>(path);
  } catch (error) {
    if (!shouldFallbackToLocalSurvey(path, error)) {
      throw error;
    }
    return validateAgainstSchema(
      handleLocalSurveyRequest(path, options ?? {}),
      schema,
    );
  }
}
