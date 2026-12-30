"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { AlertTriangle, RotateCcw, Pencil } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * F978 —— S6 失败态（`ui.md`）。裁决 (c)：只画两个恢复动作
 * （重试该步 UC-10 / 修改输入 → 回编辑态）。
 *
 * ⚠ **`chat-task-workbench-failure-restore-checkpoint` 这个锚点不存在于 DOM**——
 * 不是渲染一个点了报错的死按钮，是这段 JSX 里根本没有写它。第三个恢复动作
 * 本轮明确不做（人类 2026-08-26 裁决 (c)），TW-P0-3 如实封顶 0.7，不假装能做。
 *
 * issue #3132 —— `failedStepIndex`/`failedStepLabel` 改为可选：**失败的 run 不保证
 * 产出过计划步骤**（模型一次 `write_todos` 都没调就死了）。缺步骤时不编一个"第 1 步"
 * 出来，如实只说t("chatPlanControl.failedTask")，两个恢复动作照常给——用户遇到失败必须有可操作
 * 入口，"没有计划就没有恢复路径"是缺陷不是设计（coordinator 裁决 ②，#3132）。
 */
export const PLAN_FAILURE_RETRY_STEP_TESTID = "chat-task-workbench-failure-retry-step";
export const PLAN_FAILURE_EDIT_INPUT_TESTID = "chat-task-workbench-failure-edit-input";
export const PLAN_FAILURE_NOTE_TESTID = "chat-task-workbench-failure-note";

export interface PlanFailureRecoveryProps {
  readonly inline?: boolean;
  readonly failedStepIndex?: number;
  readonly failedStepLabel?: string;
  readonly reason: string;
  readonly busy?: boolean;
  /**
   * 2026-09-22 —— 「每一步都标了完成、这一轮却失败了」时多说的一句解释
   * （单一事实源 `lib/chat-workbench/plan-failure-shape.ts`）。缺省 ⇒ 不渲染这一行，
   * 与本次改动之前逐字节相同。
   */
  readonly note?: string | null;
  readonly onRetryStep?: () => void;
  readonly onEditInput?: () => void;
  readonly onOpenLocalModels?: () => void;
}

export function PlanFailureRecovery(
  { failedStepIndex, failedStepLabel, reason, busy = false, note = null, onRetryStep, onEditInput, onOpenLocalModels, inline = false }: PlanFailureRecoveryProps,
): React.JSX.Element {
  const { t } = useI18n();
  return (
    <Card className={inline ? "border-0" : "border-destructive/30"} aria-busy={busy}>
      <CardContent className={cn("flex flex-col gap-3 py-3", inline && "p-0")}>
        <div className="flex items-start gap-2">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className={cn("flex min-w-0 flex-col gap-0.5 break-words", inline && "gap-1.5")}>
            <span className={inline ? "text-14 font-semibold" : "text-13"}>
              {failedStepIndex !== undefined && failedStepLabel !== undefined
                ? t("chatPlanControl.failedStep", { index: failedStepIndex, step: failedStepLabel })
                : t("chatPlanControl.failedTask")}
            </span>
            <span className={cn("whitespace-pre-line text-12 text-muted-foreground", inline && "text-14")}>{reason}</span>
            {failedStepIndex !== undefined && (
              <span className="text-12 text-muted-foreground">{t("chatPlanControl.retainedSteps")}</span>
            )}
            {note !== null && (
              <span data-testid={PLAN_FAILURE_NOTE_TESTID} className="mt-1 text-12 text-muted-foreground">
                {note}
              </span>
            )}
          </div>
        </div>
        <div className={cn("flex flex-wrap items-center gap-2", inline && "flex-row-reverse border-t border-border-subtle pt-3")}>
          <Button size={inline ? "md" : "sm"} variant="primary" data-testid={PLAN_FAILURE_RETRY_STEP_TESTID} onClick={onRetryStep} disabled={busy}>
            <RotateCcw aria-hidden className="h-3.5 w-3.5" />
            {busy ? t("chatPlanControl.retrying") : failedStepIndex !== undefined ? t("chatPlanControl.retryStep") : t("chatPlanControl.retryTask")}
          </Button>
          <Button size={inline ? "md" : "sm"} variant={inline ? "ghost" : "outline"} data-testid={PLAN_FAILURE_EDIT_INPUT_TESTID} onClick={onEditInput} disabled={busy}>
            <Pencil aria-hidden className="h-3.5 w-3.5" /> {t("chatPlanControl.editInput")}
          </Button>
          {onOpenLocalModels ? (
            <Button size={inline ? "md" : "sm"} variant="outline" data-testid="copilotkit-v2-open-local-models" onClick={onOpenLocalModels} disabled={busy}>
              {t("chatPlanControl.openLocalModels")}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
