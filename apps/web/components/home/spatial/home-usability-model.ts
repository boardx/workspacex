import type { HomeThread, HomeTasks, Load } from "../use-home-work";
import { workLinks } from "../home-work-cards";
import { taskFocusHref } from "@/lib/task-focus-href";
import type { Activity, ActivityGroup } from "./activity-model";

/**
 * Apple HIG × IDEO `/home` Usability & Signal-to-Noise Model (Refs #8988).
 *
 * Centralizes four pure usability invariants:
 * 1. Omit boilerplate/redundant eyebrow labels (e.g. generic English "Workspace").
 * 2. Strip auto-appended machine timestamps (`YYYY-MM-DD HH:mm`) from visual titles when relative time is shown.
 * 3. Filter stale empty placeholder chat threads ("新对话" / "New chat") from polluting top-4 recent work.
 * 4. Extract a single deduplicated "Action Required" inbox list and return `deduplicatedHrefs` so an item
 *    never appears 2x-3x across the same screen.
 */

const GENERIC_ORG_LABELS = new Set([
  "workspace",
  "workspacex",
  "default",
  "personal",
  "my workspace",
  "工作空间",
  "默认空间",
  "个人空间",
]);

const DEFAULT_BANNER_HEADLINES = new Set([
  "让创造更有人性，让协作更有效率",
  "make creativity more human and teamwork more effective",
]);

/**
 * Determines whether the organization actually customized its home banner content or artwork.
 * Prevents the 180px default orange billboard from reviving merely because an admin saved unrelated
 * settings (like recommended skills or theme colors) and updated `updatedAt`.
 */
export function hasCustomOrgBanner(config: {
  bannerHeadline?: string | null;
  bannerImageUrl?: string | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
}): boolean {
  if (config.bannerImageUrl && config.bannerImageUrl.trim().length > 0) return true;
  if (config.updatedAt === new Date(0).toISOString() && config.updatedBy === null) return false;
  const headline = (config.bannerHeadline ?? "").trim();
  if (!headline) return false;
  return !DEFAULT_BANNER_HEADLINES.has(headline.toLowerCase());
}

/** Returns true only when `orgName` carries real organizational identity worth showing above the greeting. */
export function shouldShowOrgEyebrow(orgName: string | null | undefined, displayName: string | null | undefined): boolean {
  const trimmed = (orgName ?? "").trim();
  if (!trimmed) return false;
  if (GENERIC_ORG_LABELS.has(trimmed.toLowerCase())) return false;
  if (displayName && trimmed.toLowerCase() === displayName.trim().toLowerCase()) return false;
  return true;
}

const TRAILING_MACHINE_TIMESTAMP_RE =
  /[\s·—–\-_(（]*\b20\d{2}[-/.](?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12]\d|3[01])(?:\s+|T)(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?[)）]*\s*$/;

/**
 * Removes trailing machine timestamps (e.g. `"免费多引擎搜索 · 语音转录 2026-12-04 23:46"`)
 * when a human-readable relative time is already rendered on the card/row.
 */
export function cleanWorkDisplayTitle(rawTitle: string, stripTimestamp = true): string {
  const trimmed = rawTitle.trim();
  if (!stripTimestamp || !trimmed) return trimmed;
  const cleaned = trimmed.replace(TRAILING_MACHINE_TIMESTAMP_RE, "").trim();
  return cleaned.length >= 2 ? cleaned : trimmed;
}

const PLACEHOLDER_THREAD_TITLES = new Set([
  "新对话",
  "新建对话",
  "未命名对话",
  "未命名",
  "new chat",
  "new conversation",
  "untitled",
  "untitled chat",
]);

/**
 * Identifies empty, untouched default chat sessions so they don't occupy top-4 recent work slots
 * ahead of real conversations, projects, or research reports.
 */
export function isStalePlaceholderThread(
  thread: Pick<HomeThread, "title" | "subtitle" | "artifactCount" | "status" | "lastActivityAt">,
  options: { hasMeaningfulWork: boolean; nowMs?: number } = { hasMeaningfulWork: false },
): boolean {
  if (thread.status === "running" || thread.status === "awaiting-approval") return false;
  if (thread.artifactCount > 0) return false;
  if (thread.subtitle && thread.subtitle.trim().length > 0) return false;
  const normalized = cleanWorkDisplayTitle(thread.title, true).toLowerCase();
  if (!PLACEHOLDER_THREAD_TITLES.has(normalized)) return false;

  if (options.hasMeaningfulWork) return true;
  if (!thread.lastActivityAt) return false;
  const parsed = Date.parse(thread.lastActivityAt);
  if (!Number.isFinite(parsed)) return false;
  const nowMs = options.nowMs ?? Date.now();
  return nowMs - parsed > 12 * 60 * 60 * 1000;
}

