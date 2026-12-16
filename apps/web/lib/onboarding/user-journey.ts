/**
 * 全生命周期用户成长与 Onboarding 引导引擎：
 *   未注册访客（guest）→ 注册免费用户（registered）→ 付费专业/团队用户（pro）
 *
 * 目标：让新用户 10 秒无门槛上手、60 秒拿到首个价值时刻、断网不丢数据、
 * 登录后一键认领本地创作上云，并平滑过渡到 H2H + H2A 专业协作与付费团队版。
 */
import type { Identity } from "@/lib/identity";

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
    title: "免登录打开工作台",
    description: "无需注册即可立即体验 2D 白板、3D 办公空间与本地离线工作流。",
    href: "/workspace/messages?guest=1",
    ctaLabel: "立即体验",
  },
  {
    id: "first-canvas-or-3d",
    stage: "guest",
    category: "onboarding",
    title: "60 秒产出首个作品",
    description: "打开真实 2D 无限白板画一张草图，或在 3D 会议空间布置你的个人工位与数据大屏。",
    href: "/studio/board",
    ctaLabel: "打开白板",
  },
  {
    id: "test-offline-save",
    stage: "guest",
    category: "offline",
    title: "体验断网本地持久化",
    description: "所有草稿通过 Yjs IndexedDB 自动落盘，飞机/无网模式下刷新也不丢数据。",
    href: "/workspace/messages?guest=1",
    ctaLabel: "查看同步状态",
  },
  {
    id: "first-ai-chat",
    stage: "guest",
    category: "h2a",
    title: "完成首轮 AI 助手对话",
    description: "向 AI 提问或调用技能（Skill），把想法一键整理成结构化方案。",
    href: "/chat",
    ctaLabel: "开始对话",
  },
  {
    id: "register-and-claim",
    stage: "registered",
    category: "offline",
    title: "注册账号并一键认领本地创作",
    description: "将离线/访客期间创作的白板、消息草稿与空间配置幂等同步到云端账号。",
    href: "/register?claim=1",
    ctaLabel: "免费注册并上云",
  },
  {
    id: "h2h-message-or-voice",
    stage: "registered",
    category: "h2h",
    title: "发起人与人实时消息或语音会议",
    description: "在 2D 频道或 3D 虚拟办公室中与同事实时沟通、发起流畅语音会议。",
    href: "/workspace/messages",
    ctaLabel: "进入协作空间",
  },
  {
    id: "h2a-workflow",
    stage: "registered",
    category: "h2a",
    title: "跑通一个 AI 专业工作流",
    description: "使用深度研究、用户访谈、实时录音转写或智能问卷产出可复用的知识资产。",
    href: "/research",
    ctaLabel: "探索深度研究",
  },
  {
    id: "invite-teammate",
    stage: "pro",
    category: "h2h",
    title: "创建团队组织并邀请同事",
    description: "3 步建队拉人，共享项目白板、3D 团队大厅与组织知识库。",
    href: "/settings/organization",
    ctaLabel: "管理团队",
  },
  {
    id: "explore-pro-plan",
    stage: "pro",
    category: "growth",
    title: "解锁专业版 / 团队版高阶算力",
    description: "按需查看云端旗舰大模型额度、多人权限治理与企业级数据合规权益。",
    href: "/billing",
    ctaLabel: "查看方案对比",
  },
  {
    id: "pro-shortcuts",
    stage: "pro",
    category: "growth",
    title: "掌握专业快捷键与双端联动",
    description: "桌面端（本地离线+云端超集）与浏览器端无缝衔接，键盘流倍增效率。",
    href: "/projects",
    ctaLabel: "进入项目台",
  },
] as const;

export const GUEST_OPEN_ROUTE_PREFIXES: readonly string[] = [
  "/studio/board",
  "/canvas",
  "/workspace/messages",
  "/aidt",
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
  orgRole: "admin",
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
  registered: "注册用户 · 云端与本地双栖",
  pro: "专业 / 团队用户",
};

function hasStorage(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function isGuestModeActive(): boolean {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    if (params.get("guest") === "1") {
      if (hasStorage()) window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
      return true;
    }
  }
  if (!hasStorage()) return false;
  return window.localStorage.getItem(GUEST_MODE_STORAGE_KEY) === "1";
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

  // 优先推荐当前阶段未完成的里程碑，再平滑推进到下一阶段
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
