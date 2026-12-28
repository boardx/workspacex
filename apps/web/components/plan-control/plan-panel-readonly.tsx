"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { PlanStep, PlanStepStatus } from "@repo/contracts/plan-control";

/**
 * F977 —— S2 计划面板只读态（`ui.md` 判据二）。
 *
 * ⚠ `steps` 是 `getPlanLedger.steps`（UC-1）的直出——本组件不重算 phase/gate/progress，
 * 不自己解析引擎的 `write_todos` 参数。全程不出现 `write_todos` 字面串（I-15，
 * `chat-task-workbench-copy.spec.ts` 的 TW-COPY-1 黑名单已覆盖，本组件只保证不违反）。
 *
 * 三种步骤状态各有 `aria-label`，不只靠图标（辅助技术单独播报状态文案，
 * 不依赖图标的视觉形状）。约束缩进挂在宿主步骤下（DOM 结构本身表达"属于哪一步"，
 * 不是靠视觉缩进这一件事撑住语义）。
 */
export const PLAN_STEP_TESTID = "chat-task-workbench-plan-step";
export const PLAN_PANEL_TESTID = "chat-task-workbench-plan-panel";


/**
 * issue #2476 —— 步骤序号徽标：圆形 + 序号，替代此前"只有一个状态图标、没有序号"
 * 的呈现。**状态信息不因此丢失**——完成态仍然是 `CheckCircle2`（对勾本身就是
 * 状态，不需要再叠一个数字），进行中/待执行才显示序号，且序号徽标本身按状态
 * 换色（`--accent` 进行中 / 描边 待执行），不是纯装饰。
 */
function StepBadge({ status, index, stopped }: { status: PlanStepStatus; index: number; stopped: boolean }): React.JSX.Element {
  if (status === "completed") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground">
        <CheckCircle2 aria-hidden className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-11 font-medium",
        status === "in_progress" && !stopped ? "bg-accent text-accent-foreground" : "border border-border text-muted-foreground",
      )}
    >
      {index + 1}
    </span>
  );
}

export interface PlanPanelReadOnlyProps {
  readonly steps: readonly PlanStep[];
  readonly inline?: boolean;
  readonly compact?: boolean;
  /** Run 已失败/取消时，旧账本的进行中状态仅表示停止前快照。 */
  readonly executionStopped?: boolean;
}

export function PlanPanelReadOnly({ steps, compact = false, executionStopped = false, inline = false }: PlanPanelReadOnlyProps): React.JSX.Element {
  const { t } = useI18n();
  return (
    /*
     * issue #3245② —— `shrink-0` 不是装饰，是这块能不能滚的开关。
     *
     * 宿主 `copilotkit-v2-plan-control.tsx` 的根是 `flex flex-col max-h-48/64
     * overflow-y-auto`。本卡片在那个 flex 列里是一个 flex item，默认 `flex-shrink:1`；
     * 而它自己带 `overflow-hidden`，这会把 CSS 的「自动最小尺寸」（`min-height:auto`）
     * 解析成 0 —— 于是浏览器认为它可以被压缩到任意矮，压到正好等于容器高度，
     * 容器因此永远算不出溢出：真浏览器实测 `scrollHeight === clientHeight === 256`、
     * `scrollTop` 推不动，而第 12 步的底边在 990px（容器底边 800px）。
     * 人类看到的「计划多的时候不能上下滚动、看不到后面的步骤」就是这个。
     *
     * 加 `shrink-0` 之后同一夹具实测 `scrollHeight 458 > clientHeight 256`、
     * `scrollTop` 推到 202、末步底边 788 落回容器内。判据见
     * `e2e/chat-plan-panel-scroll-geometry.spec.ts`。
     */
    <Card data-testid={PLAN_PANEL_TESTID} data-plan-mode="read" className={cn("w-full shrink-0 overflow-hidden", compact && "border-0 bg-transparent shadow-none")}>
      {/*
        issue #2476 —— 卡头改成独立的、`--accent` 浅底的标题区，跟下面的步骤列表
        分层：卡头只回答"这是什么计划"，不跟步骤内容混排。复用既有 `--accent`
        （F19 已定义、2026-08-27 改版未触碰的浅青绿 token），不是新色。
      */}
      {!compact && <div className="flex items-center gap-2 border-b border-border-subtle bg-accent px-3 py-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-9 font-medium uppercase tracking-wide text-accent-foreground/70">Plan</span>
          <span className="text-13 font-semibold text-accent-foreground">{t("chatPlanControl.currentPlan")}</span>
        </div>
        <Badge tone="neutral" className="ml-auto text-10">{t("chatPlanControl.steps", { count: steps.length })}</Badge>
      </div>}
      <CardContent className={cn("flex flex-col gap-2 py-3", inline && "p-0")}>
        <ol className={cn("flex flex-col gap-1.5", inline && "gap-2.5")}>
          {steps.map((step, index) => (
            <li
              key={step.planStepId}
              data-testid={PLAN_STEP_TESTID}
              data-plan-status={step.status}
              className="flex flex-col gap-1"
            >
              <div className={cn("flex items-center gap-2 rounded-control px-1 py-0.5", inline && "items-start gap-3")}>
                <StepBadge status={step.status} index={index} stopped={executionStopped} />
                <span className={cn(
                  "min-w-0 break-words text-13",
                  inline && "text-14 leading-relaxed sm:text-16",
                  step.status === "completed" && "text-muted-foreground line-through",
                )}>
                  {step.content}
                </span>
                {/* aria-label 承载状态文案：不是只靠上面那个徽标的形状/颜色。 */}
                <span aria-label={t(executionStopped && step.status === "in_progress" ? "chatPlanControl.step.stopped" : `chatPlanControl.step.${step.status}`)} className={cn("ml-auto text-10 text-muted-foreground", inline && step.status === "pending" && "sr-only")}>
                  {t(executionStopped && step.status === "in_progress" ? "chatPlanControl.step.stopped" : `chatPlanControl.step.${step.status}`)}
                </span>
              </div>
              {step.constraints.map((c) => (
                // 约束缩进挂在宿主 step 的 <li> 内部——DOM 层级本身就是"属于这一步"的证据。
                <div
                  key={c.constraintId}
                  data-testid="chat-task-workbench-plan-constraint"
                  className="ml-7 flex items-center gap-1.5 rounded-control border border-border-subtle bg-panel px-2.5 py-1"
                >
                  <span className="text-11 text-muted-foreground" aria-hidden>↳</span>
                  <span className="text-12 text-background-foreground">{c.text}</span>
                  <Badge tone="outline" className="text-10">{t("chatPlanControl.constraint")}</Badge>
                </div>
              ))}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
