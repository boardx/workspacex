"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { ArrowDown, ArrowUp, CheckCircle2, CircleDot, Circle, GripVertical, Trash2, X, Plus, RotateCcw, Info, Unlink } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PlanStep, PlanStepStatus } from "@repo/contracts/plan-control";

/**
 * F978 —— S3 编辑态（`ui.md`）。一屏内含四控件（调序把手/移除/加约束/撤约束）；
 * 删后浮出"已移除·撤销"（不是二次确认弹窗——`window.confirm` 不出现在这条路径上）。
 *
 * ⚠ 本组件是纯展示层：不自己 fetch，接受回调 props（`onReorder`/`onDelete`/…）。
 * 真实网络调用由宿主容器组装（同 F977 `PlanPhaseIndicator`/`PlanPanelReadOnly`
 * 的既有分工——本包不重复发明第二种"组件自己 fetch"的写法）。
 */
export const PLAN_PANEL_EDIT_TESTID = "chat-task-workbench-plan-panel";
export const PLAN_STEP_TESTID = "chat-task-workbench-plan-step";
export const PLAN_STEP_REORDER_TESTID = "chat-task-workbench-plan-step-reorder";
export const PLAN_STEP_DELETE_TESTID = "chat-task-workbench-plan-step-delete";
export const PLAN_STEP_UNDO_TESTID = "chat-task-workbench-plan-step-undo";
export const PLAN_STEP_ADD_CONSTRAINT_TESTID = "chat-task-workbench-plan-step-add-constraint";
export const PLAN_STEP_ADD_CONSTRAINT_CONFIRM_TESTID = "chat-task-workbench-plan-step-add-constraint-confirm";
export const PLAN_CONSTRAINT_REMOVE_TESTID = "chat-task-workbench-plan-constraint-remove";
export const PLAN_STALE_BANNER_TESTID = "chat-task-workbench-plan-stale-banner";
export const PLAN_PENDING_APPLY_TESTID = "chat-task-workbench-plan-pending-apply";
export const PLAN_ORPHAN_CONSTRAINT_TESTID = "chat-task-workbench-plan-orphan-constraint";


function StepStatusIcon({ status }: { status: PlanStepStatus }): React.JSX.Element {
  const common = "h-4 w-4 shrink-0";
  if (status === "completed") return <CheckCircle2 aria-hidden className={cn(common, "text-success")} />;
  if (status === "in_progress") return <CircleDot aria-hidden className={cn(common, "text-primary")} />;
  return <Circle aria-hidden className={cn(common, "text-muted-foreground")} />;
}

export interface RemovedStepNotice {
  readonly planStepId: string;
  readonly content: string;
}

export interface PlanPanelEditProps {
  readonly steps: readonly PlanStep[];
  readonly inline?: boolean;
  /** 越界钳制由服务端做（UC-3），前端只把原始 index 报上去。 */
  readonly onReorder?: (planStepId: string, toIndex: number) => void;
  readonly onDelete?: (planStepId: string) => void;
  readonly onAddConstraint?: (planStepId: string, text: string) => void;
  readonly onRemoveConstraint?: (constraintId: string) => void;
  /** 刚被移除、还能撤销的那一条（宿主维护这个状态；本组件只负责展示 toast）。 */
  readonly justRemoved?: RemovedStepNotice | null;
  readonly onUndoRemove?: () => void;
}

