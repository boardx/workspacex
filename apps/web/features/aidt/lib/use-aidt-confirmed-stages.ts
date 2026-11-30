"use client";

import * as React from "react";
import type { AidtSharedStage } from "./live-aidt-stages";
import { aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
export { aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";

const EMPTY: ReadonlySet<number> = new Set();

/** Only persisted confirmations matching the saved content count towards progress. */
export function useAidtConfirmedStages(stages: Readonly<Record<number, AidtSharedStage>>, scope: string | null): ReadonlySet<number> | null {
  const [result, setResult] = React.useState<{ stages: typeof stages; scope: string; completed: ReadonlySet<number> } | null>(null);
  React.useEffect(() => {
    if (!scope) return;
    let active = true;
    const candidates = Object.values(stages);
    void Promise.all(candidates.map(async stage => (await aidtStageHasConfirmation(stage, stages)) ? stage.stageId : null)).then(ids => {
      if (active) setResult({ stages, scope, completed: new Set(ids.filter(id => id !== null)) });
    }).catch(() => { if (active) setResult(null); });
    return () => { active = false; };
  }, [scope, stages]);
  if (!scope) return null;
  if (Object.keys(stages).length === 0) return EMPTY;
  return result?.scope === scope && result.stages === stages ? result.completed : null;
}
