import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWhiteboardDocument, readContentObject, readObjects } from '@repo/whiteboard-core';
import { CollaborativeThinkingEditor } from '@/components/whiteboard/collaborative-thinking-editor';
import { boardFileTile } from '@/components/whiteboard/board-file-upload';

const mocks = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock('@/components/whiteboard/board-file-upload', async importOriginal => ({ ...await importOriginal<object>(), uploadBoardFile: mocks.upload }));
vi.mock('@/components/whiteboard/fabric/board-fabric-surface', () => ({ BoardFabricSurface: () => <div data-testid="fixture-surface" /> }));
class ResizeObserverMock { observe() {} disconnect() {} }
beforeEach(() => { mocks.upload.mockReset(); vi.stubGlobal('ResizeObserver', ResizeObserverMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const content = boardFileTile({ assetId: `board-file-${'a'.repeat(64)}`, fileName: '"quoted"%22😀.txt', mimeType: 'text/plain', byteSize: 3, contentDigest: `sha256:${'a'.repeat(64)}`, persistence: 'durable' });
const txt = (name = content.title!) => new File(['abc'], name, { type: 'text/plain' });
const brokenImage = () => new File(['bad'], 'bad.png', { type: 'image/png' });
function drop(files = [txt()]) {
  const host = screen.getByTestId('collaborative-editor');
  const event = createEvent.drop(host, { dataTransfer: { files } });
  Object.defineProperties(event, { clientX: { value: 200 }, clientY: { value: 240 } });
  fireEvent(host, event);
  return event;
}
function fixture() {
  const doc = createWhiteboardDocument();
  const props = { doc, boardId: 'board', clientId: 'web', readOnly: false, title: 'Board', status: '已连接' };
  return { doc, props, view: render(<CollaborativeThinkingEditor {...props} />) };
}
it('creates exactly one ordinary-file tile after successful upload and clears busy state', async () => {
  mocks.upload.mockResolvedValue(content); const { doc } = fixture(); drop();
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  expect(readContentObject(readObjects(doc)[0]!)).toEqual(content);
  expect(readObjects(doc)[0]!.text).toBe(content.title);
  expect(screen.queryByTestId('board-file-upload-status')).toBeNull();
});
it('keeps failures visible with retry and creates no tile before success', async () => {
  mocks.upload.mockRejectedValueOnce(new Error('FILE_ASSET_UNAVAILABLE')).mockResolvedValueOnce(content);
  const { doc } = fixture(); drop();
  await waitFor(() => expect(screen.getByTestId('board-file-upload-status')).toHaveAttribute('role', 'alert'));
  expect(readObjects(doc)).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: '重试文件' }));
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  expect(mocks.upload).toHaveBeenCalledTimes(2);
});
it('aborts in-flight file uploads on permission loss and never commits their late result', async () => {
  let resolve!: (value: typeof content) => void;
  mocks.upload.mockImplementation(() => new Promise<typeof content>(done => { resolve = done; }));
  const { doc, props, view } = fixture(); drop();
  const signal = mocks.upload.mock.calls[0]![2] as AbortSignal;
  view.rerender(<CollaborativeThinkingEditor {...props} readOnly />);
  expect(signal.aborted).toBe(true);
  await act(async () => { resolve(content); });
  expect(readObjects(doc)).toHaveLength(0);
  expect(screen.queryByTestId('board-file-upload-status')).toBeNull();
});
it('does not submit ordinary-file uploads from a read-only board', () => {
  const { props, view } = fixture(); view.rerender(<CollaborativeThinkingEditor {...props} readOnly />); drop();
  expect(mocks.upload).not.toHaveBeenCalled();
});
it.each(['board', 'document', 'user'] as const)('aborts a pending upload across a %s scope change and rejects its late result', async scope => {
  let resolve!: (value: typeof content) => void;
  mocks.upload.mockImplementation(() => new Promise<typeof content>(done => { resolve = done; }));
  const { doc, props, view } = fixture(); drop();
  const signal = mocks.upload.mock.calls[0]![2] as AbortSignal;
  const peerDoc = createWhiteboardDocument();
  const next = scope === 'board' ? { ...props, boardId: 'other-board' } : scope === 'document' ? { ...props, doc: peerDoc } : { ...props, currentUserId: 'other-user' };
  view.rerender(<CollaborativeThinkingEditor {...next} />);
  expect(signal.aborted).toBe(true);
  await act(async () => { resolve(content); });
  expect(readObjects(doc)).toHaveLength(0);
  expect(readObjects(peerDoc)).toHaveLength(0);
  expect(screen.queryByTestId('board-file-upload-status')).toBeNull();
  view.unmount(); doc.destroy(); peerDoc.destroy();
});
it('aborts a pending ordinary-file upload on unmount and rejects its late result', async () => {
  let resolve!: (value: typeof content) => void;
  mocks.upload.mockImplementation(() => new Promise<typeof content>(done => { resolve = done; }));
  const { doc, view } = fixture(); drop();
  const signal = mocks.upload.mock.calls[0]![2] as AbortSignal;
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => { resolve(content); });
  expect(readObjects(doc)).toHaveLength(0); doc.destroy();
});

