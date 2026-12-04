import { ReportFileJob, ReportFileRequest, ReportFileSourceInfo, REPORT_FILE_FORMATS } from '@repo/contracts/report-files';
import type { z } from 'zod';
import { apiRequest, apiUrl, getStoredSessionToken } from './api-client';
export type ReportFileSource = z.infer<typeof ReportFileRequest>['source'];
export type ReportFileFormat = z.infer<typeof ReportFileRequest>['format'];
export type ReportFileJobState = z.infer<typeof ReportFileJob>;
export async function getReportFileSource(source: Pick<ReportFileSource, 'kind' | 'id'>, signal?: AbortSignal) {
  return ReportFileSourceInfo.parse(await apiRequest(`/report-files/sources/${source.kind}/${encodeURIComponent(source.id)}`, { signal }));
}
export async function generateReportFile(source: ReportFileSource, format: ReportFileFormat, requestId: string, signal?: AbortSignal) {
  return ReportFileJob.parse(await apiRequest('/report-files', { method: 'POST', body: ReportFileRequest.parse({ source, format, requestId }), signal }));
}
export async function getReportFileJob(id: string, signal?: AbortSignal, options?: { observeOnly?: boolean }) {
  return ReportFileJob.parse(await apiRequest(`/report-files/${encodeURIComponent(id)}${options?.observeOnly ? "?observeOnly=true" : ""}`, { signal }));
}
const DOWNLOAD_CHUNK_BYTES = 1024 * 1024;
const MIN_CHUNK_BYTES = 16 * 1024;
type FinishedJob = Extract<ReportFileJobState, { status: 'succeeded' }>;

/** Keep each successfully read byte, including the prefix of an interrupted
 * stream. The published file digest is checked before the Blob is exposed. */
async function readReportBytes(job: FinishedJob, signal?: AbortSignal) {
  const total = job.file.sizeBytes;
  const bytes = new Uint8Array(total);
  const etag = '"' + job.file.sha256 + '"';
  let offset = 0, chunkSize = DOWNLOAD_CHUNK_BYTES, failures = 0, completeRanges = 0;
  while (offset < total) {
    signal?.throwIfAborted();
    if (failures) {
      await new Promise(resolve => setTimeout(resolve, failures * 250));
      signal?.throwIfAborted();
    }
    const start = offset;
    const end = Math.min(start + chunkSize, total) - 1;
    const ranged = start > 0 || end < total - 1;
    const token = getStoredSessionToken();
    if (!token) throw new Error('REPORT_NOT_FOUND');
    let response: Response | undefined;
    try {
      response = await fetch(apiUrl(`/report-files/${encodeURIComponent(job.id)}/download`), {
        credentials: 'include', signal,
        headers: { Authorization: `Bearer ${token}`, ...(ranged ? { Range: `bytes=${start}-${end}`, 'If-Range': etag } : {}) },
      });
    } catch { signal?.throwIfAborted(); }
    if (response && ![502, 503, 504].includes(response.status)) {
      if ((response.status !== 200 && response.status !== 206) ||
          response.headers.get('Content-Type')?.split(';')[0] !== REPORT_FILE_FORMATS[job.format].mediaType) throw new Error('REPORT_UNAVAILABLE');
      const partial = response.status === 206;
      const receivedTag = response.headers.get('ETag');
      if ((partial || receivedTag !== null) && receivedTag !== etag) throw new Error('REPORT_CHANGED');
      if (partial && (!ranged || response.headers.get('Content-Range') !== `bytes ${start}-${end}/${total}`)) throw new Error('REPORT_CHANGED');

      // A proxy can ignore Range and start a 200 response at byte zero.
      let position = partial ? start : 0;
      const limit = partial ? end + 1 : total;
      const reader = response.body?.getReader();
      if (reader) {
        try {
          while (true) {
            let frame: ReadableStreamReadResult<Uint8Array>;
            try { frame = await reader.read(); }
            catch { signal?.throwIfAborted(); break; }
            if (frame.done) break;
            if (position + frame.value.byteLength > limit) {
              await reader.cancel();
              throw new Error('INVALID_FILE');
            }
            bytes.set(frame.value, position);
            position += frame.value.byteLength;
          }
        } finally { reader.releaseLock(); }
      }
      offset = Math.max(offset, position);
      if (position === limit) {
        failures = 0;
        // Probe for a recovered connection after consecutive complete ranges.
        if (++completeRanges >= 3) {
          chunkSize = Math.min(DOWNLOAD_CHUNK_BYTES, chunkSize * 2);
          completeRanges = 0;
        }
        continue;
      }
    } else {
      await response?.body?.cancel();
    }
    completeRanges = 0;
    const received = offset - start;
    // A connection that cuts off at e.g. 28 KiB can serve the next 22 KiB
    // range. Bound repeated failures that advance by only a few bytes.
    chunkSize = Math.max(MIN_CHUNK_BYTES, Math.floor(received ? received * 0.8 : chunkSize / 2));
    failures = received >= MIN_CHUNK_BYTES ? 0 : failures + 1;
    if (failures >= 3) throw new Error('REPORT_UNAVAILABLE');
  }
  return bytes;
}

export async function downloadReportFile(job: ReportFileJobState, signal?: AbortSignal): Promise<void> {
  if (job.status !== 'succeeded') throw new Error('REPORT_UNAVAILABLE');
  const bytes = await readReportBytes(job, signal);
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  if (bytes.byteLength !== job.file.sizeBytes || digest !== job.file.sha256) throw new Error('INVALID_FILE');
  const current = await getReportFileJob(job.id, signal, { observeOnly: true });
  if (current.id !== job.id || current.source.kind !== job.source.kind || current.source.id !== job.source.id ||
      current.source.reportVersion !== job.source.reportVersion || current.source.reportHash !== job.source.reportHash ||
      current.status !== 'succeeded' || current.file.sha256 !== job.file.sha256) throw new Error('REPORT_CHANGED');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const url = URL.createObjectURL(new Blob([bytes], { type: job.file.mediaType }));
  const link = document.createElement('a'); link.href = url; link.download = job.file.filename;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
