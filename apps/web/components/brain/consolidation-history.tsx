"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { useI18n } from "@/lib/i18n/provider";
import { listMyConsolidationRuns, undoConsolidationRun, type ConsolidationRun } from "@/lib/live-memory-ops";

/**
 * Phase 18 S8（#4365）—— 大脑页「我的长期记忆」下方的「整理记录」：后台记忆整合对你的长期记忆做过什么，每次都能撤销。
 */

const KIND_TEXT_ZH: Record<ConsolidationRun["changes"][number]["kind"], string> = {
  claim_merge: "合并了重复",
  entity_merge: "合一了写法",
  conflict_opened: "发现矛盾",
};

const KIND_TEXT_EN: Record<ConsolidationRun["changes"][number]["kind"], string> = {
  claim_merge: "Merged duplicate",
  entity_merge: "Unified naming",
  conflict_opened: "Detected conflict",
};

function describe(change: ConsolidationRun["changes"][number], isZh: boolean): React.ReactNode {
  const missing = isZh ? "（已不在长期记忆里）" : "(no longer in long-term memory)";
  const kept = change.kept.text ?? missing;
  const other = change.other.text ?? missing;
  if (change.kind === "claim_merge") {
    return isZh
      ? <>「{other}」并入「{kept}」（两条的来源都保留）</>
      : <>“{other}” merged into “{kept}” (both sources preserved)</>;
  }
  if (change.kind === "entity_merge") {
    return isZh ? <>「{other}」并入「{kept}」</> : <>“{other}” merged into “{kept}”</>;
  }
  return isZh ? (
    <>
      「{other}」与「{kept}」不一致，
      {change.threadId !== null
        ? <Link className="underline underline-offset-2" href={workbenchThreadPath(change.threadId, null)}>去那个对话里决定</Link>
        : "请在对话里决定"}
    </>
  ) : (
    <>
      “{other}” conflicts with “{kept}”,{" "}
      {change.threadId !== null
        ? <Link className="underline underline-offset-2" href={workbenchThreadPath(change.threadId, null)}>resolve in conversation</Link>
        : "please resolve in conversation"}
    </>
  );
}

const STATE_TEXT_ZH: Record<ConsolidationRun["state"], string> = { applied: "", undone: "已撤销", partially_undone: "已部分撤销" };
const STATE_TEXT_EN: Record<ConsolidationRun["state"], string> = { applied: "", undone: "Undone", partially_undone: "Partially undone" };

export function ConsolidationHistory({ onChanged }: { onChanged?: () => unknown }) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [runs, setRuns] = React.useState<readonly ConsolidationRun[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [undoError, setUndoError] = React.useState<string | null>(null);

  const load = React.useCallback(async (signal?: AbortSignal) => {
    try {
      setRuns(await listMyConsolidationRuns(signal));
      setFailed(false);
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
      setFailed(true);
    }
  }, []);

  React.useEffect(() => {
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load]);

  const undo = async (runId: string) => {
    if (busy !== null) return;
    setBusy(runId);
    setUndoError(null);
    try {
      const run = await undoConsolidationRun(runId);
      setRuns((prev) => (prev ?? []).map((r) => (r.runId === runId ? run : r)));
      await onChanged?.();
    } catch (err) {
      setUndoError(err instanceof ApiError && err.reasonCode === "KG_CONSOLIDATION_RUN_NOT_FOUND"
        ? (isZh ? "这次整理已经撤销过了（或已不存在）。" : "This consolidation run was already undone or no longer exists.")
        : (isZh ? "没能撤销，稍后再试一次。" : "Could not undo right now. Please try again."));
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (failed) {
    return (
      <p className="text-11 text-muted-foreground" data-testid="brain-consolidation-failed">
        {isZh ? "暂时读不到整理记录。" : "Consolidation history is temporarily unavailable."}
      </p>
    );
  }
  if (runs === null || runs.length === 0) return null;

  const stateMap = isZh ? STATE_TEXT_ZH : STATE_TEXT_EN;
  const kindMap = isZh ? KIND_TEXT_ZH : KIND_TEXT_EN;

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4" data-testid="brain-consolidation">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-13 font-semibold">{isZh ? "整理记录" : "Consolidation History"}</h2>
        <p className="text-11 text-muted-foreground">
          {isZh
            ? "后台定期整理你的长期记忆。每次整理都能撤销，撤销后恢复成整理之前的样子。"
            : "Background passes periodically consolidate your long-term memory. Every run can be undone."}
        </p>
      </div>
      {undoError !== null && <p role="alert" className="text-11 text-destructive" data-testid="brain-consolidation-undo-failed">{undoError}</p>}
      <ul className="flex flex-col gap-2">
        {runs.map((run) => {
          const ts = new Date(run.createdAt).toLocaleString(isZh ? "zh-CN" : "en-US", {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
          return (
            <li key={run.runId} className="flex flex-col gap-1.5 rounded-md border border-border bg-card p-3" data-testid={`brain-consolidation-run-${run.runId}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-12 font-medium text-card-foreground">
                  {isZh ? `${ts} 的整理` : `Consolidation at ${ts}`}
                  {stateMap[run.state] !== "" && (
                    <span className="ml-1.5 text-11 font-normal text-muted-foreground" data-testid="brain-consolidation-run-state">{stateMap[run.state]}</span>
                  )}
                </span>
                {run.state === "applied" && (
                  <Button size="sm" variant="outline" onClick={() => void undo(run.runId)} disabled={busy !== null} data-testid="brain-consolidation-undo">
                    {busy === run.runId
                      ? <><Loader2 aria-hidden className="mr-1 h-3 w-3 animate-spin" />{isZh ? "撤销中…" : "Undoing…"}</>
                      : (isZh ? "撤销这次整理" : "Undo Consolidation")}
                  </Button>
                )}
              </div>
              <ul className="flex flex-col gap-1">
                {run.changes.map((c) => (
                  <li key={c.changeId} className="text-11 text-card-foreground" data-testid={`brain-consolidation-change-${c.kind}`}>
                    <span className="mr-1.5 text-muted-foreground">{kindMap[c.kind]}</span>
                    <span className={c.state === "undone" ? "line-through text-muted-foreground" : ""}>{describe(c, isZh)}</span>
                    {c.state === "undo_skipped" && c.undoNote !== null && (
                      <span className="ml-1.5 text-muted-foreground">
                        {isZh ? `（没有撤销：${c.undoNote}）` : `(Skipped: ${c.undoNote})`}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
