'use client';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { whiteboard as C } from '@repo/contracts';
import { apiRequest, getStoredSessionToken } from '@/lib/api-client';
import { readReadonlyBoardSnapshot } from '@/lib/whiteboard-readonly-snapshot';
import { renderCanonicalBoardImage } from './board-canonical-image';

// Keep only the active session and library scope in browser memory across remounts.
let thumbnailCache: { token: string; scope: string; images: Map<string, Blob | null> } | undefined;

function sessionThumbnailCache(token: string, scope: string) {
  if (thumbnailCache?.token !== token || thumbnailCache.scope !== scope) {
    thumbnailCache = { token, scope, images: new Map() };
  }
  return thumbnailCache.images;
}
export class BoardThumbnailQueue {
  private active = 0;
  private waiting: Array<() => void> = [];
  constructor(readonly scope: string, readonly actorId: string) {}
  async load(boardId: string, signal: AbortSignal, cover: C.BoardCoverRegion | null = null): Promise<Blob | null> {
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
      if (!token) {
        thumbnailCache = undefined;
        throw new Error('BOARD_THUMBNAIL_SESSION_REQUIRED');
      }
      const cache = sessionThumbnailCache(token, this.scope);
      // Always reauthorize, including cached pixels, via existing human Board read permission.
      const head = z.object({ epoch: z.number().int().positive(), seq: z.number().int().nonnegative() }).passthrough().parse(
        await apiRequest(`/v1/whiteboards/${encodeURIComponent(boardId)}/head`, { method: 'GET', signal }),
      );
      signal.throwIfAborted();
      if (getStoredSessionToken() !== token) throw new Error('BOARD_THUMBNAIL_SESSION_CHANGED');
      const key = JSON.stringify([this.scope, boardId, head.epoch, head.seq, cover]);
      if (cache.has(key)) { const cached = cache.get(key)!; cache.delete(key); cache.set(key, cached); return cached; }
      const snapshot = await readReadonlyBoardSnapshot(boardId, signal);
      signal.throwIfAborted();
      const blob = snapshot.objects.some(object => !object.hidden) ? (await renderCanonicalBoardImage({ boardId, objects: snapshot.objects, maxWidth: 640, maxHeight: 360, padding: 24, signal, thumbnail: { cover } })).blob : null;
      signal.throwIfAborted();
      if (getStoredSessionToken() !== token) throw new Error('BOARD_THUMBNAIL_SESSION_CHANGED');
      // Bind to actual sync revision if another edit raced HEAD.
      cache.set(JSON.stringify([this.scope, boardId, snapshot.revision.epoch, snapshot.revision.seq, cover]), blob);
      if (cache.size > 32) cache.delete(cache.keys().next().value!);
      return blob;
    } finally { this.active--; this.waiting.shift()?.(); }
  }
}

const RECHECK_MS = 30_000;
const CoverKey = C.BoardCoverRegion.nullable();

export function BoardThumbnail({ boardId, name, revisionHint, queue, coverRegion = null }: {
  boardId: string; name: string; revisionHint: string; queue: BoardThumbnailQueue | null;
  coverRegion?: C.BoardCoverRegion | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ queue: BoardThumbnailQueue; key: string; url: string } | null>(null);
  const [status, setStatus] = useState<'loading' | 'empty' | 'error'>('loading');
  const retained = useRef<{ key: string; token: string; blob: Blob | null; url: string | null; checkedAt: number } | null>(null);
  const coverKey = JSON.stringify(coverRegion);
  const key = JSON.stringify([boardId, revisionHint, coverKey]);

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
    const cover = CoverKey.parse(JSON.parse(coverKey));
    let inFlight = false;
    const refresh = async () => {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const blob = await queue.load(boardId, controller.signal, cover);
        if (controller.signal.aborted) return;
        const token = getStoredSessionToken();
        if (!token) { discard(); setStatus('error'); return; }
        const previous = retained.current;
        const url = previous?.blob === blob && previous.token === token ? previous.url : blob ? URL.createObjectURL(blob) : null;
        if (previous?.url && previous.url !== url) URL.revokeObjectURL(previous.url);
        retained.current = { key, token, blob, url, checkedAt: Date.now() };
        setPreview(current => current && current.url === url && current.key === key ? current : url ? { queue, key, url } : null);
        setStatus(blob ? 'loading' : 'empty');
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
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [boardId, coverKey, key, queue, visible]);
  const current = visible && preview?.queue === queue && preview.key === key && retained.current?.token === getStoredSessionToken() && Date.now() - retained.current.checkedAt < RECHECK_MS ? preview.url : null;
  return <div ref={host} data-testid={`board-thumbnail-${boardId}`} className="relative flex aspect-[16/9] items-center justify-center overflow-hidden bg-muted/50 text-12 text-muted-foreground">
    {current ? <Image src={current} alt={`${name}的白板预览`} fill unoptimized className="object-contain" /> : <span data-testid={`board-thumbnail-empty-${boardId}`}>{!queue ? '预览尚未生成' : status === 'empty' ? '空白白板' : status === 'error' ? '预览暂时无法加载' : visible ? '正在生成预览…' : null}</span>}
  </div>;
}
