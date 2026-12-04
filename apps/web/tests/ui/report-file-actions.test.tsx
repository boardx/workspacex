import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi, beforeEach } from 'vitest';
import { ReportFileActions } from '@/components/report-files/report-file-actions';
import { generateReportFile, downloadReportFile, getReportFileJob } from '@/lib/report-files-api';
vi.mock('@/lib/report-files-api', () => ({ generateReportFile: vi.fn(), getReportFileJob: vi.fn(), downloadReportFile: vi.fn() }));
const source = { kind: 'interview' as const, id: 'interview-1', reportVersion: 1, reportHash: 'a'.repeat(64) };
const success = { id: 'job-1', source, format: 'pdf' as const, createdAt: '2026-10-13T00:00:00Z', status: 'succeeded' as const,
  skill: { stableName: 'pdf-create', versionId: 'skill-v1', digest: 'b'.repeat(64) },
  file: { filename: 'report.pdf', mediaType: 'application/pdf', sizeBytes: 300, sha256: 'c'.repeat(64) } };
beforeEach(() => { vi.resetAllMocks(); window.sessionStorage.clear(); });
it('invokes the product generation API and exposes download only after verified success', async () => {
  vi.mocked(generateReportFile).mockResolvedValue(success);
  render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  const download = await screen.findByRole('button', { name: '下载 PDF' });
  expect(generateReportFile).toHaveBeenCalledWith(source, 'pdf', expect.any(String), expect.any(AbortSignal));
  expect(downloadReportFile).toHaveBeenCalledTimes(1);
  fireEvent.click(download);
  expect(downloadReportFile).toHaveBeenCalledWith(success, expect.any(AbortSignal));
});
it('discards a late old-version completion and never offers its download after regeneration', async () => {
  let complete!: (value: typeof success) => void;
  vi.mocked(generateReportFile).mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  const { rerender } = render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  rerender(<ReportFileActions source={{ ...source, reportVersion: 2, reportHash: 'd'.repeat(64) }} />);
  await act(async () => complete(success));
  expect(screen.queryByRole('button', { name: '下载 PDF' })).not.toBeInTheDocument();
  expect(downloadReportFile).not.toHaveBeenCalled();
});
it('shows retry without a download for a failed job', async () => {
  vi.mocked(generateReportFile).mockResolvedValue({ id: success.id, source, format: 'pdf', createdAt: success.createdAt, status: 'failed', errorCode: 'INVALID_FILE' });
  render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('文件生成失败');
  expect(screen.getByRole('button', { name: '重新生成 PDF' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '下载 PDF' })).not.toBeInTheDocument();
});
it('shows the real Chat permission route while keeping an unfinished run unavailable for download', async () => {
  vi.mocked(generateReportFile).mockResolvedValue({ id: success.id, source, format: 'pdf', createdAt: success.createdAt, status: 'running',
    execution: { runId: 'real-run', threadId: 'real-report-thread', status: 'awaiting_tool_permission' } });
  const { unmount } = render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  const link = await screen.findByRole('link', { name: '打开对话继续' });
  expect(link).toHaveAttribute('href', '/chat/real-report-thread');
  expect(screen.queryByRole('button', { name: '下载 PDF' })).not.toBeInTheDocument();
  expect(downloadReportFile).not.toHaveBeenCalled();
  unmount();
});
it('checks an awaiting-permission job again instead of creating another conversion',async()=>{
 const {getReportFileJob}=await import('@/lib/report-files-api');
 vi.mocked(generateReportFile).mockResolvedValue({id:success.id,source,format:'pdf',createdAt:success.createdAt,status:'running',execution:{runId:'real-run',threadId:'real-thread',status:'awaiting_tool_permission'}});
 vi.mocked(getReportFileJob).mockResolvedValue(success);
 render(<ReportFileActions source={source}/>);
 fireEvent.click(screen.getByRole('button',{name:'生成 PDF'}));
 fireEvent.click(await screen.findByRole('button',{name:'查看 PDF 进度'}));
 await screen.findByRole('button',{name:'下载 PDF'});
 expect(generateReportFile).toHaveBeenCalledTimes(1);expect(getReportFileJob).toHaveBeenCalledWith(success.id,expect.any(AbortSignal));expect(downloadReportFile).toHaveBeenCalledTimes(1);
});
it('retrieves a server-cached current file after remount and downloads without another click',async()=>{
 vi.mocked(generateReportFile).mockResolvedValue(success);
 const view=render(<ReportFileActions source={source}/>);fireEvent.click(screen.getByRole('button',{name:'生成 PDF'}));await screen.findByRole('button',{name:'下载 PDF'});view.unmount();
 vi.mocked(getReportFileJob).mockResolvedValue(success);
 render(<ReportFileActions source={source}/>);await screen.findByRole('button',{name:'下载 PDF'});
 expect(generateReportFile).toHaveBeenCalledTimes(1);expect(downloadReportFile).toHaveBeenCalledTimes(1);
});
it('stops long polling with a resumable job instead of leaving an endless spinner',async()=>{
 const {getReportFileJob}=await import('@/lib/report-files-api');
 const running={id:success.id,source,format:'pdf' as const,createdAt:success.createdAt,status:'running' as const};
 vi.useFakeTimers();
 const view=render(<ReportFileActions source={source}/>);
 try {
  vi.mocked(generateReportFile).mockResolvedValue(running);vi.mocked(getReportFileJob).mockResolvedValue(running);
  fireEvent.click(screen.getByRole('button',{name:'生成 PDF'}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(302000);});
  expect(screen.getByRole('button',{name:'查看 PDF 进度'})).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('任务仍在处理中');
  expect(generateReportFile).toHaveBeenCalledTimes(1);expect(downloadReportFile).not.toHaveBeenCalled();
 } finally {view.unmount();vi.useRealTimers();}
});
it('refreshes a broken cached file status before offering a new generation',async()=>{
 const {getReportFileJob}=await import('@/lib/report-files-api');
 vi.mocked(generateReportFile).mockResolvedValue(success);vi.mocked(downloadReportFile).mockRejectedValueOnce(new Error('invalid cached file'));
 vi.mocked(getReportFileJob).mockResolvedValue({id:success.id,source,format:'pdf',createdAt:success.createdAt,status:'failed',errorCode:'INVALID_FILE'});
 render(<ReportFileActions source={source}/>);fireEvent.click(screen.getByRole('button',{name:'生成 PDF'}));
 const retry=await screen.findByRole('button',{name:'重新生成 PDF'});fireEvent.click(retry);
 await screen.findByRole('button',{name:'下载 PDF'});expect(generateReportFile).toHaveBeenCalledTimes(2);
});
it('keeps an existing file on a transient download and status outage',async()=>{
 const {getReportFileJob}=await import('@/lib/report-files-api');
 vi.mocked(generateReportFile).mockResolvedValue(success);vi.mocked(downloadReportFile).mockRejectedValueOnce(new Error('temporary outage'));vi.mocked(getReportFileJob).mockRejectedValue(new Error('unavailable'));
 render(<ReportFileActions source={source}/>);fireEvent.click(screen.getByRole('button',{name:'生成 PDF'}));await screen.findByRole('alert');
 fireEvent.click(screen.getByRole('button',{name:'下载 PDF'}));await screen.findByRole('button',{name:'下载 PDF'});expect(generateReportFile).toHaveBeenCalledTimes(1);
});
it('drops an obsolete render-policy job after the server confirms REPORT_CHANGED',async()=>{
 const {ApiError}=await import('@/lib/api-client');const {getReportFileJob}=await import('@/lib/report-files-api');
 vi.mocked(generateReportFile).mockResolvedValue(success);vi.mocked(downloadReportFile).mockRejectedValueOnce(new Error('stale representation'));
 vi.mocked(getReportFileJob).mockRejectedValue(new ApiError(409,'REPORT_CHANGED',{}));
 render(<ReportFileActions source={source}/>);fireEvent.click(screen.getByRole('button',{name:'生成 PDF'}));
 fireEvent.click(await screen.findByRole('button',{name:'重新生成 PDF'}));await screen.findByRole('button',{name:'下载 PDF'});
 expect(generateReportFile).toHaveBeenCalledTimes(2);
});

