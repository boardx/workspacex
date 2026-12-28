"use client";

import * as React from "react";

/**
 * 2026-09-02 composer 重设计——工具栏的 32px 圆形图标按钮（材料 / 技能）。
 * 名称不常驻，悬停显示（`title`），读屏走 `aria-label`。`pressed` 为开关型按钮的
 * 开启态：反色实心（issue #2770 删掉「任务模式」开关后工具行暂无开关型按钮，能力保留）。
 * 右上角可挂一个小数字角标（材料数 / 已挂技能数）。
 * 尺寸按设计稿 2x 截图折算：直径 32、描边 1、图标 16、间距 10。
 */
export const ComposerIconButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    readonly label: string;
    readonly subtle?: boolean;
    readonly pressed?: boolean;
    readonly badge?: number;
    readonly badgeTestId?: string;
  }
>(function ComposerIconButton({ label, subtle, pressed, badge, badgeTestId, className, children, ...rest }, ref) {
  return (
    <span className={subtle ? "relative flex" : "relative inline-flex"}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        title={rest.title ?? label}
        aria-pressed={pressed}
        className={[
          "flex h-8 w-8 items-center justify-center border transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:border-transparent disabled:text-disabled-foreground",
          subtle ? "rounded-lg sm:h-9 sm:w-9" : "rounded-pill disabled:bg-disabled",
          pressed
            ? "border-inverse bg-inverse text-inverse-foreground hover:bg-primary-hover"
            : subtle
              ? "border-transparent text-card-foreground enabled:hover:bg-muted"
              : "border-border bg-panel-alt text-card-foreground hover:bg-muted",
          className ?? "",
        ].join(" ")}
        {...rest}
      >
        {children}
      </button>
      {badge !== undefined && badge > 0 ? (
        <span
          data-testid={badgeTestId}
          className="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-pill bg-inverse px-1 text-9 font-medium tabular-nums text-inverse-foreground"
        >
          {badge}
        </span>
      ) : null}
    </span>
  );
});
