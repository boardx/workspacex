import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { expect, it } from 'vitest';
import { ReportFilesController } from '../../src/interface/controllers/report-files.controller';
import { REPORT_FILE_SERVICE, ReportFileError } from '../../src/application/report-files/service';
import { toOrgId } from '../../src/domain/org-id';

it('serves authenticated byte ranges, handles stale If-Range, and rechecks access on resume', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const actor = { orgId: toOrgId('org-test'), userId: 'owner' };
  const bytes = Buffer.from('0123456789');
  const file = { filename: '报告.pdf', mediaType: 'application/pdf', sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') };
  let authorized = true;
  class Fixture {}
  Module({ controllers: [ReportFilesController], providers: [{ provide: REPORT_FILE_SERVICE, useValue: {
    async download(principal: typeof actor, jobId: string,
        selectRange: (total: number, hash: string) => { start: number; end: number } | undefined) {
      expect(principal).toEqual(actor); expect(jobId).toBe(id);
      if (!authorized) throw new ReportFileError('REPORT_NOT_FOUND');
      const range = selectRange(bytes.length, file.sha256);
      return { bytes: range ? bytes.subarray(range.start, range.end + 1) : bytes, file, range };
    },
  } }] })(Fixture);
  const app = await NestFactory.create(Fixture, { logger: false });
  app.use((req: { principal: typeof actor }, _res: unknown, next: () => void) => { req.principal = actor; next(); });
  await app.listen(0, '127.0.0.1');
  try {
    const url = (await app.getUrl()) + '/report-files/' + id + '/download';
    const etag = '"' + file.sha256 + '"';
    const get = (range: string, ifRange = etag) => fetch(url, { headers: { Range: range, 'If-Range': ifRange } });
    const first = await get('bytes=0-3');
    expect(first.status).toBe(206);
    expect(first.headers.get('ETag')).toBe(etag);
    expect(first.headers.get('Content-Range')).toBe('bytes 0-3/10');
    expect(first.headers.get('Content-Length')).toBe('4');
    expect(await first.text()).toBe('0123');
    expect(await (await get('bytes=4-')).text()).toBe('456789');
    expect(await (await get('bytes=-2')).text()).toBe('89');
    const invalid = await get('bytes=10-');
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get('Content-Range')).toBe('bytes */10');
    const stale = await get('bytes=4-', '"stale"');
    expect(stale.status).toBe(200);
    expect(await stale.text()).toBe(bytes.toString());
    authorized = false;
    expect((await get('bytes=4-')).status).toBe(404);
  } finally { await app.close(); }
});