it.each(['disabled', 'unmount'] as const)('invalidates pending file work immediately on %s', async mode => {
 let complete!: (value: typeof success) => void;
 vi.mocked(generateReportFile).mockImplementation(() => new Promise(resolve => { complete = resolve; }));
 const view = render(<ReportFileActions source={source} />);
 fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
 const signal = vi.mocked(generateReportFile).mock.calls[0]![3]!;
 if (mode === 'disabled') view.rerender(<ReportFileActions source={source} disabled />); else view.unmount();
 expect(signal.aborted).toBe(true);
 await act(async () => complete(success));
 expect(downloadReportFile).not.toHaveBeenCalled();
 expect(screen.queryByRole('button', { name: '下载 PDF' })).not.toBeInTheDocument();
});
it('keeps one user request through StrictMode setup and cleanup', async () => {
 vi.mocked(generateReportFile).mockResolvedValue(success);
 render(<StrictMode><ReportFileActions source={source} /></StrictMode>);
 fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
 await screen.findByRole('button', { name: '下载 PDF' });
 expect(generateReportFile).toHaveBeenCalledTimes(1);
 expect(downloadReportFile).toHaveBeenCalledTimes(1);
});

it.each(['network', 'server'] as const)('keeps a running conversion resumable after a status %s failure without claiming generation failed', async failure => {
 const { ApiError } = await import('@/lib/api-client');
 const { getReportFileJob } = await import('@/lib/report-files-api');
 const running = { id: success.id, source, format: 'pdf' as const, createdAt: success.createdAt, status: 'running' as const };
 vi.useFakeTimers();
 const view = render(<ReportFileActions source={source} />);
 try {
  vi.mocked(generateReportFile).mockResolvedValue(running);
  vi.mocked(getReportFileJob).mockRejectedValueOnce(failure === 'network' ? new TypeError('Failed to fetch') : new ApiError(503, 'unavailable', {})).mockResolvedValue(success);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('暂时无法更新进度');
  fireEvent.click(screen.getByRole('button', { name: '查看 PDF 进度' }));
  await act(async () => {});
  expect(screen.getByRole('button', { name: '下载 PDF' })).toBeEnabled();
  expect(generateReportFile).toHaveBeenCalledTimes(1);
  expect(downloadReportFile).toHaveBeenCalledTimes(1);
 } finally { view.unmount(); vi.useRealTimers(); }
});

