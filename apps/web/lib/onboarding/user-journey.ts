/**
 * Full-lifecycle user growth and onboarding engine:
 * guest -> registered -> pro.
 */
import type { Identity } from "@/lib/identity";
import { getStoredSessionToken } from "@/lib/api-client";
import { shellRuntimeBilingualZhCN } from "@/lib/i18n/namespaces/shell-runtime-bilingual";

export type UserLifecycleStage = "guest" | "registered" | "pro";

export interface OnboardingMilestone {
  readonly id: string;
  readonly stage: UserLifecycleStage;
  readonly category: "onboarding" | "offline" | "h2h" | "h2a" | "growth";
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly ctaLabel: string;
}

export const ONBOARDING_MILESTONES: readonly OnboardingMilestone[] = [
  {
    id: "try-guest-workspace",
    stage: "guest",
    category: "onboarding",
    title: "免登录打开核心工作台",
    description: "无需注册即可立即体验 AI 对话、深度研究、项目大脑、AIDT 与技能库。",
    href: "/home?guest=1",
    ctaLabel: "进入工作台",
  },
  {
    id: "first-canvas-or-3d",
    stage: "guest",
    category: "onboarding",
    title: "60 秒启动项目大脑或白板",
    description: "在项目大脑中规划 AI 转型路径，或打开无限白板与 AIDT 七步工作坊产出首个方案。",
    href: "/projects?guest=1",
    ctaLabel: "打开项目大脑",
  },
  {
    id: "test-offline-save",
    stage: "guest",
    category: "offline",
    title: "体验本地持久化与离线工作",
    description: "对话记录与白板草稿自动落盘本机，刷新或断网也不丢数据。",
    href: "/studio/board?guest=1",
    ctaLabel: "打开白板",
  },
  {
    id: "first-ai-chat",
    stage: "guest",
    category: "h2a",
    title: "完成首轮 AI 对话与技能调用",
    description: "向 AI 助手或数字专家提问，调用技能（Skill）把想法整理成结构化方案。",
    href: "/chat?guest=1",
    ctaLabel: "开始对话",
  },
  {
    id: "register-and-claim",
    stage: "registered",
    category: "offline",
    title: shellRuntimeBilingualZhCN["shell.onboarding.milestone.register-and-claim.title"],
    description: shellRuntimeBilingualZhCN["shell.onboarding.milestone.register-and-claim.desc"],
    href: "/register?claim=1",
    ctaLabel: shellRuntimeBilingualZhCN["shell.onboarding.milestone.register-and-claim.cta"],
  },
  {
    id: "h2h-message-or-voice",
    stage: "registered",
    category: "h2h",
    title: "与数字专家及团队协作共创",
    description: "在项目与技能工作流中协同推进任务，沉淀可复用的团队决策与产出物。",
    href: "/agent?guest=1",
    ctaLabel: "探索数字专家",
  },
  {
    id: "h2a-workflow",
    stage: "registered",
    category: "h2a",
    title: "跑通深度研究与 AIDT 工作流",
    description: "使用深度研究、AIDT 七步工作坊、用户访谈或智能问卷产出可复用的知识资产。",
    href: "/research?guest=1",
    ctaLabel: "探索深度研究",
  },
  {
    id: "invite-teammate",
    stage: "pro",
    category: "h2h",
    title: "创建团队组织并邀请同事",
    description: "3 步建队拉人，共享项目大脑、技能库、白板与组织知识库。",
    href: "/settings/organization",
    ctaLabel: "管理团队",
  },
  {
    id: "explore-pro-plan",
    stage: "pro",
    category: "growth",
    title: shellRuntimeBilingualZhCN["shell.onboarding.milestone.explore-pro-plan.title"],
    description: shellRuntimeBilingualZhCN["shell.onboarding.milestone.explore-pro-plan.desc"],
    href: "/billing",
    ctaLabel: shellRuntimeBilingualZhCN["shell.onboarding.milestone.explore-pro-plan.cta"],
  },
  {
    id: "pro-shortcuts",
    stage: "pro",
    category: "growth",
    title: "沉淀知识图谱与组织大脑",
    description: "将对话结论与本地文档蒸馏进个人长期记忆与组织大脑，双端离线/云端无缝召回。",
    href: "/brain?guest=1",
    ctaLabel: "打开知识大脑",
  },
] as const;

export const GUEST_OPEN_ROUTE_PREFIXES: readonly string[] = [
  "/studio",
  "/studio/board",
  "/canvas",
  "/workspace/messages",
  "/workspace/meetings",
  "/aidt",
  "/consulting",
  "/chat",
  "/skill",
  "/agent",
  "/projects",
  "/project",
  "/surveys",
  "/workflows",
  "/tasks",
  "/settings",
  "/profile",
  "/brain",
  "/studio/design-workbench",
  "/studio/feedback-drafts",
  "/rec",
  "/itv",
  "/research",
  "/studio/interview",
  "/studio/research",
  "/studio/survey",
  "/home",
  "/billing",
] as const;

