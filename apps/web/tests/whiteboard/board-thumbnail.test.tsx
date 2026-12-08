import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { BoardThumbnail, BoardThumbnailQueue } from '@/components/whiteboard/board-thumbnail';
import { getStoredSessionToken } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({ apiUrl: (path: string) => path, getStoredSessionToken: vi.fn() }));

const id = '57d83843-21e2-40ae-8c1c-571d0ad63c80';
const fetchImage = vi.fn<typeof fetch>();
const png = () => new Response('pixels', { headers: { 'content-type': 'image/png' } });

function mount() {
  return render(<BoardThumbnail boardId={id} name="团队" revisionHint="1" queue={new BoardThumbnailQueue()} />);
}

function intersection() {
  let callback: IntersectionObserverCallback;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(notify: IntersectionObserverCallback) { callback = notify; }
    observe() {}
    disconnect() {}
  });
  return (isIntersecting: boolean) => act(() => callback(
    [{ isIntersecting }] as IntersectionObserverEntry[], {} as IntersectionObserver,
  ));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getStoredSessionToken).mockReturnValue('test-session');
  fetchImage.mockImplementation(async () => png());
  vi.stubGlobal('fetch', fetchImage);
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:thumbnail');
    static revokeObjectURL = vi.fn();
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Board thumbnails', () => {
  it('requests only the protected generated PNG and releases its URL on unmount', async () => {
    const view = mount();
    expect(await screen.findByRole('img', { name: '团队的白板预览' })).toHaveAttribute('src', 'blob:thumbnail');
    expect(fetchImage).toHaveBeenCalledTimes(1);
    expect(fetchImage).toHaveBeenCalledWith(`/whiteboards/${id}/thumbnail`, {
      cache: 'no-cache', signal: expect.any(AbortSignal),
      headers: { Accept: 'image/png', Authorization: 'Bearer test-session' },
    });
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail');
  });

  it('distinguishes pending generation from an empty board', async () => {
    fetchImage.mockResolvedValueOnce(new Response(null, { status: 202 }));
    mount();
    await waitFor(() => expect(fetchImage).toHaveBeenCalledTimes(1));
    expect(screen.getByText('正在生成预览…')).toBeVisible();
    fetchImage.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await screen.findByText('空白白板', {}, { timeout: 5_000 });
  });

  it('reuses a recently visible image on scroll return and drops it when access is revoked', async () => {
    const notify = intersection();
    mount();
    expect(fetchImage).not.toHaveBeenCalled();
    notify(true);
    await screen.findByRole('img');
    notify(false);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    notify(true);
    expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:thumbnail');
    expect(fetchImage).toHaveBeenCalledTimes(1);
    fetchImage.mockResolvedValueOnce(new Response(null, { status: 404 }));
    act(() => window.dispatchEvent(new Event('focus')));
    await screen.findByText('预览暂时无法加载');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail');
  });

  it('discards a response fetched under a previous session', async () => {
    fetchImage.mockImplementationOnce(async () => {
      vi.mocked(getStoredSessionToken).mockReturnValue('next-session');
      return png();
    });
    await expect(new BoardThumbnailQueue().load(id, new AbortController().signal)).rejects.toThrow('BOARD_THUMBNAIL_SESSION_CHANGED');
  });

  it('limits the number of concurrent image requests to two', async () => {
    const pending: Array<(value: Response) => void> = [];
    fetchImage.mockImplementation(() => new Promise(resolve => pending.push(resolve)));
    const queue = new BoardThumbnailQueue();
    const signal = new AbortController().signal;
    const loads = [queue.load(id, signal), queue.load(id, signal), queue.load(id, signal)];
    await waitFor(() => expect(pending).toHaveLength(2));
    pending[0]!(png());
    await waitFor(() => expect(pending).toHaveLength(3));
    pending[1]!(png());
    pending[2]!(png());
    await Promise.all(loads);
  });
});