it('still reports a confirmed terminal generation failure after reconnecting to the same job', async () => {
 const { getReportFileJob } = await import('@/lib/report-files-api');
 const running = { id: success.id, source, format: 'pdf' as const, createdAt: success.createdAt, status: 'running' as const };
 vi.useFakeTimers(); const view = render(<ReportFileActions source={source} />);
 try {
  vi.mocked(generateReportFile).mockResolvedValue(running);
  vi.mocked(getReportFileJob).mockRejectedValueOnce(new TypeError('Failed to fetch'))
   .mockResolvedValue({ ...running, status: 'failed', errorCode: 'GENERATION_FAILED' });
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  fireEvent.click(screen.getByRole('button', { name: '查看 PDF 进度' }));
  await act(async () => {});
  expect(screen.getByRole('alert')).toHaveTextContent('文件生成失败');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(generateReportFile).toHaveBeenCalledTimes(1);
  expect(downloadReportFile).not.toHaveBeenCalled();
 } finally { view.unmount(); vi.useRealTimers(); }
});

it('does not turn a status authorization failure into a transient progress notice', async () => {
 const { ApiError } = await import('@/lib/api-client');
 const { getReportFileJob } = await import('@/lib/report-files-api');
 vi.useFakeTimers(); const view = render(<ReportFileActions source={source} />);
 try {
  vi.mocked(generateReportFile).mockResolvedValue({ id: success.id, source, format: 'pdf', createdAt: success.createdAt, status: 'running' });
  vi.mocked(getReportFileJob).mockRejectedValue(new ApiError(403, 'forbidden', {}));
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(downloadReportFile).not.toHaveBeenCalled();
 } finally { view.unmount(); vi.useRealTimers(); }
});

it('shows the persisted personal Credit guidance on the report page without another dispatch', async () => {
  const failed = { id: success.id, source, format: 'pdf', createdAt: success.createdAt, status: 'failed', errorCode: 'CREDIT_REQUIRED',
    creditFailure: { code: 'credit_required', ownerType: 'user', ownerId: 'actor', rechargePath: '/billing?purchase=1' } };
  vi.mocked(generateReportFile).mockResolvedValue(failed as never);
  const view = render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  expect(await screen.findByText('个人 Credit 可用额度不足，请充值后手动继续。')).toBeVisible();
  expect(screen.getByRole('link', { name: '前往充值' })).toHaveAttribute('href', '/billing?purchase=1');
  expect(screen.queryByText('PDF：文件生成失败，请重试。')).not.toBeInTheDocument();
  expect(generateReportFile).toHaveBeenCalledTimes(1);
  expect(downloadReportFile).not.toHaveBeenCalled();
  view.unmount();
  vi.mocked(getReportFileJob).mockResolvedValue(failed as never);
  render(<ReportFileActions source={source} />);
  expect(await screen.findByRole('link', { name: '前往充值' })).toBeVisible();
  expect(generateReportFile).toHaveBeenCalledTimes(1);
});