export function isGuestAllowedPath(pathname: string): boolean {
  return GUEST_OPEN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export const GUEST_MODE_STORAGE_KEY = "wsx.guestMode.v1";
export const JOURNEY_STORAGE_KEY = "wsx.onboarding.journey.v1";
export const JOURNEY_DISMISSED_KEY = "wsx.onboarding.dismissed.v1";

export const GUEST_LOCAL_IDENTITY: Identity = {
  displayName: "本地访客",
  avatarUrl: null,
  // Wire value "consultant" represents the standard non-admin member role in OrgRole.
  orgRole: "consultant",
  org: {
    id: "guest-local-org",
    name: "本地访客空间",
    kind: "personal-local",
    team: null,
    avatarUrl: null,
    modelPolicy: "self-hosted-only",
  },
  projectRole: null,
  projectName: null,
  groupName: null,
};

export const STAGE_LABEL: Record<UserLifecycleStage, string> = {
  guest: "未注册访客 · 免登录本地体验",
  registered: shellRuntimeBilingualZhCN["shell.onboarding.stage.registered"],
  pro: "专业 / 团队用户",
};

function hasStorage(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
  } catch {
    return false;
  }
}

/** Outside React, use the same request-time edition as EditionProvider (app/layout.tsx). */
export function isGuestModeActive(queryOnly = false): boolean {
  if (typeof document === "undefined" || document.documentElement.dataset.edition !== "local"
    || document.documentElement.dataset.guestPreview !== "1") return false;
  if (!hasStorage() || getStoredSessionToken()) return false;
  if (new URLSearchParams(window.location.search).get("guest") === "1") {
    setGuestModeActive(true);
    return true;
  }
  return !queryOnly && window.localStorage.getItem(GUEST_MODE_STORAGE_KEY) === "1";
}

export function setGuestModeActive(active: boolean): void {
  if (!hasStorage()) return;
  if (active) {
    window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
  } else {
    window.localStorage.removeItem(GUEST_MODE_STORAGE_KEY);
  }
}

export function loadCompletedJourneySteps(): readonly string[] {
  if (!hasStorage()) return ["try-guest-workspace"];
  try {
    const raw = window.localStorage.getItem(JOURNEY_STORAGE_KEY);
    if (!raw) return ["try-guest-workspace"];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : ["try-guest-workspace"];
  } catch {
    return ["try-guest-workspace"];
  }
}

export function completeJourneyStep(milestoneId: string): readonly string[] {
  const current = new Set(loadCompletedJourneySteps());
  current.add(milestoneId);
  const next = Array.from(current);
  if (hasStorage()) {
    window.localStorage.setItem(JOURNEY_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function isJourneyBarCollapsed(): boolean {
  if (!hasStorage()) return false;
  return window.localStorage.getItem(JOURNEY_DISMISSED_KEY) === "1";
}

export function setJourneyBarCollapsed(collapsed: boolean): void {
  if (!hasStorage()) return;
  window.localStorage.setItem(JOURNEY_DISMISSED_KEY, collapsed ? "1" : "0");
}

export interface JourneySummary {
  readonly stage: UserLifecycleStage;
  readonly stageLabel: string;
  readonly completedCount: number;
  readonly totalCount: number;
  readonly percent: number;
  readonly nextBestAction: OnboardingMilestone | null;
  readonly pendingLocalCount: number;
}

export function computeJourneySummary(input: {
  readonly stage: UserLifecycleStage;
  readonly completedIds: readonly string[];
  readonly pendingLocalCount: number;
}): JourneySummary {
  const doneSet = new Set(input.completedIds);
  const completedCount = ONBOARDING_MILESTONES.filter((m) => doneSet.has(m.id)).length;
  const totalCount = ONBOARDING_MILESTONES.length;
  const percent = Math.round((completedCount / totalCount) * 100);

  // Prioritize unfinished milestones in the current stage before advancing.
  const stageOrder: UserLifecycleStage[] =
    input.stage === "guest"
      ? ["guest", "registered", "pro"]
      : input.stage === "registered"
        ? ["registered", "pro", "guest"]
        : ["pro", "registered", "guest"];

  let nextBestAction: OnboardingMilestone | null = null;
  for (const st of stageOrder) {
    const found = ONBOARDING_MILESTONES.find((m) => m.stage === st && !doneSet.has(m.id));
    if (found) {
      nextBestAction = found;
      break;
    }
  }

  return {
    stage: input.stage,
    stageLabel: STAGE_LABEL[input.stage],
    completedCount,
    totalCount,
    percent,
    nextBestAction,
    pendingLocalCount: input.pendingLocalCount,
  };
}
