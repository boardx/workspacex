"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Inbox,
  MessageCircle,
  RefreshCw,
  Sparkles,
  UsersRound,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { initialsOf } from "@/lib/home-format";
import { CONSULTING_ENTRY } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { Activity, ActivityGroup } from "./activity-model";
import { cleanWorkDisplayTitle } from "./home-usability-model";
import type { SpaceActivity } from "./use-space-activity";
import { roomSignal } from "./room-signals";

const icons = {
  meeting: Video,
  message: MessageCircle,
  notification: Bell,
  thread: Sparkles,
  task: CheckCheck,
};
const groupIcons = { team: UsersRound, ai: Sparkles, mine: Inbox };

function placeholder(group: ActivityGroup, zh: boolean) {
  if (group.loading) return zh ? "正在更新…" : "Updating…";
  if (group.incomplete) return zh ? "部分动态不可用" : "Activity unavailable";
  return group.empty;
}

export function ActivityPin({ group, zh, open }: { group: ActivityGroup; zh: boolean; open: () => void }) {
  const entry = group.entries[0];
  const signal = roomSignal(group, zh);
  const Icon = groupIcons[group.lane];
  const cleanTitle = entry ? cleanWorkDisplayTitle(entry.title) : "";
  return (
    <div className={"wx-pulse wx-" + group.lane} data-light={signal.light}>
      <button
        type="button"
        data-testid={"locate-" + group.lane}
        onClick={open}
        aria-label={[(zh ? "查看全部" : "All ") + group.label, signal.badge].filter(Boolean).join(" · ")}
        title={zh ? "展开此区域" : "Explore area"}
      >
        <Icon size={15} />
        <strong>{group.label}</strong>
        {signal.badge && <small className="wx-extra">{signal.badge}</small>}
        <ChevronDown size={13} />
      </button>
      <Link
        prefetch={false}
        data-testid={"direct-" + group.lane}
        href={entry?.href ?? group.shortcut.href}
        title={entry ? entry.action + " · " + cleanTitle : group.shortcut.label}
        aria-label={entry ? [entry.status, cleanTitle, entry.action].join(" · ") : group.shortcut.label}
      >
        <ArrowUpRight className="wx-open-arrow" size={15} />
        {entry ? (
          <>
            <strong>{cleanTitle}</strong>
            <span>
              {entry.status} <ArrowUpRight size={13} />
            </span>
          </>
        ) : (
          <span>
            {group.shortcut.label}
            <ArrowUpRight size={13} />
          </span>
        )}
      </Link>
    </div>
  );
}

function Entry({ item, lane }: { item: Activity; lane: ActivityGroup["lane"] }) {
  const Icon = icons[item.kind];
  const displayTitle = cleanWorkDisplayTitle(item.title);
  const metaText = [item.people?.length ? "" : item.status, item.detail].filter(Boolean).join(" · ");
  return (
    <Link
      prefetch={false}
      href={item.href}
      title={[displayTitle, item.detail, item.action].filter(Boolean).join(" · ")}
      className="group flex min-w-0 items-center gap-3 rounded-control px-3 py-2.5 transition-colors duration-fast hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-control",
          lane === "mine"
            ? "bg-warning-tint text-warning-tint-foreground"
            : lane === "ai"
              ? "bg-ai-tint text-ai-tint-foreground"
              : "bg-muted text-muted-foreground",
        )}
      >
        <Icon size={15} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="truncate text-13 font-medium text-card-foreground">{displayTitle}</strong>
        <span className="flex min-w-0 items-center gap-1.5 text-11 text-muted-foreground">
          {item.people?.length ? (
            <span className="inline-flex -space-x-1" aria-hidden="true">
              {item.people.slice(0, 3).map((name, i) => (
                <span
                  key={i}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-pill border border-card bg-muted text-9 font-semibold text-card-foreground"
                >
                  {initialsOf(name, 1)}
                </span>
              ))}
            </span>
          ) : null}
          <span className="truncate">{metaText}</span>
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-pill border border-border bg-card px-2 py-0.5 text-11 font-medium text-muted-foreground transition-colors duration-fast group-hover:border-control-outline group-hover:text-card-foreground">
        <span>{item.action}</span>
        <ChevronRight size={12} aria-hidden="true" />
      </span>
    </Link>
  );
}