it.each(['pdf', 'docx'] as const)('accounting outages on %s never offer recharge or dispatch again on restore', async format => {
  const job = { id: success.id, source, format, createdAt: success.createdAt, status: 'failed', errorCode: 'CREDIT_ACCOUNTING_UNAVAILABLE' };
  vi.mocked(generateReportFile).mockResolvedValue(job as never);
  const view = render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: `生成 ${format === 'pdf' ? 'PDF' : 'Word'}` }));
  expect(await screen.findByText('计费服务暂时不可用，本次请求未自动重试。请稍后重试或联系管理员。')).toBeVisible();
  expect(screen.queryByRole('link', { name: '前往充值' })).not.toBeInTheDocument();
  view.unmount(); vi.mocked(getReportFileJob).mockResolvedValue(job as never);
  render(<ReportFileActions source={source} />);
  await screen.findByText('计费服务暂时不可用，本次请求未自动重试。请稍后重试或联系管理员。');
  expect(generateReportFile).toHaveBeenCalledTimes(1); expect(downloadReportFile).not.toHaveBeenCalled();
});
it('a restored job denied for a changed actor never leaks old guidance or submits a new request', async () => {
  window.sessionStorage.setItem(`report-file-job:${JSON.stringify([source.kind,source.id,source.reportVersion,source.reportHash])}:pdf`, 'other-actor-job');
  vi.mocked(getReportFileJob).mockRejectedValue(new Error('not visible'));
  render(<ReportFileActions source={source} />);
  await act(async () => {});
  expect(getReportFileJob).toHaveBeenCalledWith('other-actor-job', expect.any(AbortSignal), { observeOnly: true });
  expect(screen.queryByRole('link', { name: '前往充值' })).not.toBeInTheDocument();
  expect(generateReportFile).not.toHaveBeenCalled(); expect(downloadReportFile).not.toHaveBeenCalled();
});
it('monthly member allowance guidance on reports does not instruct personal payment', async () => {
  vi.mocked(generateReportFile).mockResolvedValue({ id: success.id, source, format: 'pdf', createdAt: success.createdAt, status: 'failed', errorCode: 'CREDIT_REQUIRED',
    creditFailure: { code: 'credit_required', ownerType: 'team', ownerId: 'org', rechargePath: '/billing?ownerType=team&ownerId=org&purchase=1', reason: 'member_monthly_limit' } } as never);
  render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 PDF' }));
  expect(await screen.findByText(/本月成员 Credit 额度不足/)).toBeVisible();
  expect(screen.queryByRole('link', { name: /充值/ })).not.toBeInTheDocument();
});

it('shows a permission request received during automatic PDF polling and follows it to completion', async () => {
  const running = { id: success.id, source, format: 'pdf' as const, createdAt: success.createdAt, status: 'running' as const };
  vi.mocked(getReportFileJob).mockResolvedValueOnce(running).mockResolvedValueOnce({ ...running,
    execution: { runId: 'run', threadId: 'approval', status: 'awaiting_tool_permission' } }).mockResolvedValueOnce(success);
  vi.useFakeTimers();
  const view = render(<ReportFileActions source={source} existingPdfId={running.id} />);
  try {
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByRole('link', { name: '打开对话继续' })).toHaveAttribute('href', '/chat/approval');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByRole('button', { name: '下载 PDF' })).toBeEnabled();
    expect(screen.queryByRole('link', { name: '打开对话继续' })).not.toBeInTheDocument();
    expect(generateReportFile).not.toHaveBeenCalled();
  } finally { view.unmount(); vi.useRealTimers(); }
});

it("retries restoration of an existing PDF after a transient outage without submitting", async () => {
  const { ApiError } = await import("@/lib/api-client");
  const { getReportFileJob } = await import("@/lib/report-files-api");
  vi.mocked(getReportFileJob).mockRejectedValueOnce(new ApiError(503, null, {})).mockResolvedValue(success);
  render(<ReportFileActions source={source} existingPdfId={success.id} />);
  const progress = await screen.findByRole("button", { name: "查看 PDF 进度" });
  await waitFor(() => expect(progress).toBeEnabled());
  fireEvent.click(progress);
  expect(await screen.findByRole("button", { name: "下载 PDF" })).toBeEnabled();
  expect(generateReportFile).not.toHaveBeenCalled();
});