it.each([true, false])('keeps ordinary files in a mixed drop (image first: %s)', async imageFirst => {
  mocks.upload.mockResolvedValue(content);
  const { doc } = fixture();
  drop(imageFirst ? [brokenImage(), txt()] : [txt(), brokenImage()]);
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  await waitFor(() => expect(screen.getByTestId('board-file-upload-status')).toHaveTextContent('bad.png'));
  expect(screen.queryByTestId('board-image-upload-dialog')).toBeNull();
});
it('handles two ordinary files in one drop and places them apart', async () => {
  mocks.upload.mockResolvedValue(content);
  const { doc } = fixture();
  drop([txt('one.txt'), txt('two.txt')]);
  await waitFor(() => expect(readObjects(doc)).toHaveLength(2));
  const [a, b] = readObjects(doc);
  expect(Math.abs(a!.geometry.x - b!.geometry.x)).toBeGreaterThanOrEqual(280);
});
it('queues a second drop while the first upload is still running', async () => {
  let resolve!: (value: typeof content) => void;
  mocks.upload.mockImplementationOnce(() => new Promise<typeof content>(done => { resolve = done; })).mockResolvedValue(content);
  const { doc } = fixture();
  drop([txt('one.txt')]); drop([txt('two.txt')]);
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  await act(async () => { resolve(content); });
  await waitFor(() => expect(readObjects(doc)).toHaveLength(2));
});
it('keeps successful files when a sibling fails and retries only that failure', async () => {
  mocks.upload.mockRejectedValueOnce(new Error('FILE_ASSET_UNAVAILABLE')).mockResolvedValue(content);
  const { doc } = fixture();
  drop([txt('failed.txt'), txt('kept.txt')]);
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: '重试文件' }));
  await waitFor(() => expect(readObjects(doc)).toHaveLength(2));
  expect(mocks.upload.mock.calls.map(([, file]) => file.name)).toEqual(['failed.txt', 'kept.txt', 'failed.txt']);
});
it('shows an in-place image error without opening a modal', async () => {
  fixture(); drop([brokenImage()]);
  expect(screen.queryByTestId('board-image-upload-dialog')).toBeNull();
  await waitFor(() => expect(screen.getByTestId('board-file-upload-status')).toHaveAttribute('role', 'alert'));
});
it('allows cancelling a batch and ignores bytes that arrive later', async () => {
  let resolve!: (value: typeof content) => void;
  mocks.upload.mockImplementation(() => new Promise<typeof content>(done => { resolve = done; }));
  const { doc } = fixture();
  drop([txt(), txt('next.txt')]);
  fireEvent.click(screen.getByRole('button', { name: '取消上传' }));
  expect(mocks.upload.mock.calls[0]![2].aborted).toBe(true);
  await act(async () => { resolve(content); });
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(readObjects(doc)).toHaveLength(0);
});
it('allows dismissing an unsuccessful drop', async () => {
  mocks.upload.mockRejectedValue(new Error('FILE_ASSET_UNAVAILABLE'));
  fixture(); drop();
  await waitFor(() => expect(screen.getByTestId('board-file-upload-status')).toHaveAttribute('role', 'alert'));
  fireEvent.click(screen.getByRole('button', { name: '关闭上传提示' }));
  expect(screen.queryByTestId('board-file-upload-status')).toBeNull();
});
it('prevents navigation when an ordinary file is dropped on a read-only Board', () => {
  const { props, view } = fixture(); view.rerender(<CollaborativeThinkingEditor {...props} readOnly />);
  expect(drop().defaultPrevented).toBe(true);
  expect(mocks.upload).not.toHaveBeenCalled();
});
it('leaves non-file drops to existing canvas handlers', () => {
  fixture();
  expect(drop([]).defaultPrevented).toBe(false);
  expect(mocks.upload).not.toHaveBeenCalled();
});
it('pauses queued requests immediately when the server denies access', async () => {
  mocks.upload.mockRejectedValueOnce(new Error('FILE_ACCESS_DENIED'));
  const { doc } = fixture();
  drop([txt('denied.txt'), txt('waiting.txt')]);
  const status = await screen.findByRole('alert');
  expect(status).toHaveTextContent('当前没有上传文件的权限');
  expect(status).toHaveTextContent('waiting.txt · 上传已暂停');
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(readObjects(doc)).toHaveLength(0);
});
it('limits a drop to 20 pending entries and explains what happened to the remainder', async () => {
  mocks.upload.mockResolvedValue(content);
  const { doc } = fixture();
  drop(Array.from({ length: 21 }, (_, index) => txt(`file-${index}.txt`)));
  expect(screen.getByTestId('board-file-upload-status')).toHaveTextContent('最多同时排队 20 个文件');
  await waitFor(() => expect(readObjects(doc)).toHaveLength(20));
  expect(mocks.upload).toHaveBeenCalledTimes(20);
});
it('does not put an unsupported image through the ordinary-file API', async () => {
  fixture();
  drop([new File(['example'], 'example.tiff', { type: 'image/tiff' })]);
  expect(await screen.findByRole('alert')).toHaveTextContent('请选择 JPG、PNG、WEBP、GIF 或 SVG 文件');
  expect(mocks.upload).not.toHaveBeenCalled();
});
it('expires an unresponsive request and moves on to the next file', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    mocks.upload.mockImplementationOnce((_board, _file, signal: AbortSignal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })).mockResolvedValue(content);
    const { doc } = fixture();
    drop([txt('slow.txt'), txt('ready.txt')]);
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(screen.getByRole('alert')).toHaveTextContent('slow.txt · 上传超时');
    expect(readObjects(doc)).toHaveLength(1);
  } finally { vi.useRealTimers(); }
});
it('does not select a file when a background upload completes', async () => {
  mocks.upload.mockResolvedValue(content);
  const { doc } = fixture();
  drop();
  await waitFor(() => expect(readObjects(doc)).toHaveLength(1));
  expect(screen.queryByRole('button', { name: '预览', exact: true })).toBeNull();
});