export interface ActionRequiredEntry {
  readonly id: string;
  readonly kind: Activity["kind"];
  readonly title: string;
  readonly status: string;
  readonly detail: string;
  readonly action: string;
  readonly href: string;
  readonly urgent: boolean;
}

export interface ActionRequiredProjection {
  readonly items: readonly ActionRequiredEntry[];
  readonly totalCount: number;
  readonly deduplicatedHrefs: ReadonlySet<string>;
  readonly hasError: boolean;
}

/**
 * Builds the unified, zero-duplication "Action Required" inbox strip.
 * Prioritizes:
 *   1. AI threads awaiting tool/permission approval (`awaiting-approval`)
 *   2. Active live team meetings (`huddles`)
 *   3. Direct mentions & tasks awaiting my judgment / todo
 *   4. Unread notifications summary
 */
export function buildActionRequiredProjection({
  groups,
  threads,
  tasks,
  showRecent,
  showTasks,
  zh,
}: {
  groups: readonly ActivityGroup[] | null;
  threads: Load<HomeThread[]>;
  tasks: Load<HomeTasks | null>;
  showRecent: boolean;
  showTasks: boolean;
  zh: boolean;
}): ActionRequiredProjection {
  const collected: ActionRequiredEntry[] = [];
  const seenHrefs = new Set<string>();

  const pushUnique = (entry: ActionRequiredEntry) => {
    if (!entry.href || seenHrefs.has(entry.href)) return;
    seenHrefs.add(entry.href);
    collected.push(entry);
  };

  // 1. Live activity projection when SpaceActivity is enabled (`groups !== null`)
  if (groups) {
    const teamGroup = groups.find((g) => g.lane === "team");
    const mineGroup = groups.find((g) => g.lane === "mine");

    // Active live calls first so a teammate waiting in a huddle is immediately joinable
    for (const item of teamGroup?.entries ?? []) {
      if (item.kind === "meeting") {
        pushUnique({
          id: `meeting:${item.href}`,
          kind: "meeting",
          title: cleanWorkDisplayTitle(item.title),
          status: item.status,
          detail: item.detail,
          action: item.action,
          href: item.href,
          urgent: true,
        });
      }
    }

    // All "for me" items (awaiting-approval threads, mentions, my tasks, unread notifications)
    for (const item of mineGroup?.entries ?? []) {
      pushUnique({
        id: `${item.kind}:${item.href}`,
        kind: item.kind,
        title: cleanWorkDisplayTitle(item.title),
        status: item.status,
        detail: item.detail,
        action: item.action,
        href: item.href,
        urgent: item.signal === "needs-access" || item.signal === "pending",
      });
    }
  } else {
    // 2. Local / fallback path when remote SpaceActivity is disabled: still surface awaiting-approval threads & my tasks
    if (showRecent && threads.status === "ready") {
      for (const thread of threads.items) {
        if (thread.status !== "awaiting-approval") continue;
        const href = workLinks.thread(thread);
        pushUnique({
          id: `thread:${thread.id}`,
          kind: "thread",
          title: cleanWorkDisplayTitle(thread.title),
          status: zh ? "等待许可" : "Awaiting approval",
          detail: zh ? "我的 AI 对话" : "My AI chat",
          action: zh ? "审阅" : "Review",
          href,
          urgent: true,
        });
      }
    }
    if (showTasks && tasks.status === "ready" && tasks.items) {
      for (const task of tasks.items.mine) {
        const href = taskFocusHref(task.id);
        const due = task.dueAt ? (zh ? `截止 ${task.dueAt.slice(0, 10)}` : `Due ${task.dueAt.slice(0, 10)}`) : "";
        pushUnique({
          id: `task:${task.id}`,
          kind: "task",
          title: cleanWorkDisplayTitle(task.title),
          status: zh ? "待办" : "To do",
          detail: due || (zh ? "我的任务" : "My tasks"),
          action: zh ? "处理" : "Open",
          href,
          urgent: Boolean(task.dueAt),
        });
      }
    }
  }

  const visibleItems = collected.slice(0, 3);
  // Only exclude hrefs that are actually visible in the top Action Required strip so nothing disappears silently!
  const deduplicatedHrefs = new Set(
    visibleItems
      .filter((item) => item.kind === "thread" || item.kind === "task")
      .map((item) => item.href),
  );

  return {
    items: visibleItems,
    totalCount: collected.length,
    deduplicatedHrefs,
    hasError: Boolean(showTasks && tasks.status === "error"),
  };
}
