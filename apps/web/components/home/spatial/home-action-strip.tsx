"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChevronRight,
  MessageCircle,
  Sparkles,
  Video,
  type LucideIcon,
} from "lucide-react";
import { CONSULTING_ENTRY } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { ActionRequiredEntry, ActionRequiredProjection } from "./home-usability-model";

const ENTRY_ICONS: Record<ActionRequiredEntry["kind"], LucideIcon> = {
  meeting: Video,
  message: MessageCircle,
  notification: Bell,
  thread: Sparkles,
  task: CheckCircle2,
};

interface HomeActionStripProps {
  readonly projection: ActionRequiredProjection;
  readonly showTasks: boolean;
  readonly zh: boolean;
  readonly onOpenAllActivity?: () => void;
}

/**
 * R4: Calm Zero-Inbox "Action Required" Strip (`home-action-required`).
 *
 * - Renders `null` when there are 0 actionable items and no load error (Zero-State Calmness).
 * - Aggregates pending AI approvals, tasks assigned to me, direct mentions, and active calls
 *   in one compact, non-redundant card so nothing appears 3x across the screen.
 */
export function HomeActionStrip({
  projection,
  showTasks,
  zh,
  onOpenAllActivity,
}: HomeActionStripProps): JSX.Element | null {
  const { items, totalCount, hasError } = projection;

  if (items.length === 0 && !hasError) {
    return null;
  }

  return (
    <aside
      aria-label={zh ? "需你处理" : "Action required"}
      data-testid={showTasks ? "home-current-tasks" : "home-action-required"}
      className="flex flex-col gap-2 rounded-container border border-border bg-card p-3.5 shadow-sm sm:px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2" data-testid="home-action-required">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-pill bg-warning"
          />
          <h2 className="text-13 font-semibold text-card-foreground">
            {zh ? "需你处理" : "Action required"}
          </h2>
          {totalCount > 0 && (
            <span className="rounded-pill bg-warning-tint px-2 py-0.5 text-11 font-medium text-warning-tint-foreground">
              {totalCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-12">
          {onOpenAllActivity && totalCount > items.length && (
            <button
              type="button"
              onClick={onOpenAllActivity}
              className="font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {zh ? `查看全部 (${String(totalCount)})` : `View all (${String(totalCount)})`}
            </button>
          )}
          {showTasks && (
            <Link
              href="/tasks"
              prefetch={false}
              className="inline-flex items-center gap-0.5 font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{zh ? "全部任务" : "All tasks"}</span>
              <ChevronRight size={13} aria-hidden="true" />
            </Link>
          )}
          <Link
            href={CONSULTING_ENTRY.href}
            prefetch={false}
            className="hidden items-center gap-0.5 text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
          >
            <span>{zh ? "AI 转型项目大脑" : "Project brain"}</span>
          </Link>
        </div>
      </div>

      {hasError && (
        <p role="status" className="inline-flex items-center gap-1.5 text-12 text-destructive">
          <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
          <span>{zh ? "任务列表暂时无法加载，可前往全部任务查看。" : "Tasks could not be loaded right now."}</span>
        </p>
      )}

      {items.length > 0 && (
        <div className="divide-y divide-border-subtle">
          {items.map((entry) => {
            const Icon = ENTRY_ICONS[entry.kind];
            return (
              <Link
                key={entry.id}
                href={entry.href}
                prefetch={false}
                className="group flex min-w-0 items-center justify-between gap-3 py-2 first:pt-1 last:pb-0.5 transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-control"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-control",
                      entry.urgent
                        ? "bg-warning-tint text-warning-tint-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <Icon size={14} />
                  </span>
                  <div className="flex min-w-0 flex-col">
                    <strong className="truncate text-13 font-medium text-card-foreground transition-colors duration-fast group-hover:text-brand-ink">
                      {entry.title}
                    </strong>
                    <span className="truncate text-11 text-muted-foreground">
                      {[entry.status, entry.detail].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                </div>

                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-pill border border-border bg-background px-2.5 py-1 text-11 font-medium text-card-foreground transition-colors duration-fast group-hover:border-control-outline group-hover:bg-muted">
                  <span>{entry.action}</span>
                  <ChevronRight size={12} aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </aside>
  );
}
