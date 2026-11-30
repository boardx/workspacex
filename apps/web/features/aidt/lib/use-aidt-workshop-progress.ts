"use client";

import * as React from "react";
import { listAidtStages, type AidtSharedStage } from "./live-aidt-stages";

type Progress = {
  completed: ReadonlySet<number>;
  unlocked: ReadonlySet<number>;
  reportUnlocked: boolean;
};

type ProgressRead = { scope: string; revisions: string; token: string } & (
  | { phase: "ready"; progress: Progress }
  | { phase: "legacy" | "error" }
);

export function useAidtWorkshopProgress(projectId: string, token: string | undefined, scope: string, stages: Readonly<Record<number, AidtSharedStage>>, ready: boolean, prerequisiteCount: number) {
  const revisions = [1, 2, 3, 4, 5, 6].map(id => stages[id]?.revision ?? 0).join(",");
  const [read, setRead] = React.useState<ProgressRead | null>(null);
  React.useEffect(() => {
    if (!ready || !token) return;
    const controller = new AbortController();
    const snapshot = { scope, revisions, token };
    async function load() {
      try {
        const { items, reportUnlocked } = await listAidtStages(projectId, token!, controller.signal);
        if (controller.signal.aborted) return;
        const ordered = [...items].sort((a, b) => a.stageId - b.stageId);
        if (reportUnlocked === undefined && ordered.every(item => item.confirmed === undefined && item.unlocked === undefined)) {
          setRead({ ...snapshot, phase: "legacy" });
          return;
        }
        if (reportUnlocked === undefined || ordered.length !== 6
          || ordered.some((item, index) => item.stageId !== index + 1 || item.confirmed === undefined || item.unlocked === undefined)
          || ordered.map(item => item.revision).join(",") !== revisions) {
          setRead({ ...snapshot, phase: "error" });
          return;
        }
        setRead({ ...snapshot, phase: "ready", progress: {
          reportUnlocked,
          completed: new Set(ordered.filter(item => item.confirmed).map(item => item.stageId)),
          unlocked: new Set(ordered.filter(item => item.unlocked).map(item => item.stageId)),
        } });
      } catch {
        if (!controller.signal.aborted) setRead({ ...snapshot, phase: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [scope, projectId, ready, revisions, token]);

  const scoped = read?.scope === scope && read.token === token ? read : null;
  const current = ready && scoped?.revisions === revisions ? scoped : null;
  const relevant = scoped?.revisions.split(",").slice(0, prerequisiteCount).join(",")
    === revisions.split(",").slice(0, prerequisiteCount).join(",");
  return {
    phase: current?.phase ?? "loading",
    current: current?.phase === "ready" ? current.progress : null,
    route: ready && scoped?.phase === "ready" && relevant ? scoped.progress : null,
  };
}
