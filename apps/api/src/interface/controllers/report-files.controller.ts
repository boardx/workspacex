import { BadRequestException, Body, ConflictException, Controller, Get, Headers, HttpException, Inject, NotFoundException, Param, Post, Query, Res, ServiceUnavailableException } from '@nestjs/common';
import type { Response } from 'express';
import { ReportFileRequest, ReportFileSourceKind, ReportFileSourceInfo, ReportFileStatusQuery, operations } from '@repo/contracts/report-files';
import type { Principal } from '../../domain/principal';
import { assertPrincipal } from '../../domain/principal';
import { CurrentPrincipal } from '../current-principal.decorator';
import { REPORT_FILE_SERVICE, ReportFileError, type ReportFileService } from '../../application/report-files/service';
import { ReportFileSourceError } from '../../application/report-files/ports';
// Only one contiguous byte range is needed for resumable downloads.
function byteRange(header: string, total: number): [number, number] | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  return start <= end && start < total ? [start, end] : undefined;
}

@Controller()
export class ReportFilesController {
  constructor(@Inject(REPORT_FILE_SERVICE) private readonly service: ReportFileService) {}
  private actor(principal: Principal) { assertPrincipal(principal); return { orgId: principal.orgId, userId: principal.userId }; }
  private async invoke<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 416) throw error;
      const code = error instanceof ReportFileError || error instanceof ReportFileSourceError ? error.code : 'GENERATION_FAILED';
      if (code === 'REPORT_NOT_FOUND') throw new NotFoundException({ reasonCode: code });
      if (code === 'REPORT_CHANGED' || code === 'IDEMPOTENCY_CONFLICT') throw new ConflictException({ reasonCode: code });
      throw new ServiceUnavailableException({ reasonCode: code });
    }
  }
  @Get(operations.source.path)
  async source(@CurrentPrincipal() principal: Principal, @Param('kind') kind: unknown, @Param('id') id: string) {
    const actor = this.actor(principal); const parsed = ReportFileSourceKind.safeParse(kind);
    if (!parsed.success || !id || id.length > 256) throw new BadRequestException();
    const source = await this.invoke(() => this.service.source(actor, { kind: parsed.data, id }));
    return ReportFileSourceInfo.parse({ kind: source.kind, id: source.id, title: source.title, reportVersion: source.reportVersion,
      existingPdfId: source.kind === 'research' ? await this.invoke(() => this.service.existingPdfId(actor, source)) : undefined, reportHash: source.reportHash, notices: source.notices });
  }
  @Post(operations.generate.path)
  async generate(@CurrentPrincipal() principal: Principal, @Body() raw: unknown) {
    const actor = this.actor(principal); const parsed = ReportFileRequest.safeParse(raw);
    if (!parsed.success) throw new BadRequestException();
    return this.invoke(() => this.service.start(actor, parsed.data));
  }
  @Get(operations.status.path)
  async status(@CurrentPrincipal() principal: Principal, @Param('jobId') id: string, @Query() raw: unknown = {}) {
    const parsed = ReportFileStatusQuery.safeParse(raw); if (!parsed.success) throw new BadRequestException();
    const actor = this.actor(principal); if (!/^[a-f0-9-]{36}$/i.test(id)) throw new BadRequestException();
    return this.invoke(() => this.service.status(actor, id, { observeOnly: parsed.data.observeOnly === 'true' }));
  }
  @Get(operations.download.path)
  async download(@CurrentPrincipal() principal: Principal, @Param('jobId') id: string, @Res() response: Response,
    @Headers('range') range?: string, @Headers('if-range') ifRange?: string) {
    const actor = this.actor(principal); if (!/^[a-f0-9-]{36}$/i.test(id)) throw new BadRequestException();
    const { bytes, file, range: selected } = await this.invoke(() => this.service.download(actor, id, (total, hash) => {
      if (!range || (ifRange && ifRange !== '"' + hash + '"')) return undefined;
      const selection = byteRange(range, total);
      if (selection) return { start: selection[0], end: selection[1] };
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('Content-Range', 'bytes */' + total);
      throw new HttpException('Requested range not satisfiable', 416);
    }));
    const etag = '"' + file.sha256 + '"';
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('ETag', etag);
    response.setHeader('Content-Type', file.mediaType);
    response.setHeader('Cache-Control', 'private, no-store'); response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Disposition', `attachment; filename="report${file.filename.slice(file.filename.lastIndexOf('.'))}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
    if (selected) {
      response.append('Access-Control-Expose-Headers', 'Content-Range, ETag');
      response.setHeader('Content-Range', `bytes ${selected.start}-${selected.end}/${file.sizeBytes}`);
      response.status(206);
    }
    response.setHeader('Content-Length', String(bytes.byteLength));
    response.send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  }
}
