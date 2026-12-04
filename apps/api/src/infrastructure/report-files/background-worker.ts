import { AsyncResource } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { REPORT_FILE_FORMATS, ReportGeneratedFile, ReportFileJob } from '@repo/contracts/report-files';
import type { FileJob } from '../../application/report-files/job-ports';
import type { ReportFileSourceSnapshot } from '../../application/report-files/ports';
import { PgBackgroundReportStore, type BackgroundReportClaim } from './background-store';

type RenderReport = (format: FileJob['format'], snapshot: ReportFileSourceSnapshot) => Promise<Uint8Array>;
const MAX_ATTEMPTS = 3;
const PARALLEL_EXPORTS = 2;

export class BackgroundReportWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackgroundReportWorker.name);
  private timer?: NodeJS.Timeout;
  private readonly active = new Set<Promise<void>>();

  constructor(private readonly store: PgBackgroundReportStore, private readonly render: RenderReport) {}

  onModuleInit() {
    // Wake from the application lifecycle context, even when insertion happens
    // inside a request-scoped tenant transaction or agent execution context.
    const wake = AsyncResource.bind(() => this.wake());
    this.timer = setInterval(wake, 5_000);
    this.timer.unref();
    this.store.onQueued = wake;
    wake();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.store.onQueued = undefined;
    await Promise.all(this.active);
  }

  private wake() {
    if (!this.timer) return;
    while (this.active.size < PARALLEL_EXPORTS) {
      const task = this.drain().catch(() => this.logger.error('Could not drain the background export queue'))
        .finally(() => this.active.delete(task));
      this.active.add(task);
    }
  }

  private async drain() {
    while (this.timer) {
      const claim = await this.store.claim();
      if (!claim) return;
      await this.process(claim);
    }
  }

  async process(claim: BackgroundReportClaim) {
    const { job, snapshot, downloadFilename } = claim.record;
    const base = { id: job.id, source: job.source, format: job.format, createdAt: job.createdAt };
    if (claim.attempts > MAX_ATTEMPTS) {
      await this.store.finish(claim, { ...base, status: 'failed', errorCode: 'GENERATION_FAILED' });
      return;
    }

    let bytes: Uint8Array;
    try {
      bytes = await this.render(job.format, snapshot);
    } catch {
      if (claim.attempts < MAX_ATTEMPTS) await this.store.retry(claim);
      else await this.store.finish(claim, { ...base, status: 'failed', errorCode: 'GENERATION_FAILED' });
      return;
    }

    const file = ReportGeneratedFile.safeParse({
      filename: downloadFilename, mediaType: REPORT_FILE_FORMATS[job.format].mediaType,
      sizeBytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    if (!file.success) {
      await this.store.finish(claim, { ...base, status: 'failed', errorCode: 'INVALID_FILE' });
      return;
    }
    const succeeded = ReportFileJob.parse({ ...base, status: 'succeeded', renderer: 'background', file: file.data });
    await this.store.finish(claim, succeeded, bytes);
  }
}
