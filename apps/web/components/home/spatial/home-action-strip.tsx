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
 * Calm Zero-Inbox "Action Required" Strip (`home-action-required`).
 *
 * - Renders `null` when there are 0 actionable items and no load error (Zero-State Calmness).
 * - Uses warm figure-ground separation (`bg-warning-tint/45 border-warning/25`) to clearly
 *   distinguish blocking decisions from resting white browsing cards below.
 * - Aggregates pending AI approvals, active calls, direct mentions, and due tasks with strict
 *   cross-section deduplication so nothing repeats across `/home`.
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
      className="flex flex-col gap-2 rounded-container border border-warning/25 bg-warning-tint/45 p-3 sm:px-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2" data-testid="home-action-required">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-pill bg-warning" />
          <h2 className="text-12 font-semibold text-card-foreground">
            {zh ? "需你处理" : "Action required"}
          </h2>
          {totalCount > 0 && (
            <span className="rounded-pill bg-warning-tint px-1.5 py-0.5 text-10 font-semibold text-warning-tint-foreground">
              {totalCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-12">
          {onOpenAllActivity && totalCount > items.length && (
            <button
              type="button"
              onClick={onOpenAllActivity}
              className="rounded-control font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {zh ? `查看全部 (${String(totalCount)})` : `View all (${String(totalCount)})`}
            </button>
          )}
          {showTasks && (
            <Link
              href="/tasks"
              prefetch={false}
              className="inline-flex items-center gap-0.5 rounded-control font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{zh ? "全部任务" : "All tasks"}</span>
              <ChevronRight size={13} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {hasError && (
        <p role="status" className="inline-flex items-center gap-1.5 px-0.5 text-12 text-destructive">
          <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
          <span>{zh ? "任务列表暂时无法加载，可前往全部任务查看。" : "Tasks could not be loaded right now."}</span>
        </p>
      )}

      {items.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {items.map((entry) => {
            const Icon = ENTRY_ICONS[entry.kind];
            return (
              <Link
                key={entry.id}
                href={entry.href}
                prefetch={false}
                className="group flex min-w-0 items-center justify-between gap-3 rounded-card border border-border-subtle bg-card/90 px-3 py-2 shadow-sm transition-all duration-fast hover:border-control-outline hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    <Icon size={14} aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
                    <strong className="truncate text-13 font-semibold text-card-foreground transition-colors duration-fast group-hover:text-brand-ink">
                      {entry.title}
                    </strong>
                    <span className="truncate text-11 text-muted-foreground">
                      {[entry.status, entry.detail].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                </div>

                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-control border border-border bg-background px-2.5 py-1 text-12 font-medium text-card-foreground transition-colors duration-fast group-hover:border-control-outline group-hover:bg-muted">
                  <span>{entry.action}</span>
                  <ChevronRight size={13} aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </aside>
  );
}
