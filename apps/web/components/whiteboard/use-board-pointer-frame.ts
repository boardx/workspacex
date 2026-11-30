'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent } from 'react';

type BoardPointerSample = {
  surface: HTMLDivElement;
  clientX: number;
  clientY: number;
  pointerType: 'mouse' | 'pen' | 'touch';
  pressure: number;
  tiltX: number;
  tiltY: number;
};

/** Project only the newest local pointer sample per display frame. */
export function useBoardPointerFrame(publish: ((sample: BoardPointerSample) => void) | undefined) {
  const delivery = useRef(publish);
  const pending = useRef<BoardPointerSample | null>(null);
  const scheduled = useRef<number | null>(null);
  useLayoutEffect(() => { delivery.current = publish; }, [publish]);
  const cancel = useCallback(() => {
    if (scheduled.current !== null) cancelAnimationFrame(scheduled.current);
    scheduled.current = null;
    pending.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const move = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (!delivery.current) return;
    const pointerType = event.pointerType === 'pen' || event.pointerType === 'touch' ? event.pointerType : 'mouse';
    pending.current = {
      surface: event.currentTarget, clientX: event.clientX, clientY: event.clientY,
      pointerType, pressure: pointerType === 'mouse' ? 0 : event.pressure, tiltX: event.tiltX, tiltY: event.tiltY,
    };
    if (scheduled.current !== null) return;
    scheduled.current = requestAnimationFrame(() => {
      const sample = pending.current;
      scheduled.current = null;
      pending.current = null;
      if (sample?.surface.isConnected) delivery.current?.(sample);
    });
  }, []);
  return { move, cancel };
}