function Empty({ group, zh }: { group: ActivityGroup; zh: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-12 text-muted-foreground">
      <span>{placeholder(group, zh)}</span>
      <Link
        prefetch={false}
        href={group.shortcut.href}
        className="inline-flex shrink-0 items-center gap-0.5 font-medium text-card-foreground transition-colors duration-fast hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-control"
      >
        <span>{group.shortcut.label}</span>
        <ArrowUpRight size={13} aria-hidden="true" />
      </Link>
    </div>
  );
}

export function ActivityDetail({ group, zh }: { group: ActivityGroup; zh: boolean }) {
  return (
    <div
      data-testid="area-activity"
      className="flex flex-col gap-2 rounded-card border border-border bg-card p-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <strong className="text-13 font-semibold text-card-foreground">{group.label}</strong>
        <Link
          prefetch={false}
          href={group.shortcut.href}
          className="inline-flex items-center gap-0.5 text-12 font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground"
        >
          <span>{group.shortcut.label}</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      </div>
      {!group.entries.length ? (
        <p className="px-1 text-12 text-muted-foreground">{placeholder(group, zh)}</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {group.entries.map((item) => (
            <Entry item={item} lane={group.lane} key={item.href} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Unified Tailwind + shadcn Activity Panel (renders cleanly inside right slide-over Drawer or standalone).
 * Zero legacy `.wx-activity` / `Activity.css` dependency, native Light & Dark mode, clean timestamps.
 */
export function ActivityPanel({
  groups,
  source,
  zh,
  showTasks,
  embedded = false,
}: {
  groups: ActivityGroup[];
  source: SpaceActivity;
  zh: boolean;
  showTasks: boolean;
  embedded?: boolean;
}) {
  const [selected, setSelected] = useState<ActivityGroup["lane"] | null>(null);
  const chosen = groups.find((g) => g.lane === selected);
  const clock = source.updatedAt
    ? new Date(source.updatedAt).toLocaleTimeString(zh ? "zh-CN" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";
  const incomplete = groups.some((g) => g.incomplete);
  const orderedGroups = [groups[2]!, groups[0]!, groups[1]!];
  const visible = chosen ? [chosen] : orderedGroups;

  const filterTabs: ReadonlyArray<{ id: ActivityGroup["lane"] | null; label: string }> = [
    { id: null, label: zh ? "全部" : "All" },
    { id: "mine", label: zh ? "等我参与" : "For me" },
    { id: "team", label: zh ? "团队" : "Team" },
    { id: "ai", label: "AI" },
  ];

  return (
    <aside
      data-testid={showTasks ? "home-current-tasks" : "room-tools"}
      aria-label={zh ? "协作动态" : "Activity"}
      className="flex h-full min-h-0 flex-col gap-4 text-card-foreground"
    >
      {/* Sub-header: Status clock + Refresh action (hides duplicate heading when embedded inside Drawer) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!embedded && (
            <h2 className="text-14 font-semibold text-card-foreground">{zh ? "协作动态" : "Activity"}</h2>
          )}
          {clock ? (
            <span className="text-11 text-muted-foreground">
              {zh ? `${clock} 更新` : `Updated ${clock}`}
            </span>
          ) : embedded ? (
            <span className="text-11 text-muted-foreground">{zh ? "实时同步中" : "Live updates"}</span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={source.refresh}
          aria-busy={source.refreshing}
          disabled={source.refreshing}
          title={zh ? "刷新动态" : "Refresh activity"}
          aria-label={zh ? "刷新动态" : "Refresh activity"}
          data-testid="refresh-activity"
          className="h-7 gap-1.5 px-2.5 text-12"
        >
          <RefreshCw
            size={13}
            aria-hidden="true"
            className={cn(source.refreshing && "animate-spin motion-reduce:animate-none")}
          />
          <span>
            {source.refreshing
              ? zh
                ? "更新中"
                : "Updating"
              : incomplete
                ? zh
                  ? "重试"
                  : "Retry"
                : zh
                  ? "刷新"
                  : "Refresh"}
          </span>
        </Button>
      </div>

      {/* Neutral Apple Segmented Filter Tabs */}
      <div
        role="group"
        aria-label={zh ? "筛选动态类别" : "Filter activity"}
        className="grid grid-cols-4 gap-1 rounded-control bg-muted p-1"
      >
        {filterTabs.map((tab) => {
          const active = selected === tab.id;
          return (
            <button
              key={tab.id ?? "all"}
              type="button"
              data-testid={`activity-tab-${tab.id ?? "all"}`}
              aria-pressed={active}
              onClick={() => setSelected(tab.id)}
              className={cn(
                "h-7 rounded-control px-2 text-12 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-card font-semibold text-card-foreground shadow-sm dark:bg-popover dark:ring-1 dark:ring-border"
                  : "font-medium text-muted-foreground hover:text-card-foreground",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {incomplete && (
        <p
          role="status"
          className="inline-flex items-center gap-1.5 rounded-control border border-warning/30 bg-warning-tint px-3 py-2 text-12 text-warning-tint-foreground"
        >
          <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
          <span>{zh ? "部分动态暂时无法加载" : "Some activity is unavailable"}</span>
        </p>
      )}

      {/* Activity Groups */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
        {visible.map((group) => {
          const Icon = groupIcons[group.lane];
          const count = group.entries.length;
          return (
            <section
              key={group.lane}
              data-testid={"activity-" + group.lane}
              className="flex flex-col overflow-hidden rounded-card border border-border-subtle bg-card"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                  <h3 className="truncate text-12 font-semibold text-card-foreground">{group.label}</h3>
                  {count > 0 && (
                    <span className="rounded-pill bg-muted px-1.5 py-0.5 text-10 font-semibold text-card-foreground">
                      {count}
                    </span>
                  )}
                </div>
                {(chosen || count > 1) && (
                  <button
                    type="button"
                    aria-expanded={!!chosen}
                    data-testid={"expand-" + group.lane}
                    onClick={() => setSelected(chosen ? null : group.lane)}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-control px-1.5 py-0.5 text-11 font-medium text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{chosen ? (zh ? "返回概览" : "Overview") : zh ? "查看全部" : "View all"}</span>
                    <ChevronRight size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="p-1">
                {count === 0 ? (
                  <Empty group={group} zh={zh} />
                ) : (
                  group.entries
                    .slice(0, chosen ? count : 1)
                    .map((item) => <Entry key={item.href} item={item} lane={group.lane} />)
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Footer shortcuts — direct bridge to 站内信 (/inbox), Tasks, and Project Brain */}
      <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3 text-12">
        <div className="flex items-center gap-3">
          <Link
            prefetch={false}
            href="/inbox"
            data-testid="activity-open-inbox"
            className="inline-flex items-center gap-1 font-medium text-card-foreground transition-colors duration-fast hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-control"
          >
            <Inbox size={13} aria-hidden="true" />
            <span>{zh ? "站内信" : "Inbox"}</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
          {showTasks && (
            <Link
              prefetch={false}
              href="/tasks"
              className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-control"
            >
              <span>{zh ? "全部任务" : "All tasks"}</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </Link>
          )}
        </div>
        <Link
          prefetch={false}
          href={CONSULTING_ENTRY.href}
          className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors duration-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-control"
        >
          <span>{zh ? "AI 转型项目大脑" : "Project brain"}</span>
          <ArrowUpRight size={12} aria-hidden="true" />
        </Link>
      </nav>
    </aside>
  );
}
