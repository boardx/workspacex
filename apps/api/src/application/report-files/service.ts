import { ownedRunCreditFailure } from '../agent-run/run-credit-failure';
import { reportCreditFailure } from './credit-failure';
import { REPORT_EXPORT_RENDER_POLICY, reportDownloadFilename } from './presentation';
import { createHash, randomUUID } from 'node:crypto';
import { ReportFileJob, ReportFileRequest, REPORT_FILE_FORMATS, type ReportFileErrorCode } from '@repo/contracts/report-files';
import type { z } from 'zod';
import { ReportFileSourceError, type ReportFileActor, type ReportFileSourceResolver, type ReportFileSourceSnapshot } from './ports';
import type { FileJob, FileRequest, ReportFileJobStore, ReportFileChatRuntime, ReportFileValidator, StoredReportFileJob } from './job-ports';
import type { BackgroundReportStore, BackgroundReportRecord, ReportFileByteRange } from './background-ports';
export const REPORT_FILE_SERVICE = Symbol('ReportFileService');
export class ReportFileError extends Error {
  constructor(readonly code: z.infer<typeof ReportFileErrorCode>) { super(code); }
}
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
export function reportRenderHash(snapshot: ReportFileSourceSnapshot, format: FileRequest['format']): string {
  const policy = snapshot.kind === 'research' && format === 'pdf'
    ? REPORT_EXPORT_RENDER_POLICY + '-research-citations-v1' : REPORT_EXPORT_RENDER_POLICY;
  return sha(JSON.stringify([policy, snapshot.title, snapshot.markdown, snapshot.appendixMarkdown ?? '', snapshot.notices, snapshot.projectId]));
}
function automaticPdfRequestId(actor: ReportFileActor, snapshot: ReportFileSourceSnapshot): string {
  const hash = sha(JSON.stringify(['research-pdf', actor.orgId, actor.userId, snapshot.bindingKey, reportRenderHash(snapshot, 'pdf')]));
  return [hash.slice(0, 8), hash.slice(8, 12), '8' + hash.slice(13, 16), '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-');
}
export interface ReportFileServiceDeps {
  readonly background?: BackgroundReportStore;
  readonly store: ReportFileJobStore;
  readonly runtime: ReportFileChatRuntime;
  readonly validator: ReportFileValidator;
  readonly sources: readonly ReportFileSourceResolver[];
  readonly newId?: () => string;
  readonly now?: () => string;
}
/** Report-version binding only. Existing Chat/AgentRun owns execution, permissions, billing and files. */
export class ReportFileService {
  constructor(private readonly deps: ReportFileServiceDeps) {}
  async source(actor: ReportFileActor, source: Pick<FileRequest['source'], 'kind' | 'id'>): Promise<ReportFileSourceSnapshot> {
    const resolver = this.deps.sources.find(item => item.kind === source.kind);
    if (!resolver) throw new ReportFileError('REPORT_UNAVAILABLE');
    const result = await resolver.read(actor, source.id);
    if (result.kind !== source.kind || result.id !== source.id || !result.markdown.trim() || sha(result.markdown) !== result.reportHash) throw new ReportFileError('REPORT_UNAVAILABLE');
    return result;
  }
  async existingPdfId(actor: ReportFileActor, snapshot: ReportFileSourceSnapshot) {
    const { kind, id, reportVersion, reportHash, bindingKey } = snapshot;
    const background = this.deps.background;
    if (background) {
      const key = { actor, source: { kind, id, reportVersion, reportHash }, format: 'pdf' as const, bindingKey, renderHash: reportRenderHash(snapshot, 'pdf') };
      const found = await background.findReusable(key) ?? await background.findByRequest(actor, automaticPdfRequestId(actor, snapshot));
      if (found) return found.job.id;
    }
    const job = await this.deps.store.findReusable({ actor, source: { kind, id, reportVersion, reportHash },
      format: 'pdf', bindingKey, renderHash: reportRenderHash(snapshot, 'pdf') });
    if (job) return job.job.id;
    const automatic = await this.deps.store.findByRequest(actor, automaticPdfRequestId(actor, snapshot));
    return automatic?.job.id;
  }
  async prepareResearchPdf(actor: ReportFileActor, id: string, version: number) {
    const snapshot = await this.source(actor, { kind: 'research', id });
    if (snapshot.reportVersion !== version) return;
    const source = { kind: snapshot.kind, id, reportVersion: version, reportHash: snapshot.reportHash };
    // A replay of a completed research command must not retry a failed, potentially billed export.
    return this.start(actor, { source, format: 'pdf', requestId: automaticPdfRequestId(actor, snapshot) });
  }
  async start(actor: ReportFileActor, raw: FileRequest): Promise<FileJob> {
    const request = ReportFileRequest.parse(raw);
    const snapshot = await this.source(actor, request.source);
    this.matchRequest(snapshot, request.source);
    const renderHash = reportRenderHash(snapshot, request.format);
    if (this.deps.background) {
      const legacy = await this.deps.store.findByRequest(actor, request.requestId);
      if (legacy) {
        if (legacy.job.format !== request.format || legacy.job.source.id !== request.source.id ||
            legacy.job.source.kind !== request.source.kind || legacy.job.source.reportVersion !== request.source.reportVersion ||
            legacy.job.source.reportHash !== request.source.reportHash || legacy.bindingKey !== snapshot.bindingKey ||
            legacy.renderHash !== renderHash) throw new ReportFileError('IDEMPOTENCY_CONFLICT');
        return this.status(actor, legacy.job.id, { observeOnly: true });
      }
      return this.enqueue(this.deps.background, actor, request, snapshot, renderHash);
    }
    const previous = await this.deps.store.findByRequest(actor, request.requestId);
    if (previous) {
      if (previous.job.format !== request.format || JSON.stringify(previous.job.source) !== JSON.stringify(request.source) || previous.bindingKey !== snapshot.bindingKey || previous.renderHash !== renderHash) throw new ReportFileError('IDEMPOTENCY_CONFLICT');
      await this.tick(actor, previous.job.id);
      return this.status(actor, previous.job.id);
    }
    const reuseKey = { actor, source: request.source, format: request.format, bindingKey: snapshot.bindingKey, renderHash };
    const reusable = await this.deps.store.findReusable(reuseKey);
    if (reusable) {
      const job = await this.status(actor, reusable.job.id);
      if (job.status === "succeeded") await this.download(actor, job.id);
      if (job.status !== "failed") return job;
    }
    const skill = await this.deps.runtime.pin(actor, request.format);
    if (skill.stableName !== REPORT_FILE_FORMATS[request.format].skillStableName) throw new ReportFileError('SKILL_UNAVAILABLE');
    const record: StoredReportFileJob = { actor, downloadFilename:reportDownloadFilename(snapshot.title,request.format), projectId: snapshot.projectId, requestId: request.requestId, bindingKey: snapshot.bindingKey, renderHash, skill,
      job: { id: (this.deps.newId ?? randomUUID)(), source: request.source, format: request.format, status: 'queued', createdAt: (this.deps.now ?? (() => new Date().toISOString()))() } };
    if (!await this.deps.store.insert(record)) {
      const raced = await this.deps.store.findByRequest(actor, request.requestId);
      if (!raced && !await this.deps.store.findReusable(reuseKey)) throw new ReportFileError('IDEMPOTENCY_CONFLICT');
      return this.start(actor, request);
    }
    await this.tick(actor, record.job.id);
    return this.status(actor, record.job.id);
  }
  private async enqueue(store: BackgroundReportStore, actor: ReportFileActor, request: FileRequest, snapshot: ReportFileSourceSnapshot, renderHash: string): Promise<FileJob> {
    const { source, format, requestId } = request;
    const key = { actor, source, format, bindingKey: snapshot.bindingKey, renderHash };
    const record: BackgroundReportRecord = { actor, snapshot, requestId, bindingKey: snapshot.bindingKey, renderHash,
      downloadFilename: reportDownloadFilename(snapshot.title, format),
      job: { id: (this.deps.newId ?? randomUUID)(), source, format, status: 'queued', createdAt: (this.deps.now ?? (() => new Date().toISOString()))() } };
    for (let attempt = 0; attempt < 2; attempt++) {
      const previous = await store.findByRequest(actor, requestId);
      if (previous) {
        if (previous.job.format !== format || previous.bindingKey !== key.bindingKey || previous.renderHash !== renderHash ||
            previous.job.source.kind !== source.kind || previous.job.source.id !== source.id ||
            previous.job.source.reportVersion !== source.reportVersion || previous.job.source.reportHash !== source.reportHash) throw new ReportFileError('IDEMPOTENCY_CONFLICT');
        return ReportFileJob.parse(previous.job);
      }
      const reusable = await store.findReusable(key);
      if (reusable) return ReportFileJob.parse(reusable.job);
      if (attempt === 0 && await store.insert(record)) return record.job;
    }
    throw new ReportFileError('IDEMPOTENCY_CONFLICT');
  }
  private async backgroundRecord(actor: ReportFileActor, id: string) {
    const record = await this.deps.background?.get(actor, id);
    if (record) {
      if (record.actor.userId !== actor.userId || record.actor.orgId !== actor.orgId) throw new ReportFileError('REPORT_NOT_FOUND');
      this.matchRecord(await this.source(actor, record.job.source), record);
    }
    return record;
  }
  async status(actor: ReportFileActor, id: string, options: { observeOnly?: boolean } = {}): Promise<FileJob> {
    const background = await this.backgroundRecord(actor, id);
    if (background) return ReportFileJob.parse(background.job);
    let record = await this.readCurrent(actor, id);
    if (this.deps.background && !record.runId && (record.job.status === 'queued' || record.job.status === 'running')) {
      const { id: jobId, source, format, createdAt } = record.job;
      return ReportFileJob.parse({ id: jobId, source, format, createdAt, status: 'failed', errorCode: 'GENERATION_FAILED' });
    }
    if (!this.deps.background && !options.observeOnly && !record.runId && record.job.status !== 'failed') {
      await this.tick(actor, id);
      record = await this.readCurrent(actor, id);
    }
    if (!record.runId || record.job.status === 'failed' && record.job.errorCode !== 'GENERATION_FAILED' || record.job.status === 'succeeded') return ReportFileJob.parse(record.job);
    const legacyFailure = record.job.status === 'failed';
    const result = await this.deps.runtime.read(record, this.deps.background ? { observeOnly: true } : options);
    // Historical generic failures may recover guidance, never resume or resurrect execution.
    if (legacyFailure && (result.status !== 'failed' || !reportCreditFailure(actor, result.errorCode, result.creditFailure))) return ReportFileJob.parse(record.job);
    record = { ...record, job: ReportFileJob.parse({ ...record.job, ...(result.execution ? { execution: result.execution } : {}) }) };
    if (result.status === 'pending') return ReportFileJob.parse(record.job);
    if (result.status === 'failed') {
      record = { ...record, job: { ...record.job, status: 'failed',
        ...(reportCreditFailure(actor, result.errorCode, result.creditFailure) ?? { errorCode: 'GENERATION_FAILED' as const }) } };
    } else {
      const snapshot = await this.source(actor, record.job.source);
      this.matchRecord(snapshot, record);
      try {
        await this.deps.validator.validate(record.job.format, result.bytes, snapshot);
        record = { ...record, attachmentId: result.attachmentId, job: ReportFileJob.parse({ ...record.job, status: 'succeeded', skill: record.skill,
          file: { filename: result.filename, mediaType: REPORT_FILE_FORMATS[record.job.format].mediaType, sizeBytes: result.bytes.byteLength, sha256: sha(result.bytes) } }) };
      } catch {
        record = { ...record, job: { ...record.job, status: 'failed', errorCode: 'INVALID_FILE' } };
      }
    }
    await this.readCurrent(actor, id);
    if (!await this.deps.store.update(record)) {
      // A missed CAS cannot make an in-memory failure look durably retained.
      return ReportFileJob.parse((await this.readCurrent(actor, id)).job);
    }
    return ReportFileJob.parse((await this.readCurrent(actor, id)).job);
  }
  async download(actor: ReportFileActor, id: string, selectRange?: (sizeBytes: number, sha256: string) => ReportFileByteRange | undefined) {
    const background = await this.backgroundRecord(actor, id);
    if (background) {
      if (background.job.status !== 'succeeded') throw new ReportFileError('REPORT_UNAVAILABLE');
      const file = background.job.file;
      const range = selectRange?.(file.sizeBytes, file.sha256);
      const bytes = await this.deps.background!.bytes(actor, id, range && { ...range, sizeBytes: file.sizeBytes });
      const expectedLength = range ? range.end - range.start + 1 : file.sizeBytes;
      if (!bytes || bytes.byteLength !== expectedLength || (expectedLength === file.sizeBytes && sha(bytes) !== file.sha256)) {
        throw new ReportFileError('STORAGE_UNAVAILABLE');
      }
      const current = await this.backgroundRecord(actor, id);
      if (!current) throw new ReportFileError('REPORT_NOT_FOUND');
      if (current.job.status !== 'succeeded' || current.job.file.sha256 !== file.sha256) throw new ReportFileError('REPORT_CHANGED');
      return { bytes, file, range };
    }
    const record = await this.readCurrent(actor, id);
    if (record.job.status !== 'succeeded' || !record.attachmentId) throw new ReportFileError('REPORT_UNAVAILABLE');
    const file = record.job.file;
    const range = selectRange?.(file.sizeBytes, file.sha256);
    let content;
    try { content = await this.deps.runtime.download(record); }
    catch(error) {
      if(error instanceof ReportFileError && error.code==='INVALID_FILE') {
        await this.readCurrent(actor,id); await this.deps.store.invalidateFile(record);
        throw new ReportFileError('STORAGE_UNAVAILABLE');
      }
      throw error;
    }
    if (content.filename !== file.filename || content.mime !== file.mediaType || content.bytes.byteLength !== file.sizeBytes || sha(content.bytes) !== file.sha256) {
      await this.readCurrent(actor,id); await this.deps.store.invalidateFile(record);
      throw new ReportFileError('STORAGE_UNAVAILABLE');
    }
    await this.readCurrent(actor, id);
    return { bytes: range ? content.bytes.subarray(range.start, range.end + 1) : content.bytes, file, range };
  }
  private async readCurrent(actor: ReportFileActor, id: string) {
    const record = await this.deps.store.get(actor, id);
    if (!record || record.actor.orgId !== actor.orgId || record.actor.userId !== actor.userId) throw new ReportFileError('REPORT_NOT_FOUND');
    const snapshot = await this.source(actor, record.job.source);
    this.matchRecord(snapshot, record);
    if (record.job.status === 'failed') {
      const failure = reportCreditFailure(actor, record.job.errorCode, record.job.creditFailure);
      if (failure) {
        const { creditFailure: _discarded, ...job } = record.job;
        return { ...record, job: { ...job, ...failure } };
      }
    }
    return record;
  }
  private matchRequest(snapshot: ReportFileSourceSnapshot, source: FileRequest['source']) {
    if (source.reportVersion !== snapshot.reportVersion || source.reportHash !== snapshot.reportHash) throw new ReportFileError('REPORT_CHANGED');
  }
  private matchRecord(snapshot: ReportFileSourceSnapshot, record: Pick<StoredReportFileJob, "job" | "bindingKey" | "renderHash">) {
    this.matchRequest(snapshot, record.job.source);
    if (snapshot.bindingKey !== record.bindingKey || reportRenderHash(snapshot, record.job.format) !== record.renderHash) throw new ReportFileError('REPORT_CHANGED');
  }
  /** Initialization lease protects only the linkage; it never executes or meters a model. */
  async tick(actor: ReportFileActor, id: string) {
    if (this.deps.background) return;
    const current = await this.readCurrent(actor, id);
    if (current.runId || current.job.status === 'failed' || current.job.status === 'succeeded') return;
    const claim = await this.deps.store.claim(actor, id);
    if (!claim) return;
    let threadId = claim.record.threadId;
    try {
      const snapshot = await this.source(actor, claim.record.job.source);
      this.matchRecord(snapshot, claim.record);
      const link = await this.deps.runtime.accept(claim.record, snapshot, async value => {
        if (!await this.deps.store.saveThread(claim, value)) throw new ReportFileError('GENERATION_FAILED');
        threadId = value;
      });
      await this.readCurrent(actor, id);
      await this.deps.store.finish(claim, { ...claim.record, ...link, job: { ...claim.record.job, status: 'running', execution: { ...link, status: 'queued' } } });
    } catch (error) {
      const failure = ownedRunCreditFailure(error, actor.userId, actor.orgId);
      const code = failure?.code ?? (error instanceof ReportFileError || error instanceof ReportFileSourceError ? error.code : 'GENERATION_FAILED');
      await this.deps.store.finish(claim, { ...claim.record, threadId, job: { ...claim.record.job, status: 'failed', errorCode: code,
        ...(failure?.creditFailure ? { creditFailure: failure.creditFailure } : {}) } });
    }
  }
}
