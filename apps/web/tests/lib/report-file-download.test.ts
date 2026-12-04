import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from '@/lib/api-client';
import { downloadReportFile, type ReportFileJobState } from '@/lib/report-files-api';

vi.mock('@/lib/api-client', () => ({
  apiRequest: vi.fn(), apiUrl: (path: string) => path, getStoredSessionToken: () => 'session',
}));
const chunk = 1024 * 1024;
const original = Buffer.alloc(chunk * 2 + 250);
for (let i = 0; i < original.length; i++) original[i] = i % 251;
const sha256 = createHash('sha256').update(original).digest('hex');
const job: ReportFileJobState = { id: 'saved-job', createdAt: '2026-11-01T00:00:00Z', format: 'pdf',
  source: { kind: 'research', id: 'saved-report', reportHash: 'a'.repeat(64), reportVersion: 3 },
  status: 'succeeded', renderer: 'background', file: { filename: 'report.pdf', mediaType: 'application/pdf', sizeBytes: original.length, sha256 } };
const click = vi.fn();
beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ click, remove: vi.fn() }), body: { appendChild: vi.fn() } });
  vi.mocked(apiRequest).mockResolvedValue(job);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it.each(['short body', 'broken stream'])('retries only the interrupted PDF range after a %s and saves the exact file', async failure => {
  const calls: string[] = [];
  const fetcher = vi.fn(async (path: string, request: RequestInit) => {
    expect(path).toBe('/report-files/saved-job/download');
    const headers = new Headers(request.headers);
    expect(headers.get('Authorization')).toBe('Bearer session');
    expect(headers.get('If-Range')).toBe('"' + sha256 + '"');
    const range = headers.get('Range')!;
    calls.push(range);
    const [start, end] = range.slice(6).split('-').map(Number) as [number, number];
    const data = original.subarray(start, end + 1);
    const interrupted = calls.length === 2;
    const delivered = 28_200;
    let deliveredFirstFrame = false;
    const body = interrupted && failure === 'broken stream'
      ? new ReadableStream({ pull(controller) {
          if (!deliveredFirstFrame) { deliveredFirstFrame = true; controller.enqueue(data.subarray(0, delivered)); }
          else controller.error(new TypeError('socket closed'));
        } })
      : new Uint8Array(interrupted ? data.subarray(0, delivered) : data);
    return new Response(body, { status: 206, headers: { 'Content-Type': 'application/pdf',
      ETag: '"' + sha256 + '"', 'Content-Range': `bytes ${start}-${end}/${original.length}` } });
  });
  vi.stubGlobal('fetch', fetcher);
  const artifact = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:download');
  await downloadReportFile(job);
  expect(calls.slice(0, 3)).toEqual([
    `bytes=0-${chunk - 1}`, `bytes=${chunk}-${2 * chunk - 1}`,
    `bytes=${chunk + 28_200}-${chunk + 28_200 + 22_560 - 1}`,
  ]);
  expect(calls.at(-1)).toMatch(new RegExp('-' + (original.length - 1) + '$'));
  expect(vi.mocked(apiRequest)).toHaveBeenCalledTimes(1);
  expect(click).toHaveBeenCalledOnce();
  const blob = artifact.mock.calls[0]![0] as Blob;
  expect(Buffer.from(await blob.arrayBuffer()).equals(original)).toBe(true);
});

it.each([403, 404, 409, 416])('does not retry or publish after a terminal HTTP %i', async status => {
  const fetcher = vi.fn(async () => new Response(null, { status }));
  vi.stubGlobal('fetch', fetcher);
  await expect(downloadReportFile(job)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledOnce(); expect(click).not.toHaveBeenCalled();
});

it('rejects an incorrect Content-Range before appending data', async () => {
  vi.stubGlobal('fetch', async () => new Response('wrong', { status: 206,
    headers: { ETag: '"' + sha256 + '"', 'Content-Range': 'bytes 1-5/10', 'Content-Type': 'application/pdf' } }));
  await expect(downloadReportFile(job)).rejects.toThrow('REPORT_CHANGED');
  expect(click).not.toHaveBeenCalled();
});

it('checks the complete digest even if a proxy returns a full 200 response for a range', async () => {
  const modified = Uint8Array.from(original);
  modified[0] = 255;
  vi.stubGlobal('fetch', async () => new Response(modified, { headers: { 'Content-Type': 'application/pdf' } }));
  await expect(downloadReportFile(job)).rejects.toThrow('INVALID_FILE');
  expect(click).not.toHaveBeenCalled(); expect(apiRequest).not.toHaveBeenCalled();
});

it('observes the saved job and rejects changed source versions before publishing', async () => {
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(original), { headers: { 'Content-Type': 'application/pdf' } }));
  vi.mocked(apiRequest).mockResolvedValue({ ...job, source: { ...job.source, reportVersion: 4 } });
  await expect(downloadReportFile(job)).rejects.toThrow('REPORT_CHANGED');
  expect(apiRequest).toHaveBeenCalledWith('/report-files/saved-job?observeOnly=true', { signal: undefined });
  expect(click).not.toHaveBeenCalled();
});

it('resets the idle deadline on data and resumes exactly after the last frame of a stalled response', async () => {
  vi.useFakeTimers();
  try {
    const cancelled = vi.fn();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(new ReadableStream({ start(controller) { stream = controller; }, cancel: cancelled }), {
        status: 206, headers: { ETag: '"' + sha256 + '"', 'Content-Range': `bytes 0-${chunk - 1}/${original.length}`, 'Content-Type': 'application/pdf' },
      }))
      .mockImplementation(async () => new Response(new Uint8Array(original), { headers: { 'Content-Type': 'application/pdf' } }));
    vi.stubGlobal('fetch', fetcher);
    const result = downloadReportFile(job);
    await vi.advanceTimersByTimeAsync(15_000);
    stream.enqueue(original.subarray(0, 28_200));
    await vi.advanceTimersByTimeAsync(19_999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(cancelled).toHaveBeenCalledOnce();
    expect(new Headers(fetcher.mock.calls[1]![1].headers).get('Range')).toBe('bytes=28200-50759');
    expect(click).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

it('bounds a connection that never receives response headers to three idle windows', async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn((_url: unknown, { signal }: RequestInit) => new Promise<Response>((_resolve, reject) =>
      signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })));
    vi.stubGlobal('fetch', fetcher);
    const checked = expect(downloadReportFile(job)).rejects.toThrow('REPORT_UNAVAILABLE');
    await vi.advanceTimersByTimeAsync(61_000);
    await checked;
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(click).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it.each([408, 520, 521, 522, 523, 524])('recovers from transient gateway HTTP %i', async status => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status })).mockImplementation(
      async () => new Response(new Uint8Array(original), { headers: { 'Content-Type': 'application/pdf' } }));
    vi.stubGlobal('fetch', fetcher);
    const result = downloadReportFile(job);
    await vi.advanceTimersByTimeAsync(250);
    await result;
    expect(fetcher).toHaveBeenCalledTimes(2); expect(click).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

it('propagates user cancellation while stalled without retrying the download', async () => {
  const controller = new AbortController();
  const fetcher = vi.fn(async () => new Response(new ReadableStream({ start() {} }), { headers: { 'Content-Type': 'application/pdf' } }));
  vi.stubGlobal('fetch', fetcher);
  const result = downloadReportFile(job, controller.signal);
  await Promise.resolve();
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetcher).toHaveBeenCalledOnce(); expect(click).not.toHaveBeenCalled();
});
