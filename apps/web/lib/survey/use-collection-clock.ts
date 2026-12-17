"use client";

import { useEffect, useReducer } from "react";

type PublicationWindow = { status: "collecting" | "closed"; startsAt?: string; expiresAt: string };

/** Recalculate scheduled/expired labels at the next transition, without polling. */
export function useCollectionClock(publications: readonly PublicationWindow[]): number {
  const [tick, advance] = useReducer((value: number) => value + 1, 0);
  const now = Date.now();
  let next = Infinity;
  for (const publication of publications) {
    if (publication.status !== "collecting") continue;
    for (const boundary of [publication.startsAt, publication.expiresAt]) {
      if (!boundary) continue;
      const time = Date.parse(boundary);
      if (time > now && time < next) next = time;
    }
  }
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timeout = window.setTimeout(advance, Math.min(next - Date.now() + 1, 2_147_483_647));
    return () => window.clearTimeout(timeout);
  }, [next, tick]);
  return now;
}
