import { ownedRunCreditFailure } from '../agent-run/run-credit-failure';
import { reportCreditFailure } from './credit-failure';
import { REPORT_EXPORT_RENDER_POLICY, reportDownloadFilename } from './presentation';
import { createHash, randomUUID } from 'node:crypto';
import { ReportFileJob, ReportFileRequest, REPORT_FILE_FORMATS, type ReportFileErrorCode } from '@repo/contracts/report-files';
import type { z } from 'zod';
import { ReportFileSourceError, type ReportFileActor, type ReportFileSourceResolver, type ReportFileSourceSnapshot } from './ports';
import type { FileJob, FileRequest, ReportFileJobStore, ReportFileChatRuntime, ReportFileValidator, StoredReportFileJob } from './job-ports';
export const REPORT_FILE_SERVICE = Symbol('ReportFileService');
export class ReportFileError extends Error {
  constructor(readonly code: z.infer<typeof ReportFileErrorCode>) { super(code); }
}
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
export function reportRenderHash(snapshot: ReportFileSourceSnapshot): string {
  return sha(JSON.stringify([REPORT_EXPORT_RENDER_POLICY,snapshot.title, snapshot.markdown, snapshot.appendixMarkdown ?? '', snapshot.notices, snapshot.projectId]));
}
function automaticPdfRequestId(actor: ReportFileActor, snapshot: ReportFileSourceSnapshot): string {
  const hash = sha(JSON.stringify(['research-pdf', actor.orgId, actor.userId, snapshot.bindingKey, reportRenderHash(snapshot)]));
  return [hash.slice(0, 8), hash.slice(8, 12), '8' + hash.slice(13, 16), '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-');
}
export interface ReportFileServiceDeps {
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
    const job = await this.deps.store.findReusable({ actor, source: { kind, id, reportVersion, reportHash },
      format: 'pdf', bindingKey, renderHash: reportRenderHash(snapshot) });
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
    const previous = await this.deps.store.findByRequest(actor, request.requestId);
    if (previous) {
      if (previous.job.format !== request.format || JSON.stringify(previous.job.source) !== JSON.stringify(request.source) || previous.bindingKey !== snapshot.bindingKey || previous.renderHash !== reportRenderHash(snapshot)) throw new ReportFileError('IDEMPOTENCY_CONFLICT');
      await this.tick(actor, previous.job.id);
      return this.status(actor, previous.job.id);
    }
    const reuseKey = { actor, source: request.source, format: request.format, bindingKey: snapshot.bindingKey, renderHash: reportRenderHash(snapshot) };
    const reusable = await this.deps.store.findReusable(reuseKey);
    if (reusable) {
      const job = await this.status(actor, reusable.job.id);
      if (job.status === "succeeded") await this.download(actor, job.id);
      if (job.status !== "failed") return job;
    }
    const skill = await this.deps.runtime.pin(actor, request.format);
    if (skill.stableName !== REPORT_FILE_FORMATS[request.format].skillStableName) throw new ReportFileError('SKILL_UNAVAILABLE');
    const record: StoredReportFileJob = { actor, downloadFilename:reportDownloadFilename(snapshot.title,request.format), projectId: snapshot.projectId, requestId: request.requestId, bindingKey: snapshot.bindingKey, renderHash: reportRenderHash(snapshot), skill,
      job: { id: (this.deps.newId ?? randomUUID)(), source: request.source, format: request.format, status: 'queued', createdAt: (this.deps.now ?? (() => new Date().toISOString()))() } };
    if (!await this.deps.store.insert(record)) {
      const raced = await this.deps.store.findByRequest(actor, request.requestId);
      if (!raced && !await this.deps.store.findReusable(reuseKey)) throw new ReportFileError('IDEMPOTENCY_CONFLICT');
      return this.start(actor, request);
    }
    await this.tick(actor, record.job.id);
    return this.status(actor, record.job.id);
  }
  async status(actor: ReportFileActor, id: string, options: { observeOnly?: boolean } = {}): Promise<FileJob> {
    let record = await this.readCurrent(actor, id);
    if (!options.observeOnly && !record.runId && record.job.status !== 'failed') {
      await this.tick(actor, id);
      record = await this.readCurrent(actor, id);
    }
    if (!record.runId || record.job.status === 'failed' && record.job.errorCode !== 'GENERATION_FAILED' || record.job.status === 'succeeded') return ReportFileJob.parse(record.job);
    const legacyFailure = record.job.status === 'failed';
    const result = await this.deps.runtime.read(record, options);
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
  async download(actor: ReportFileActor, id: string) {
    const record = await this.readCurrent(actor, id);
    if (record.job.status !== 'succeeded' || !record.attachmentId) throw new ReportFileError('REPORT_UNAVAILABLE');
    let content;
    try { content = await this.deps.runtime.download(record); }
    catch(error) {
      if(error instanceof ReportFileError && error.code==='INVALID_FILE') {
        await this.readCurrent(actor,id); await this.deps.store.invalidateFile(record);
        throw new ReportFileError('STORAGE_UNAVAILABLE');
      }
      throw error;
    }
    const file = record.job.file;
    if (content.filename !== file.filename || content.mime !== file.mediaType || content.bytes.byteLength !== file.sizeBytes || sha(content.bytes) !== file.sha256) {
      await this.readCurrent(actor,id); await this.deps.store.invalidateFile(record);
      throw new ReportFileError('STORAGE_UNAVAILABLE');
    }
    await this.readCurrent(actor, id);
    return { bytes: content.bytes, file };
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
  private matchRecord(snapshot: ReportFileSourceSnapshot, record: StoredReportFileJob) {
    this.matchRequest(snapshot, record.job.source);
    if (snapshot.bindingKey !== record.bindingKey || reportRenderHash(snapshot) !== record.renderHash) throw new ReportFileError('REPORT_CHANGED');
  }
  /** Initialization lease protects only the linkage; it never executes or meters a model. */
  async tick(actor: ReportFileActor, id: string) {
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
