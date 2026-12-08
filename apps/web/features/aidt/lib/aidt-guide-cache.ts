import { createContext } from "react";
import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";

export type GuideSnapshots = Map<string, { until: number; state: AidtGuideState }>;
export const GuideSnapshotContext = createContext<GuideSnapshots | null>(null);

export function rememberGuide(cache: GuideSnapshots | null, key: string, state: AidtGuideState) {
  if (!cache) return;
  const now = Date.now();
  for (const [id, entry] of cache) if (entry.until <= now) cache.delete(id);
  cache.delete(key);
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(key, { until: now + 30_000, state: { ...state, exchanges: undefined } });
}
