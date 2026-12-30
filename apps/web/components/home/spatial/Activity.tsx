"use client";

import Link from "next/link";
import { useState } from "react";
import {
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
import { initialsOf } from "@/lib/home-format";
import { CONSULTING_ENTRY } from "@/lib/navigation";
import type { Activity, ActivityGroup } from "./activity-model";
import type { SpaceActivity } from "./use-space-activity";
import { roomSignal } from "./room-signals";
import "./Activity.css";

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
        title={entry ? entry.action + " · " + entry.title : group.shortcut.label}
        aria-label={entry ? [entry.status, entry.title, entry.action].join(" · ") : group.shortcut.label}
      >
        <ArrowUpRight className="wx-open-arrow" size={15} />
        {entry ? (
          <>
            <strong>{entry.title}</strong>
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

function Entry({ item }: { item: Activity }) {
  const Icon = icons[item.kind];
  return (
    <Link
      prefetch={false}
      className="wx-entry"
      href={item.href}
      title={[item.title, item.detail, item.action].filter(Boolean).join(" · ")}
    >
      <span className="wx-entry-icon">
        <Icon size={17} />
      </span>
      <span className="wx-entry-body">
        <strong>{item.title}</strong>
        <span className="wx-entry-meta">
          {item.people?.length ? (
            <span className="wx-faces" aria-hidden="true">
              {item.people.slice(0, 3).map((name, i) => (
                <b key={i}>{initialsOf(name, 1)}</b>
              ))}
            </span>
          ) : null}
          <span>{[item.people?.length ? "" : item.status, item.detail].filter(Boolean).join(" · ")}</span>
        </span>
      </span>
      <span className="wx-entry-action">
        {item.action}
        <ChevronRight size={13} />
      </span>
    </Link>
  );
}

function Empty({ group, zh }: { group: ActivityGroup; zh: boolean }) {
  return (
    <div className="wx-no-events">
      <span>{placeholder(group, zh)}</span>
      <Link prefetch={false} href={group.shortcut.href}>
        {group.shortcut.label}
        <ArrowUpRight size={13} />
      </Link>
    </div>
  );
}

export function ActivityDetail({ group, zh }: { group: ActivityGroup; zh: boolean }) {
  return (
    <div className={"wx-detail wx-" + group.lane} data-testid="area-activity">
      <div className="wx-detail-title">
        <strong>{group.label}</strong>
        <Link prefetch={false} href={group.shortcut.href}>
          {group.shortcut.label}
          <ArrowUpRight size={14} />
        </Link>
      </div>
      {!group.entries.length && <p>{placeholder(group, zh)}</p>}
      {group.entries.map((item) => (
        <Entry item={item} key={item.href} />
      ))}
    </div>
  );
}

export function ActivityPanel({
  groups,
  source,
  zh,
  showTasks,
}: {
  groups: ActivityGroup[];
  source: SpaceActivity;
  zh: boolean;
  showTasks: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const chosen = groups.find((g) => g.lane === selected);
  const clock = source.updatedAt
    ? new Date(source.updatedAt).toLocaleTimeString(zh ? "zh-CN" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";
  const incomplete = groups.some((g) => g.incomplete);
  const visible = chosen ? [chosen] : [groups[2]!, groups[0]!, groups[1]!];
  return (
    <aside
      data-testid={showTasks ? "home-current-tasks" : "room-tools"}
      className="wx-activity"
      aria-label={zh ? "协作动态" : "Activity"}
    >
      <div className="wx-activity-title">
        <h2>{zh ? "协作动态" : "Activity"}</h2>
        <button
          type="button"
          onClick={source.refresh}
          aria-busy={source.refreshing}
          disabled={source.refreshing}
          title={zh ? "刷新动态" : "Refresh activity"}
          aria-label={zh ? "刷新动态" : "Refresh activity"}
          data-testid="refresh-activity"
        >
          {source.refreshing
            ? zh
              ? "更新中"
              : "Updating"
            : incomplete
              ? zh
                ? "重试"
                : "Retry"
              : clock && (zh ? clock + " 更新" : "Updated " + clock)}
          <RefreshCw size={14} />
        </button>
      </div>
      {incomplete && (
        <p className="wx-partial" role="status">
          {zh ? "部分动态暂时无法加载" : "Some activity is unavailable"}
        </p>
      )}
      <div className="wx-groups">
        {visible.map((group) => {
          const Icon = groupIcons[group.lane];
          const count = group.entries.length;
          return (
            <section className={"wx-group wx-" + group.lane} key={group.lane} data-testid={"activity-" + group.lane}>
              <div className="wx-group-header">
                <Icon size={15} />
                <h3>{group.label}</h3>
                {count > 0 && <b>{count}</b>}
                {(chosen || count > 1) && (
                  <button
                    type="button"
                    aria-expanded={!!chosen}
                    data-testid={"expand-" + group.lane}
                    onClick={() => setSelected(chosen ? null : group.lane)}
                  >
                    {chosen ? (zh ? "返回概览" : "Overview") : zh ? "查看全部" : "View all"}
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
              {count === 0 ? (
                <Empty group={group} zh={zh} />
              ) : (
                group.entries.slice(0, chosen ? count : 1).map((item) => <Entry key={item.href} item={item} />)
              )}
            </section>
          );
        })}
      </div>
      <nav className="wx-activity-nav">
        {showTasks && (
          <Link prefetch={false} href="/tasks">
            {zh ? "全部任务" : "All tasks"}
            <ArrowUpRight size={13} />
          </Link>
        )}
        <Link prefetch={false} href={CONSULTING_ENTRY.href}>
          {zh ? "AI 转型项目大脑" : "Project brain"}
          <ArrowUpRight size={13} />
        </Link>
      </nav>
    </aside>
  );
}
