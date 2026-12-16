'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import type { whiteboard as C } from '@repo/contracts';
import { useI18n } from '@/lib/i18n/provider';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { readReadonlyBoardSnapshot } from '@/lib/whiteboard-readonly-snapshot';
import { getStoredSessionToken } from '@/lib/api-client';
import { renderCanonicalBoardImage } from './board-canonical-image';
import type { Board } from '@/lib/live-whiteboard';

type Selection = { x: number; y: number; zoom: number };
const defaults: Selection = { x: 50, y: 50, zoom: 150 };
const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

function initialSelection(full: C.BoardCoverRegion, cover: C.BoardCoverRegion | null | undefined): Selection {
  if (!cover) return defaults;
  const zoom = Math.max(100, clamp(full.width / cover.width * 100, 1200));
  const remaining = 1 - 100 / zoom;
  if (!remaining) return { ...defaults, zoom };
  return {
    zoom,
    x: clamp((cover.x - full.x) / (full.width * remaining) * 100, 100),
    y: clamp((cover.y - full.y) / (full.height * remaining) * 100, 100),
  };
}

export function BoardCoverDialog({ board, busy, error, onClose, onSave }: {
  board: Board; busy: boolean; error?: string; onClose: () => void; onSave: (region: C.BoardCoverRegion | null) => void;
}) {
  const { t } = useI18n();
  const [overview, setOverview] = useState<{ url: string; bounds: C.BoardCoverRegion }>();
  const [selection, setSelection] = useState(defaults);
  const [status, setStatus] = useState<'loading' | 'empty' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    const token = getStoredSessionToken();
    setStatus('loading');
    setOverview(undefined);
    void readReadonlyBoardSnapshot(board.id, signal).then(async snapshot => {
      if (!snapshot.objects.some(object => !object.hidden)) { if (!signal.aborted) setStatus('empty'); return; }
      const image = await renderCanonicalBoardImage({
        boardId: board.id, objects: snapshot.objects, maxWidth: 640, maxHeight: 360, signal,
        thumbnail: { cover: null, overview: true },
      });
      signal.throwIfAborted();
      if (getStoredSessionToken() !== token) throw new Error('BOARD_COVER_SESSION_CHANGED');
      url = URL.createObjectURL(image.blob);
      setSelection(initialSelection(image.bounds, board.coverRegion));
      setOverview({ url, bounds: image.bounds });
    }).catch(() => { if (!signal.aborted) setStatus('error'); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [attempt, board.id, board.coverRegion]);

  const size = 100 / selection.zoom;
  const left = (1 - size) * selection.x;
  const top = (1 - size) * selection.y;
  const save = () => {
    if (!overview) return;
    const full = overview.bounds;
    onSave({ x: full.x + full.width * left / 100, y: full.y + full.height * top / 100, width: full.width * size, height: full.height * size });
  };

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="sm:max-w-xl" data-testid="board-cover-dialog">
      <DialogHeader>
        <DialogTitle>{t("wb.cover.title")}</DialogTitle>
        <DialogDescription>{t("wb.cover.desc")}</DialogDescription>
      </DialogHeader>
      {overview ? <>
        <div className="relative aspect-[16/9] overflow-hidden rounded-control border border-border bg-muted">
          <Image src={overview.url} alt={t("wb.cover.overviewAlt")} fill unoptimized />
          <div aria-hidden className="pointer-events-none absolute border-2 border-primary shadow-[0_0_0_100vmax_rgba(0,0,0,0.45)]" style={{ left: `${left}%`, top: `${top}%`, width: `${size * 100}%`, height: `${size * 100}%` }} />
        </div>
        <div className="grid gap-2">
          {([{ key: 'zoom', label: t("wb.cover.zoom"), min: 100, max: 1200 }, { key: 'x', label: t("wb.cover.horizontal"), min: 0, max: 100 }, { key: 'y', label: t("wb.cover.vertical"), min: 0, max: 100 }] as const).map(control => (
            <label key={control.key} className="grid grid-cols-[6rem_1fr] items-center gap-2 text-13">
              {control.label}
              <input type="range" min={control.min} max={control.max} value={selection[control.key]} disabled={busy || (control.key !== 'zoom' && selection.zoom === 100)}
                onChange={event => setSelection(value => ({ ...value, [control.key]: Number(event.target.value) }))} />
            </label>
          ))}
        </div>
      </> : <div role="status" className="flex aspect-[16/9] items-center justify-center gap-2 rounded-control bg-muted text-13 text-muted-foreground">
        {status === 'loading' ? t("wb.cover.loading") : status === 'empty' ? t("wb.cover.empty") : <>{t("wb.cover.loadFailed")}<Button variant="outline" size="sm" onClick={() => setAttempt(value => value + 1)}>{t("wb.cover.retry")}</Button></>}
      </div>}
      {error && <p role="alert" className="text-13 text-destructive">{error}</p>}
      <DialogFooter>
        {board.coverRegion && <Button variant="outline" disabled={busy} onClick={() => onSave(null)}>{t("wb.cover.resetAuto")}</Button>}
        <Button variant="outline" disabled={busy} onClick={onClose}>{t("wb.library.cancel")}</Button>
        <Button disabled={busy || !overview} onClick={save}>{t("wb.cover.save")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
