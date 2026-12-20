import { isSurveyCollectionWindowValid, surveyCollectionDeadline, surveyCollectionAccessError } from "@repo/contracts/survey-collection-window";
import { isDeepStrictEqual } from "node:util";
import { browserProof, browserProofHash } from './browser-proof';
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { survey } from "@repo/contracts";
import { createDefaultSurveyReportTemplate } from "@repo/contracts/survey-report";
import {
  validateSurveyQuestions,
  validateSurveyAnswer,
  visibleSurveyQuestions,
} from "@repo/contracts/survey-question-types";
import { activeSurveyBatchId, archiveSurveyBatchReport, surveyBatchResponses } from "@repo/contracts/survey-runtime";
import type {
  SurveyAppearance,
  SurveyDraftInput,
  SurveyRuntime,
  SurveySourceState,
  SurveySubmissionInput,
} from "@repo/contracts/survey-runtime";
import {
  parseSurveyDesignMarkdown,
  parseSurveyPublicationMarkdown,
  parseSurveyReportTemplateMarkdown,
  serializeSurveyDesignMarkdown,
  serializeSurveyReportTemplateMarkdown,
  sourceContentHash,
} from "@repo/contracts/survey-source";
import type {
  SurveyAnonymity,
  SurveyPublishBlocker,
} from "@repo/contracts/survey";
import type { OrgId } from "../../domain/org-id";
import { evaluateSurveyForPublish } from "../../domain/survey/publish-gate";
import {
  InvalidSurveyTransitionError,
  transitionSurveyStatus,
} from "../../domain/survey/state-machine";

