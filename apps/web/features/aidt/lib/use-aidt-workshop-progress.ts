"use client";

import * as React from "react";
import { listAidtStages, type AidtSharedStage } from "./live-aidt-stages";

type Progress = {
  completed: ReadonlySet<number>;
  unlocked: ReadonlySet<number>;
  reportUnlocked: boolean;
  reportConfirmed?: boolean;
};

type ProgressRead = { scope: string; revisions: string; token: string; guideRefreshKey: number; prerequisiteCount: number } & (
  | { phase: "ready"; progress: Progress }
  | { phase: "legacy" | "error" }
);

export function useAidtWorkshopProgress(projectId: string, token: string | undefined, scope: string, stages: Readonly<Record<number, AidtSharedStage>>, ready: boolean, prerequisiteCount: number, guideRefreshKey = 0,
  reportGuideWrite?: { before: number; after: number } | null) {
  const revisions = [1, 2, 3, 4, 5, 6].map(id => stages[id]?.revision ?? 0).join(",");
  const [read, setRead] = React.useState<ProgressRead | null>(null);
  const routePrerequisites = React.useRef(prerequisiteCount);
  routePrerequisites.current = prerequisiteCount;
  React.useEffect(() => {
    if (!ready || !token) return;
    const controller = new AbortController();
    const snapshot = { scope, revisions, token, guideRefreshKey, prerequisiteCount: routePrerequisites.current };
    async function load() {
      try {
        const { items, reportUnlocked, reportConfirmed } = await listAidtStages(projectId, token!, controller.signal);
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
          reportUnlocked, reportConfirmed,
          completed: new Set(ordered.filter(item => item.confirmed).map(item => item.stageId)),
          unlocked: new Set(ordered.filter(item => item.unlocked).map(item => item.stageId)),
        } });
      } catch {
        if (!controller.signal.aborted) setRead({ ...snapshot, phase: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [scope, projectId, ready, revisions, token, guideRefreshKey]);

  const scoped = read?.scope === scope && read.token === token ? read : null;
  const current = ready && scoped?.revisions === revisions && scoped.guideRefreshKey === guideRefreshKey ? scoped : null;
  // Adopt the new route only after its full revision vector has been verified.
  React.useEffect(() => {
    if (current?.phase !== "ready" || current.prerequisiteCount === prerequisiteCount) return;
    setRead(previous => previous === current ? { ...current, prerequisiteCount } : previous);
  }, [current, prerequisiteCount]);
  const previousHeads = scoped?.revisions.split(",");
  const currentHeads = revisions.split(",");
  const relevant = previousHeads?.slice(0, prerequisiteCount).join(",") === currentHeads.slice(0, prerequisiteCount).join(",");
  // The report shares storage with step 6. Its own acknowledged conversation
  // writes change that revision without changing any of the six prerequisites.
  const previousTest = Number(previousHeads?.[5]);
  const sameReport = scoped?.prerequisiteCount === 6 && prerequisiteCount === 6 && reportGuideWrite
    && previousHeads?.slice(0, 5).join(",") === currentHeads.slice(0, 5).join(",")
    && previousTest >= reportGuideWrite.before && previousTest < reportGuideWrite.after
    && reportGuideWrite.after === stages[6]?.revision;
  return {
    phase: current?.phase ?? "loading",
    current: current?.phase === "ready" ? current.progress : null,
    // Edits in this step invalidate downstream progress. Keep the existing
    // workspace mounted while checking unchanged prerequisites for this route.
    route: ready && scoped?.phase === "ready" && (relevant || sameReport)
      && (scoped.guideRefreshKey === guideRefreshKey || scoped.prerequisiteCount === prerequisiteCount) ? scoped.progress : null,
  };
}