export function PlanPanelEdit(
  { steps, onReorder, onDelete, onAddConstraint, onRemoveConstraint, justRemoved, onUndoRemove, inline = false }: PlanPanelEditProps,
): React.JSX.Element {
  const { t } = useI18n();
  const [addingConstraintFor, setAddingConstraintFor] = React.useState<string | null>(null);
  const [draftText, setDraftText] = React.useState("");

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Card data-testid={PLAN_PANEL_EDIT_TESTID} data-plan-mode="edit" className={cn("w-full", inline && "border-0")}>
        <CardContent className={cn("flex flex-col gap-2 py-3", inline && "p-0")}>
          <div className={inline ? "sr-only" : "flex items-center gap-2"}>
            <span className="text-13 font-semibold">{t("chatPlanControl.currentPlan")}</span>
            <Badge tone="neutral" className="text-10">{t("chatPlanControl.steps", { count: steps.length })}</Badge>
          </div>
          <ol className="flex flex-col gap-1.5">
            {steps.map((step, i) => (
              <li
                key={step.planStepId}
                data-testid={PLAN_STEP_TESTID}
                data-plan-status={step.status}
                className="flex flex-col gap-1 rounded-control border border-transparent px-1.5 py-1 transition-all duration-base hover:border-border-subtle hover:bg-muted/40"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={t("chatPlanControl.reorder", { step: step.content })}
                    data-testid={PLAN_STEP_REORDER_TESTID}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp" && e.altKey) onReorder?.(step.planStepId, i - 1);
                      if (e.key === "ArrowDown" && e.altKey) onReorder?.(step.planStepId, i + 1);
                    }}
                    className={cn(
                      "cursor-grab rounded-control p-0.5 text-muted-foreground transition-colors duration-base hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      inline && "sr-only focus:not-sr-only",
                    )}
                  >
                    <GripVertical aria-hidden className="h-4 w-4" />
                  </span>
                  <StepStatusIcon status={step.status} />
                  <span className={cn("min-w-0 break-words text-13", inline && "flex-1 text-14")}>{step.content}</span>
                  <span aria-label={t(`chatPlanControl.step.${step.status}`)} className={inline ? "sr-only" : "ml-1 text-10 text-muted-foreground"}>
                    {i + 1}/{steps.length}
                  </span>
                  {inline && onReorder ? (
                    <div className="ml-auto flex shrink-0 gap-1">
                      {i > 0 ? (
                        <Button size="icon" variant="ghost" title={t("chatEntry.moveStepUp", { step: step.content })}
                          aria-label={t("chatEntry.moveStepUp", { step: step.content })}
                          onClick={() => onReorder(step.planStepId, i - 1)}>
                          <ArrowUp aria-hidden className="h-4 w-4" />
                        </Button>
                      ) : null}
                      {i < steps.length - 1 ? (
                        <Button size="icon" variant="ghost" title={t("chatEntry.moveStepDown", { step: step.content })}
                          aria-label={t("chatEntry.moveStepDown", { step: step.content })}
                          onClick={() => onReorder(step.planStepId, i + 1)}>
                          <ArrowDown aria-hidden className="h-4 w-4" />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  <Button
                    size={inline ? "icon" : "xs"}
                    variant="ghost"
                    className={cn("text-muted-foreground transition-colors duration-fast hover:text-destructive", inline ? "shrink-0" : "ml-auto")}
                    data-testid={PLAN_STEP_DELETE_TESTID}
                    aria-label={t("chatPlanControl.removeStep", { step: step.content })}
                    // 无二次确认弹窗——直接触发删除，撤销靠下方的 toast，不是 window.confirm。
                    onClick={() => onDelete?.(step.planStepId)}
                  >
                    {inline ? <Trash2 aria-hidden className="h-4 w-4" /> : t("chatPlanControl.remove")}
                  </Button>
                </div>
                {step.constraints.map((c) => (
                  <div
                    key={c.constraintId}
                    className="group ml-7 flex items-center gap-1.5 rounded-control border border-border-subtle bg-panel px-2.5 py-1"
                  >
                    <span className="text-11 text-muted-foreground" aria-hidden>↳</span>
                    <span className="text-12 text-background-foreground">{c.text}</span>
                    <Badge tone="outline" className="text-10">{t("chatPlanControl.constraint")}</Badge>
                    <button
                      type="button"
                      aria-label={t("chatPlanControl.removeConstraint", { text: c.text })}
                      data-testid={PLAN_CONSTRAINT_REMOVE_TESTID}
                      onClick={() => onRemoveConstraint?.(c.constraintId)}
                      className="ml-auto rounded-control p-0.5 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X aria-hidden className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {addingConstraintFor === step.planStepId ? (
                  <div className="ml-7 flex flex-col gap-1 rounded-control border border-primary bg-accent/50 px-2.5 py-2">
                    <Label htmlFor={`constraint-${step.planStepId}`} className="text-11 text-muted-foreground">
                      {t("chatPlanControl.addConstraintFor", { step: step.content })}
                    </Label>
                    <div className="flex items-center gap-1.5">
                      <Input
                        id={`constraint-${step.planStepId}`}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        placeholder={t("chatPlanControl.constraintPlaceholder")}
                        aria-label={t("chatPlanControl.enterConstraint", { step: step.content })}
                        className="h-7 text-12"
                      />
                      <Button
                        size="xs"
                        variant="primary"
                        data-testid={PLAN_STEP_ADD_CONSTRAINT_CONFIRM_TESTID}
                        onClick={() => {
                          if (draftText.trim() === "") return;
                          onAddConstraint?.(step.planStepId, draftText);
                          setDraftText("");
                          setAddingConstraintFor(null);
                        }}
                      >
                        {t("chatPlanControl.add")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid={PLAN_STEP_ADD_CONSTRAINT_TESTID}
                    aria-label={t("chatPlanControl.addConstraintAria", { step: step.content })}
                    onClick={() => { setAddingConstraintFor(step.planStepId); setDraftText(""); }}
                    className="ml-7 flex w-fit items-center gap-1 rounded-control px-1.5 py-0.5 text-11 text-muted-foreground transition-colors duration-base hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus aria-hidden className="h-3 w-3" /> {t("chatPlanControl.addConstraint")}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {justRemoved && (
        <div
          data-testid={PLAN_STEP_UNDO_TESTID}
          className="flex items-center gap-2 rounded-control border border-border bg-card px-3 py-2 text-12 shadow-sm"
        >
          <RotateCcw aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{t("chatPlanControl.removed", { step: justRemoved.content })}</span>
          <Button size="xs" variant="ghost" className="ml-auto text-primary" onClick={onUndoRemove}>{t("chatPlanControl.undo")}</Button>
        </div>
      )}
    </div>
  );
}

export function PlanStaleBanner(
  { onViewDiff, onReapply }: { onViewDiff?: () => void; onReapply?: () => void },
): React.JSX.Element {
  const { t } = useI18n();
  return (
    <div
      data-testid={PLAN_STALE_BANNER_TESTID}
      role="status"
      className="flex items-center gap-2 rounded-control border border-ai/25 bg-ai-tint px-2.5 py-2 text-12 text-ai-tint-foreground"
    >
      <Info aria-hidden className="h-3.5 w-3.5 shrink-0" />
      <span>{t("chatPlanControl.stale")}</span>
      <Button size="xs" variant="ghost" className="ml-auto" onClick={onViewDiff}>{t("chatPlanControl.viewChanges")}</Button>
      <Button size="xs" variant="ghost" onClick={onReapply}>{t("chatPlanControl.reapply")}</Button>
    </div>
  );
}

export function PlanPendingApplyBanner(
  { onPauseNow }: { onPauseNow?: () => void },
): React.JSX.Element {
  const { t } = useI18n();
  return (
    <div
      data-testid={PLAN_PENDING_APPLY_TESTID}
      role="status"
      className="flex items-start gap-2 rounded-control border border-warning/30 bg-warning/5 px-2.5 py-2 text-12"
    >
      <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
      <span>
        {t("chatPlanControl.pendingBefore")}<b>{t("chatPlanControl.pendingStrong")}</b>{t("chatPlanControl.pendingAfter")}
        {/*
          * issue #3318 —— 这句「要立刻生效请先暂停」本身就是一个暂停入口，
          * 而且它比按钮更毒：它是在**教用户去用一个不生效的动作**。调用方不给
          * `onPauseNow` 时整句连按钮一起不进 DOM（不是禁用、不是隐藏）。
          */}
        {onPauseNow && <>{t("chatPlanControl.pauseBefore")}<Button size="xs" variant="ghost" className="mx-0.5 h-5 px-1 text-warning underline" onClick={onPauseNow}>{t("chatPlanControl.pause")}</Button>{t("chatPlanControl.pauseAfter")}</>}
      </span>
    </div>
  );
}

export interface OrphanConstraintNoticeProps {
  readonly text: string;
  readonly formerStepContent: string;
  readonly onRemove?: () => void;
}

export function OrphanConstraintNotice(
  { text, formerStepContent, onRemove }: OrphanConstraintNoticeProps,
): React.JSX.Element {
  const { t } = useI18n();
  return (
    <div
      data-testid={PLAN_ORPHAN_CONSTRAINT_TESTID}
      role="status"
      className="flex items-center gap-2 rounded-control border border-warning/30 bg-warning/5 px-2.5 py-2 text-12"
    >
      <Unlink aria-hidden className="h-3.5 w-3.5 shrink-0 text-warning" />
      <span>{t("chatPlanControl.orphan", { text, step: formerStepContent })}</span>
      <Button size="xs" variant="ghost" className="ml-auto text-primary" onClick={onRemove}>{t("chatPlanControl.remove")}</Button>
    </div>
  );
}
