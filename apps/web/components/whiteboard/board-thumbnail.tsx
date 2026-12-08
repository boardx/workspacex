'use client';
import Image from 'next/image';
import { useI18n } from '@/lib/i18n/provider';
import { useEffect, useRef, useState } from 'react';
import type { BoardCoverRegion } from '@repo/contracts/whiteboard';
import { apiUrl, getStoredSessionToken } from '@/lib/api-client';

const RECHECK_MS = 30_000;
const PENDING_RECHECK_MS = 3_000;
type ThumbnailResult = { blob: Blob; etag: string | null } | 'pending' | null;

export class BoardThumbnailQueue {
  private active = 0;
  private waiting: Array<() => void> = [];
  async load(boardId: string, signal: AbortSignal): Promise<ThumbnailResult> {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const start = () => {
        signal.removeEventListener('abort', cancel);
        this.active++;
        resolve();
      };
      const cancel = () => {
        this.waiting = this.waiting.filter(task => task !== start);
        reject(signal.reason);
      };
      if (this.active < 2) start();
      else {
        this.waiting.push(start);
        signal.addEventListener('abort', cancel, { once: true });
      }
    });
    try {
      signal.throwIfAborted();
      const token = getStoredSessionToken();
      if (!token) throw new Error('BOARD_THUMBNAIL_SESSION_REQUIRED');
      const response = await fetch(apiUrl(`/whiteboards/${encodeURIComponent(boardId)}/thumbnail`), {
        headers: { Accept: 'image/png', Authorization: `Bearer ${token}` },
        signal,
        cache: 'no-cache',
      });
      let result: ThumbnailResult;
      if (response.status === 202) result = 'pending';
      else if (response.status === 204) result = null;
      else if (response.ok && response.headers.get('content-type')?.split(';')[0] === 'image/png') result = { blob: await response.blob(), etag: response.headers.get('etag') };
      else throw new Error('BOARD_THUMBNAIL_UNAVAILABLE');
      signal.throwIfAborted();
      if (getStoredSessionToken() !== token) throw new Error('BOARD_THUMBNAIL_SESSION_CHANGED');
      return result;
    } finally { this.active--; this.waiting.shift()?.(); }
  }
}

export function BoardThumbnail({ boardId, name, revisionHint, queue, coverRegion = null }: {
  boardId: string; name: string; revisionHint: string; queue: BoardThumbnailQueue | null;
  coverRegion?: BoardCoverRegion | null;
}) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ queue: BoardThumbnailQueue; key: string; url: string; token: string; checkedAt: number } | null>(null);
  const [status, setStatus] = useState<'loading' | 'empty' | 'error'>('loading');
  const retained = useRef<{ key: string; token: string; etag: string | null; url: string | null; checkedAt: number } | null>(null);
  const key = JSON.stringify([boardId, revisionHint, coverRegion]);

  useEffect(() => {
    if (!host.current) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setPreview(null);
    setStatus('loading');
    return () => {
      if (retained.current?.url) URL.revokeObjectURL(retained.current.url);
      retained.current = null;
    };
  }, [key, queue]);
  useEffect(() => {
    if (!queue) return;
    const discard = () => {
      if (retained.current?.url) URL.revokeObjectURL(retained.current.url);
      retained.current = null;
      setPreview(null);
    };
    if (!visible) {
      const timer = window.setTimeout(discard, RECHECK_MS);
      return () => window.clearTimeout(timer);
    }
    const controller = new AbortController();
    let pendingTimer: number | undefined;
    const rapidPollingUntil = Date.now() + RECHECK_MS;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight || controller.signal.aborted) return;
      window.clearTimeout(pendingTimer);
      inFlight = true;
      try {
        const result = await queue.load(boardId, controller.signal);
        if (controller.signal.aborted) return;
        const token = getStoredSessionToken();
        if (!token) { discard(); setStatus('error'); return; }
        if (result === 'pending') {
          discard();
          setStatus('loading');
          if (Date.now() < rapidPollingUntil) pendingTimer = window.setTimeout(refresh, PENDING_RECHECK_MS);
          return;
        }
        const previous = retained.current;
        let url = null;
        if (result) {
          url = result.etag && previous?.etag === result.etag && previous.token === token
            ? previous.url : URL.createObjectURL(result.blob);
        }
        if (previous?.url && previous.url !== url) URL.revokeObjectURL(previous.url);
        const checkedAt = Date.now();
        retained.current = { key, token, etag: result?.etag ?? null, url, checkedAt };
        setPreview(url ? { queue, key, url, token, checkedAt } : null);
        setStatus(result ? 'loading' : 'empty');
      } catch {
        if (!controller.signal.aborted) { discard(); setStatus('error'); }
      } finally { inFlight = false; }
    };
    const prior = retained.current;
    if (prior?.key !== key || prior.token !== getStoredSessionToken() || Date.now() - prior.checkedAt >= RECHECK_MS) {
      discard();
      setStatus('loading');
      void refresh();
    }
    const timer = window.setInterval(() => { if (document.visibilityState !== 'hidden') void refresh(); }, RECHECK_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => { controller.abort(); window.clearInterval(timer); window.clearTimeout(pendingTimer); window.removeEventListener('focus', onFocus); };
  }, [boardId, key, queue, visible]);
  const current = visible && preview?.queue === queue && preview.key === key && preview.token === getStoredSessionToken() && Date.now() - preview.checkedAt < RECHECK_MS ? preview.url : null;
  return <div ref={host} data-testid={`board-thumbnail-${boardId}`} className="relative flex aspect-[2/1] items-center justify-center overflow-hidden bg-muted/50 text-12 text-muted-foreground">
    {current ? <Image
      src={current}
      alt={t("englishCleanup.boardPreviewAlt", { name })}
      fill
      unoptimized
      className="object-contain"
      onError={() => {
        if (retained.current?.url !== current) return;
        URL.revokeObjectURL(current);
        retained.current = null;
        setPreview(null);
        setStatus('error');
      }}
    /> : <span data-testid={`board-thumbnail-empty-${boardId}`}>{!queue ? t("englishCleanup.boardPreviewMissing") : status === 'empty' ? t("englishCleanup.boardPreviewEmpty") : status === 'error' ? t("englishCleanup.boardPreviewUnavailable") : visible ? t("englishCleanup.boardPreviewLoading") : null}</span>}
  </div>;
}