it('observes a restored Word export until it is ready without submitting again', async () => {
  const key = JSON.stringify([source.kind, source.id, source.reportVersion, source.reportHash]);
  window.sessionStorage.setItem(`report-file-job:${key}:docx`, success.id);
  const running = { id: success.id, source, format: 'docx' as const, createdAt: success.createdAt, status: 'running' as const };
  vi.mocked(getReportFileJob).mockResolvedValueOnce(running).mockResolvedValueOnce({ ...success, format: 'docx' });
  vi.useFakeTimers();
  const view = render(<ReportFileActions source={source} />);
  try {
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(screen.getByRole('button', { name: '下载 Word' })).toBeEnabled();
    expect(generateReportFile).not.toHaveBeenCalled();
    expect(downloadReportFile).not.toHaveBeenCalled();
  } finally { view.unmount(); vi.useRealTimers(); }
});

it.each([false, true])('reconciles a lost Word POST with the original request ID (remount=%s)', async remount => {
  const word = { ...success, format: 'docx' as const };
  vi.mocked(generateReportFile).mockRejectedValueOnce(new TypeError('connection reset after commit')).mockResolvedValueOnce(word);
  const view = render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 Word' }));
  await screen.findByRole('button', { name: '确认 Word 任务' });
  if (remount) { view.unmount(); render(<ReportFileActions source={source} />); }
  expect(screen.getByRole('status')).toHaveTextContent('暂未收到服务器确认');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(generateReportFile).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '确认 Word 任务' }));
  await screen.findByRole('button', { name: '下载 Word' });
  const calls = vi.mocked(generateReportFile).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1]![2]).toBe(calls[0]![2]);
  expect(downloadReportFile).toHaveBeenCalledTimes(1);
});

it('can start a fresh Word request after reconciliation confirms a terminal failure', async () => {
  vi.mocked(generateReportFile).mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce({ id: success.id, source, format: 'docx', createdAt: success.createdAt, status: 'failed', errorCode: 'GENERATION_FAILED' })
    .mockResolvedValueOnce({ ...success, format: 'docx' });
  render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 Word' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认 Word 任务' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('文件生成失败');
  fireEvent.click(screen.getByRole('button', { name: '重新生成 Word' }));
  await screen.findByRole('button', { name: '下载 Word' });
  const ids = vi.mocked(generateReportFile).mock.calls.map(call => call[2]);
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[0]);
});

it('preserves the Word request ID when the page closes before the POST returns', async () => {
  let acknowledge!: () => void;
  const word = { ...success, format: 'docx' as const };
  vi.mocked(generateReportFile).mockImplementationOnce(() => new Promise(resolve => { acknowledge = () => resolve(word); }))
    .mockResolvedValueOnce(word);
  const view = render(<ReportFileActions source={source} />);
  fireEvent.click(screen.getByRole('button', { name: '生成 Word' }));
  view.unmount();
  render(<ReportFileActions source={source} />);
  await act(async () => acknowledge());
  expect(downloadReportFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认 Word 任务' }));
  await screen.findByRole('button', { name: '下载 Word' });
  const [first, replay] = vi.mocked(generateReportFile).mock.calls;
  expect(replay![2]).toBe(first![2]);
});

it('stops a hanging Word submission after 25s and recovers using its original request ID', async () => {
  vi.useFakeTimers();
  const view = render(<ReportFileActions source={source} />);
  try {
    vi.mocked(generateReportFile)
      .mockImplementationOnce((_source, _format, _id, signal) => new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
      }))
      .mockResolvedValueOnce({ ...success, format: 'docx' });
    fireEvent.click(screen.getByRole('button', { name: '生成 Word' }));
    const [initial] = vi.mocked(generateReportFile).mock.calls;
    await act(async () => { await vi.advanceTimersByTimeAsync(24_999); });
    expect(initial![3]!.aborted).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(initial![3]!.aborted).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('暂未收到服务器确认');
    expect(generateReportFile).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '确认 Word 任务' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: '下载 Word' })).toBeEnabled();
    expect(vi.mocked(generateReportFile).mock.calls[1]![2]).toBe(initial![2]);
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});