export interface SurveyRecord {
  ownerId: string;
  model: SurveyRuntime;
  receipts: Record<string, { hash: string; responseId: string; browserHash?: string }>;
  browserProofKey?: string;
}
export interface SurveyAttachmentClaim {
  publicationVersion: number;
  submissionId: string;
  uploadSessionToken?: string;
  responseId: string;
  references: { questionId: string; attachmentIds: string[] }[];
}
export interface SurveyTransaction {
  claimAttachments(input: SurveyAttachmentClaim): Promise<void>;
}
export interface SurveyRepository {
  list(orgId: OrgId, ownerId: string): Promise<SurveyRuntime[]>;
  create(orgId: OrgId, record: SurveyRecord): Promise<void>;
  transact<T>(
    orgId: OrgId,
    id: string,
    work: (
      record: SurveyRecord,
      transaction?: SurveyTransaction,
    ) => T | Promise<T>,
  ): Promise<T>;
  delete(
    orgId: OrgId,
    id: string,
    ownerId: string,
    version: number,
  ): Promise<void>;
}
export const SURVEY_REPOSITORY = Symbol("SurveyRepository");
export class SurveyError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "version_conflict"
      | "invalid_survey"
      | "closed"
      | "expired"
      | "not_started"
      | "invalid_collection_window"
      | "invalid_answers"
      | "submission_conflict"
      | "already_submitted"
      | "invalid_browser_proof"
      | "invalid_report"
      | "capacity_reached"
      | "invalid_source"
      | "invalid_transition"
      | "publish_blocked"
      | "anonymity_immutable"
      | "status_command_required",
    readonly details?: unknown,
  ) {
    super(code);
  }
}
export class SurveyPublishBlockedError extends SurveyError {
  constructor(readonly blockers: SurveyPublishBlocker[]) {
    super("publish_blocked");
  }
}
const hash = (value: string) => createHash("sha256").update(value).digest();
const withoutCertification = (question: SurveyDraftInput["questions"][number]) => ({
  ...question,
  ...(question.provenance
    ? { provenance: { ...question.provenance, certifiedAt: undefined } }
    : {}),
});
const preserveTrustedCertification = (
  questions: SurveyDraftInput["questions"],
  previous: SurveyDraftInput["questions"] = [],
) => questions.map((question) => {
  const prior = previous.find((item) => item.id === question.id);
  const certifiedAt = prior?.provenance?.certifiedAt &&
    isDeepStrictEqual(withoutCertification(prior), withoutCertification(question))
    ? prior.provenance.certifiedAt
    : undefined;
  return question.provenance
    ? { ...question, provenance: { ...question.provenance, certifiedAt } }
    : question;
});
export class SurveyService {
  constructor(
    private readonly repo: SurveyRepository,
    private readonly now = () => new Date(),
  ) {}
  private revisions(model: SurveyRuntime): SurveyRuntime {
    // Legacy JSON aggregates predate the independent answer clock. Unknown report
    // provenance stays null so an old snapshot is conservatively shown as stale.
    model.answerRevision ??= 0;
    model.reportBasisAnswerRevision ??= null;
    model.status ??=
      model.publication?.status === "closed"
        ? "closed"
        : model.publication
          ? "collecting"
          : "draft";
    model.anonymity ??= "anonymous";
    if (model.publication && !model.collectionBatches?.length) {
      const legacyBatchId = `legacy-${createHash("sha256").update(model.publication.token).digest("hex").slice(0, 24)}`;
      model.collectionBatches = [{
        ...structuredClone(model.publication),
        id: legacyBatchId,
        createdAt: model.updatedAt ?? this.now().toISOString(),
        closedAt: model.publication.status === "closed"
          ? model.updatedAt ?? this.now().toISOString()
          : null,
      }];
      model.activeCollectionBatchId = legacyBatchId;
      for (const response of model.responses) {
        response.collectionBatchId ??= legacyBatchId;
      }
    }
    model.source ??= this.sourceFromDraft(model, model.updatedAt ?? this.now().toISOString(), 1);
    for (const response of model.responses) {
      response.analysis ??= "included";
      response.analysisHistory ??= [];
    }
    return model;
  }
  private sourceFromDraft(
    draft: SurveyDraftInput,
    updatedAt: string,
    revision: number,
    existing?: SurveySourceState["documents"],
  ): SurveySourceState {
    const design = serializeSurveyDesignMarkdown(draft);
    const documents = {
      design: { kind: "design" as const, markdown: design, revision, updatedAt, parseStatus: "valid" as const },
      publication: { kind: "publication" as const, markdown: existing?.publication.markdown ?? "# 发布设置\n", revision, updatedAt, parseStatus: "valid" as const },
      reportTemplate: { kind: "report_template" as const, markdown: serializeSurveyReportTemplateMarkdown(draft.template), revision, updatedAt, parseStatus: "valid" as const },
    };
    return { documents, compiledVersion: revision, contentHash: sourceContentHash(Object.values(documents)) };
  }
  private transact<T>(
    orgId: OrgId,
    id: string,
    work: (
      record: SurveyRecord,
      transaction?: SurveyTransaction,
    ) => T | Promise<T>,
  ): Promise<T> {
    return this.repo.transact(orgId, id, (record, transaction) => {
      this.revisions(record.model);
      return work(record, transaction);
    });
  }
  async list(orgId: OrgId, actor: string) {
    return (await this.repo.list(orgId, actor)).map((model) =>
      this.revisions(model),
    );
  }
  async create(
    orgId: OrgId,
    actor: string,
    input: SurveyDraftInput,
    anonymity: SurveyAnonymity = "anonymous",
  ) {
    const questions = preserveTrustedCertification(input.questions);
    const model: SurveyRuntime = {
      ...input,
      questions,
      id: randomUUID(),
      version: 1,
      status: "draft",
      anonymity,
      answerRevision: 0,
      updatedAt: this.now().toISOString(),
      responses: [],
      publication: null,
      report: null,
      reportBasisVersion: null,
      reportBasisAnswerRevision: null,
      reportGeneratedAt: null,
      source: this.sourceFromDraft({ ...input, questions }, this.now().toISOString(), 1),
    };
    await this.repo.create(orgId, { ownerId: actor, model, receipts: {} });
    return model;
  }
  private own(record: SurveyRecord, actor: string, version?: number) {
    if (record.ownerId !== actor) throw new SurveyError("not_found");
    if (version !== undefined && version !== record.model.version)
      throw new SurveyError("version_conflict");
  }
  get(orgId: OrgId, actor: string, id: string) {
    return this.transact(orgId, id, (r) => {
      this.own(r, actor);
      return r.model;
    });
  }
  delete(orgId: OrgId, actor: string, id: string, version: number) {
    return this.repo.delete(orgId, id, actor, version);
  }
  change(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    work: (model: SurveyRuntime) => void,
  ) {
    return this.transact(orgId, id, (r) => {
      this.own(r, actor, version);
      work(r.model);
      r.model.version++;
      r.model.updatedAt = this.now().toISOString();
      return r.model;
    });
  }
  save(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    input: SurveyDraftInput,
    forbidden: {
      anonymity?: SurveyAnonymity;
      status?: SurveyRuntime["status"];
    } = {},
  ) {
    return this.change(orgId, actor, id, version, (m) => {
      if (forbidden.anonymity !== undefined)
        throw new SurveyError("anonymity_immutable");
      if (forbidden.status !== undefined)
        throw new SurveyError("status_command_required");
      const appearanceChanged = input.appearance !== undefined &&
        !isDeepStrictEqual(m.appearance, input.appearance);
      if (m.publication && (appearanceChanged || !isDeepStrictEqual(m.questions, input.questions)))
        throw new SurveyError("closed");
      const contentChanged =
        appearanceChanged ||
        m.title !== input.title ||
        !isDeepStrictEqual(m.questions, input.questions) ||
        !isDeepStrictEqual(m.template, input.template);
      if (m.status === "ready" && contentChanged) {
        m.status = transitionSurveyStatus(m.status, "withdraw");
      }
      m.title = input.title;
      m.tags = input.tags ?? m.tags;
      if (input.appearance !== undefined) m.appearance = input.appearance;
      m.questions = preserveTrustedCertification(input.questions, m.questions);
      m.template = input.template;
      const publishedDesign = m.publication ? m.source?.documents.design : undefined;
      m.source = this.sourceFromDraft(
        { ...input, tags: m.tags, questions: m.questions },
        this.now().toISOString(),
        (m.source?.compiledVersion ?? 0) + 1,
        m.source?.documents,
      );
      if (publishedDesign) {
        m.source.documents.design = publishedDesign;
        m.source.contentHash = sourceContentHash(Object.values(m.source.documents));
      }
    });
  }
  saveSource(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    documents: { design: string; publication: string; reportTemplate: string },
    appearance?: SurveyAppearance,
  ) {
    return this.change(orgId, actor, id, version, (model) => {
      if (model.publication) throw new SurveyError("closed");
      const design = parseSurveyDesignMarkdown(documents.design);
      const publication = parseSurveyPublicationMarkdown(documents.publication);
      const reportTemplate = parseSurveyReportTemplateMarkdown(documents.reportTemplate);
      const diagnostics = [
        ...(design.ok ? [] : design.diagnostics),
        ...(publication.ok ? [] : publication.diagnostics),
        ...(reportTemplate.ok ? [] : reportTemplate.diagnostics),
      ];
      if (diagnostics.length) throw new SurveyError("invalid_source", diagnostics);
      if (!design.ok || !reportTemplate.ok) throw new SurveyError("invalid_source");
      const now = this.now().toISOString();
      const revision = (model.source?.compiledVersion ?? 0) + 1;
      const nextDocuments = {
        design: { kind: "design" as const, markdown: documents.design, revision, updatedAt: now, parseStatus: "valid" as const },
        publication: { kind: "publication" as const, markdown: documents.publication, revision, updatedAt: now, parseStatus: "valid" as const },
        reportTemplate: { kind: "report_template" as const, markdown: documents.reportTemplate, revision, updatedAt: now, parseStatus: "valid" as const },
      };
      model.source = { documents: nextDocuments, compiledVersion: revision, contentHash: sourceContentHash(Object.values(nextDocuments)) };
      model.title = design.draft.title;
      model.tags = design.draft.tags;
      // Older clients send only Markdown. Preserve branding unless explicitly replaced.
      if (appearance !== undefined) model.appearance = appearance;
      model.questions = preserveTrustedCertification(design.draft.questions, model.questions);
      model.template = reportTemplate.template;
      if (model.status === "ready")
        model.status = transitionSurveyStatus(model.status, "withdraw");
    });
  }
  prepare(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
  ) {
    return this.change(orgId, actor, id, version, (model) => {
      const blockers = evaluateSurveyForPublish(model);
      if (blockers.length) throw new SurveyPublishBlockedError(blockers);
      if (validateSurveyQuestions(model.questions).length)
        throw new SurveyError("invalid_survey");
      try {
        model.status = transitionSurveyStatus(model.status, "prepare");
      } catch (error) {
        if (error instanceof InvalidSurveyTransitionError)
          throw new SurveyError("invalid_transition");
        throw error;
      }
    });
  }
  withdraw(orgId: OrgId, actor: string, id: string, version: number) {
    return this.change(orgId, actor, id, version, (model) => {
      try {
        model.status = transitionSurveyStatus(model.status, "withdraw");
      } catch (error) {
        if (error instanceof InvalidSurveyTransitionError)
          throw new SurveyError("invalid_transition");
        throw error;
      }
    });
  }
  private startPublication(
    orgId: OrgId,
    model: SurveyRuntime,
    expiresAt?: string,
    startsAt?: string,
  ) {
    const now = this.now();
    const start = startsAt ? new Date(startsAt) : now;
    const end = expiresAt ? new Date(expiresAt) : surveyCollectionDeadline(start);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || !isSurveyCollectionWindowValid(start.toISOString(), end.toISOString()))
      throw new SurveyError("invalid_collection_window");
    if (end.getTime() <= now.getTime())
      throw new SurveyError("expired");
    const token = `${Buffer.from(JSON.stringify([orgId, model.id])).toString("base64url")}.${randomBytes(32).toString("base64url")}`;
    const publication: NonNullable<SurveyRuntime["publication"]> = {
      token,
      status: "collecting",
      appearance: structuredClone(model.appearance),
      questions: structuredClone(model.questions),
      version: model.version,
      startsAt: start.toISOString(),
      expiresAt: end.toISOString(),
      sourceSnapshot: model.source ? {
        documents: structuredClone(model.source.documents),
        compiled: { title: model.title, tags: model.tags, questions: structuredClone(model.questions), template: structuredClone(model.template) },
        contentHash: model.source.contentHash,
      } : undefined,
    };
    const batch = { ...publication, id: randomUUID(), createdAt: now.toISOString(), closedAt: null };
    model.collectionBatches = [...archiveSurveyBatchReport(model), batch];
    model.activeCollectionBatchId = batch.id;
    model.report = null;
    model.reportCollectionBatchId = null;
    model.reportBasisVersion = null;
    model.reportBasisAnswerRevision = null;
    model.reportGeneratedAt = null;
    model.publication = publication;
  }
  startCollection(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    expiresAt?: string,
    startsAt?: string,
  ) {
    return this.change(orgId, actor, id, version, (model) => {
      try {
        const collectingStatus = transitionSurveyStatus(
          model.status,
          "startCollection",
        );
        const blockers = evaluateSurveyForPublish(model);
        if (blockers.length) throw new SurveyPublishBlockedError(blockers);
        if (validateSurveyQuestions(model.questions).length)
          throw new SurveyError("invalid_survey");
        model.status = collectingStatus;
      } catch (error) {
        if (error instanceof InvalidSurveyTransitionError)
          throw new SurveyError("invalid_transition");
        throw error;
      }
      this.startPublication(orgId, model, expiresAt, startsAt);
    });
  }
  publish(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    expiresAt?: string,
    startsAt?: string,
  ) {
    return this.change(orgId, actor, id, version, (m) => {
      if (m.publication) throw new SurveyError("closed");
      const blockers = evaluateSurveyForPublish(m);
      if (blockers.length) throw new SurveyPublishBlockedError(blockers);
      if (validateSurveyQuestions(m.questions).length)
        throw new SurveyError("invalid_survey");
      try {
        const ready = transitionSurveyStatus(m.status, "prepare");
        m.status = transitionSurveyStatus(ready, "startCollection");
      } catch (error) {
        if (error instanceof InvalidSurveyTransitionError)
          throw new SurveyError("invalid_transition");
        throw error;
      }
      this.startPublication(orgId, m, expiresAt, startsAt);
    });
  }
  close(orgId: OrgId, actor: string, id: string, version: number) {
    return this.change(orgId, actor, id, version, (m) => {
      if (!m.publication) throw new SurveyError("closed");
      try {
        m.status = transitionSurveyStatus(m.status, "close");
      } catch (error) {
        if (error instanceof InvalidSurveyTransitionError)
          throw new SurveyError("invalid_transition");
        throw error;
      }
      m.publication.status = "closed";
      const closedAt = this.now().toISOString();
      m.collectionBatches = (m.collectionBatches ?? []).map((batch) => batch.id === m.activeCollectionBatchId ? { ...batch, status: "closed", closedAt } : batch);
    });
  }
  republish(orgId: OrgId, actor: string, id: string, version: number, expiresAt?: string, startsAt?: string) {
    return this.change(orgId, actor, id, version, (model) => {
      try { model.status = transitionSurveyStatus(model.status, "republish"); }
      catch (error) { if (error instanceof InvalidSurveyTransitionError) throw new SurveyError("invalid_transition"); throw error; }
      const blockers = evaluateSurveyForPublish(model);
      if (blockers.length) throw new SurveyPublishBlockedError(blockers);
      this.startPublication(orgId, model, expiresAt, startsAt);
    });
  }
  review(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    responseId: string,
    quality: "normal" | "review",
  ) {
    return this.transact(orgId, id, (record) => {
      this.own(record, actor, version);
      const m = record.model;
      const response = surveyBatchResponses(m).find((r) => r.id === responseId);
      if (!response) throw new SurveyError("not_found");
      // Quality is answer state, not a template edit. Repeating the same decision
      // is a no-op; simultaneous different decisions use transaction order.
      if (response.quality !== quality) {
        response.quality = quality;
        m.answerRevision++;
        m.updatedAt = this.now().toISOString();
      }
      return m;
    });
  }
  excludeFromAnalysis(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    responseId: string,
    reason: string,
  ) {
    const exclusionReason = reason.trim();
    if (!exclusionReason || exclusionReason.length > 1000)
      throw new SurveyError("invalid_answers");
    return this.transact(orgId, id, (record) => {
      this.own(record, actor, version);
      const response = surveyBatchResponses(record.model).find((item) => item.id === responseId);
      if (!response) throw new SurveyError("not_found");
      if (response.analysis !== "excluded" || response.exclusionReason !== exclusionReason) {
        const changedAt = this.now().toISOString();
        response.analysis = "excluded";
        response.exclusionReason = exclusionReason;
        response.analysisHistory ??= [];
        response.analysisHistory.push({
          analysis: "excluded",
          reason: exclusionReason,
          actor,
          changedAt,
        });
        record.model.answerRevision++;
        record.model.version++;
        record.model.updatedAt = changedAt;
        if (Buffer.byteLength(JSON.stringify(record)) > 16 * 1024 * 1024)
          throw new SurveyError("capacity_reached");
      }
      return record.model;
    });
  }
  includeInAnalysis(
    orgId: OrgId,
    actor: string,
    id: string,
    version: number,
    responseId: string,
  ) {
    return this.transact(orgId, id, (record) => {
      this.own(record, actor, version);
      const response = surveyBatchResponses(record.model).find((item) => item.id === responseId);
      if (!response) throw new SurveyError("not_found");
      if (response.analysis !== "included" || response.exclusionReason !== undefined) {
        const changedAt = this.now().toISOString();
        response.analysis = "included";
        delete response.exclusionReason;
        response.analysisHistory ??= [];
        response.analysisHistory.push({
          analysis: "included",
          actor,
          changedAt,
        });
        record.model.answerRevision++;
        record.model.version++;
        record.model.updatedAt = changedAt;
        if (Buffer.byteLength(JSON.stringify(record)) > 16 * 1024 * 1024)
          throw new SurveyError("capacity_reached");
      }
      return record.model;
    });
  }
  report(orgId: OrgId, actor: string, id: string, version: number) {
    return this.change(orgId, actor, id, version, (m) => {
      const responses = surveyBatchResponses(m);
      if (!responses.length) throw new SurveyError("invalid_report");
      const report = survey.compileSurveyReport(
        m.template.sections.length ? m.template : createDefaultSurveyReportTemplate(m.title, m.publication?.questions ?? m.questions, responses),
        m.publication?.questions ?? m.questions,
        responses,
      );
      if (
        report.issues.length ||
        report.sections.some((s) => s.blocks.some((b) => b.issues.length))
      )
        throw new SurveyError("invalid_report");
      m.report = structuredClone(report);
      m.reportCollectionBatchId = activeSurveyBatchId(m);
      m.reportBasisVersion = m.version;
      m.reportBasisAnswerRevision = m.answerRevision;
      m.reportGeneratedAt = this.now().toISOString();
    });
  }
  private locate(token: string): [OrgId, string] {
    try {
      if (token.length > 2048 || token.split(".").length !== 2) throw 0;
      const v: unknown = JSON.parse(
        Buffer.from(token.split(".")[0]!, "base64url").toString(),
      );
      if (
        !Array.isArray(v) ||
        v.length !== 2 ||
        v.some((x) => typeof x !== "string" || !x.length || x.length > 200)
      )
        throw 0;
      return v as [OrgId, string];
    } catch {
      throw new SurveyError("not_found");
    }
  }
  private publicRecord(record: SurveyRecord, token: string) {
    const p = record.model.collectionBatches?.find((batch) =>
      timingSafeEqual(hash(batch.token), hash(token)),
    ) ?? (record.model.publication &&
      timingSafeEqual(hash(record.model.publication.token), hash(token))
      ? record.model.publication
      : null);
    if (!p)
      throw new SurveyError("not_found");
    const accessError = surveyCollectionAccessError(p, this.now().getTime());
    if (accessError) throw new SurveyError(accessError);
    return p;
  }
  publicGet(token: string) {
    const [orgId, id] = this.locate(token);
    return this.transact(orgId, id, (r) => {
      const p = this.publicRecord(r, token);
      return {
        id,
        title: r.model.title,
        appearance: p.appearance,
        questions: p.questions,
        version: p.version,
        startsAt: p.startsAt,
        expiresAt: p.expiresAt,
        ...this.collectionSettings(p),
      };
    });
  }
  private collectionSettings(publication: NonNullable<SurveyRuntime['publication']>) {
    const parsed = parseSurveyPublicationMarkdown(publication.sourceSnapshot?.documents.publication.markdown ?? '# 发布设置\n');
    if (!parsed.ok) throw new SurveyError('invalid_source', parsed.diagnostics);
    return parsed.settings;
  }
  openPublic(token: string, proof?: string) {
    const [orgId,id]=this.locate(token);
    return this.transact(orgId,id,r=>{
      const p=this.publicRecord(r,token); const settings=this.collectionSettings(p);
      let signedProof: string | undefined;
      let alreadySubmitted=false;
      if(settings.responseLimitScope==='browser') {
        r.browserProofKey ??= randomBytes(32).toString('hex');
        // Do not silently rotate malformed presented proofs to bypass a recorded limit.
        if(proof && !browserProofHash(r.browserProofKey,token,proof)) throw new SurveyError('invalid_browser_proof');
        signedProof=browserProof(r.browserProofKey,token,proof);
        const browserHash=browserProofHash(r.browserProofKey,token,signedProof);
        alreadySubmitted=Object.values(r.receipts).some(receipt=>receipt.browserHash===browserHash);
      }
      return {
        data: {
          id,
          title: p.sourceSnapshot?.compiled.title ?? r.model.title,
          appearance: p.appearance,
          questions: p.questions,
          version: p.version,
          anonymity: r.model.anonymity,
          startsAt: p.startsAt,
          expiresAt: p.expiresAt,
          ...settings,
          alreadySubmitted,
        },
        browserProof: signedProof,
      };
    });
  }
  submit(token: string, input: SurveySubmissionInput, proof?: string) {
    const [orgId, id] = this.locate(token);
    return this.transact(orgId, id, (r, transaction) => {
      const p = this.publicRecord(r, token);
      const fingerprint = hash(JSON.stringify(input)).toString("hex");
      const receiptKey = hash(input.submissionId).toString("hex");
      const receipt = r.receipts[receiptKey];
      const settings=this.collectionSettings(p);
      const browserHash=settings.responseLimitScope==='browser'
        ? browserProofHash(r.browserProofKey ?? '',token,proof) : null;
      if(settings.responseLimitScope==='browser' && !browserHash) throw new SurveyError('invalid_browser_proof');
      if (receipt) {
        if (receipt.hash !== fingerprint || receipt.browserHash && receipt.browserHash !== browserHash)
          throw new SurveyError("submission_conflict");
        return { responseId: receipt.responseId, replayed: true };
      }
      if(browserHash && Object.values(r.receipts).some(receipt=>receipt.browserHash===browserHash)) throw new SurveyError('already_submitted');
      if (
        r.model.responses.length >= 10000 ||
        Buffer.byteLength(JSON.stringify(r)) +
          Buffer.byteLength(JSON.stringify(input)) >
          16 * 1024 * 1024
      )
        throw new SurveyError("capacity_reached");
      const answers = new Map(
        input.answers.map((a) => [a.questionId, a.value]),
      );
      if (
        answers.size !== input.answers.length ||
        input.answers.some(
          (a) => !p.questions.some((q) => q.id === a.questionId),
        )
      )
        throw new SurveyError("invalid_answers");
      const activeQuestions = visibleSurveyQuestions(
        p.questions,
        Object.fromEntries(answers),
      );
      const activeIds = new Set(
        activeQuestions
          .filter((q) => !["description", "page_break"].includes(q.type))
          .map((q) => q.id),
      );
      if (input.answers.some((a) => !activeIds.has(a.questionId)))
        throw new SurveyError("invalid_answers");
      for (const q of activeQuestions) {
        if (validateSurveyAnswer(q, answers.get(q.id)).length)
          throw new SurveyError("invalid_answers");
      }
      const responseId = randomUUID();
      const commit = () => {
        r.model.responses.push({
          id: responseId,
          quality: "normal",
          analysis: "included",
          analysisHistory: [],
          submittedAt: this.now().toISOString(),
          role: input.role,
          companySize: input.companySize,
          durationSeconds: input.durationSeconds,
          answers: input.answers,
          ...("id" in p && typeof p.id === "string"
            ? { collectionBatchId: p.id }
            : r.model.activeCollectionBatchId
              ? { collectionBatchId: r.model.activeCollectionBatchId }
              : {}),
        });
        r.receipts[receiptKey] = { hash: fingerprint, responseId, ...(browserHash ? {browserHash} : {}) };
        r.model.answerRevision++;
        r.model.updatedAt = this.now().toISOString();
        return { responseId, replayed: false };
      };
      const references = activeQuestions
        .filter((q) => q.type === "file" || q.type === "signature")
        .flatMap((q) => {
          const value = answers.get(q.id);
          return Array.isArray(value) && value.length
            ? [{ questionId: q.id, attachmentIds: value }]
            : [];
        });
      if (!references.length) return commit();
      if (!transaction) throw new SurveyError("invalid_answers");
      return transaction
        .claimAttachments({
          publicationVersion: p.version,
          submissionId: input.submissionId,
          uploadSessionToken: input.uploadSessionToken,
          responseId,
          references,
        })
        .then(commit);
    });
  }
}
