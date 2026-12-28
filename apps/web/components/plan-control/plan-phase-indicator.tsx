"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { type PlanPhase } from "@repo/contracts/plan-control";

/**
 * F977 —— S1 六态指示器（`ui.md` 判据一）。
 *
 * ⚠ `phase` 是唯一输入，来自 `getPlanLedger.phase`（UC-1，服务端派生 I-7）。
 * 本组件**不重算** phase，也不维护第二份中文文案映射表——`PLAN_PHASE_LABEL_ZH`
 * 是单一事实源（`packages/contracts/src/plan-control.ts`，domain.md 一·5 的警告：
 * 本仓已因文案与枚举值分开维护漂移五次）。
 *
 * 判据一「当前态可读不靠颜色」：同时提供
 *   ① 文本高亮（当前态的文案本身加粗/换色，不是仅描边/仅色块）
 *   ② `aria-current="step"`（辅助技术能读出「当前所在这一步」）
 *   ③ `role="status"` 播报当前态中文文案（screen reader 主动播报，不需要用户去找）
 * 去掉 CSS 后仍能靠 DOM 结构（`aria-current` + `sr-only` 文本）读出在哪一态。
 *
 * issue #3132 —— 每一格加 `data-phase-step`（值 = `PlanPhase` 枚举值本身，不另造
 * 第二套命名），让 e2e 能机械判定"这条线上到底列了哪几态"，而不是靠中文文案反查。
 * `aria-current="step"` 仍然只落在**当前那一格**上
 * （不上移到根节点：根节点带上它就等于说"整条线都是当前步"，也会让"恰好一个
 * aria-current" 这条既有断言失真）。
 */
const PHASE_LINE: readonly PlanPhase[] = ["preparing", "planning", "executing", "approving", "done"];

export const PLAN_PHASE_INDICATOR_TESTID = "chat-task-workbench-phase-indicator";

export interface PlanPhaseIndicatorProps {
  readonly phase: PlanPhase;
  /** The chat disclosure already names the plan. Announce only its current state. */
  readonly compactLabel?: string;
}

export function PlanPhaseIndicator({ phase, compactLabel }: PlanPhaseIndicatorProps): React.JSX.Element {
  const { t } = useI18n();
  if (compactLabel) {
    return (
      <span
        data-testid={PLAN_PHASE_INDICATOR_TESTID}
        data-phase={phase}
        role="status"
        className={cn(
          "ml-auto inline-flex items-center gap-1.5 text-13 font-medium text-muted-foreground",
          phase === "failed" && "text-destructive",
          phase === "planning" && "text-accent-foreground",
        )}
      >
        <span aria-current="step">{compactLabel}</span>
      </span>
    );
  }
  if (phase === "cancelled") return <div data-testid={PLAN_PHASE_INDICATOR_TESTID} data-phase="cancelled" role="status" className="text-13 text-muted-foreground">{t("chatPlanControl.phase.cancelled")}</div>;
  if (phase === "failed") {
    return (
      <div
        data-testid={PLAN_PHASE_INDICATOR_TESTID}
        data-phase="failed"
        role="status"
        className="flex items-center gap-2 rounded-control border border-destructive/40 bg-destructive/5 px-3 py-1.5"
      >
        <AlertTriangle aria-hidden className="h-4 w-4 text-destructive" />
        <span className="text-13 font-medium text-destructive">{t("chatPlanControl.phase.failed")}</span>
      </div>
    );
  }

  return (
    <div
      data-testid={PLAN_PHASE_INDICATOR_TESTID}
      data-phase={phase}
      className="flex items-center gap-1 rounded-control border border-border-subtle bg-panel px-3 py-1.5"
    >
      {/* ③ role=status 播报：不依赖用户去找当前处于哪一态。 */}
      <span role="status" className="sr-only">{t("chatPlanControl.currentPhase", { phase: t(`chatPlanControl.phase.${phase}`) })}</span>
      {PHASE_LINE.map((p, i) => (
        <React.Fragment key={p}>
          {i > 0 && <span aria-hidden className="text-11 text-muted-foreground">›</span>}
          <span
            data-phase-step={p}
            // ② aria-current：辅助技术定位当前步骤。
            aria-current={p === phase ? "step" : undefined}
            className={cn(
              "rounded-control px-1.5 py-0.5 text-12 transition-colors duration-base",
              // ① 文本高亮：字重/配色变化，不只靠颜色色块。
              p === phase ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {t(`chatPlanControl.phase.${p}`)}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}
