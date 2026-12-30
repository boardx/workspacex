import { QUICK_ACTION_CATALOG } from "@/lib/home-config-catalog";
import { guidedResearchRoute } from "@/lib/guided-research-routes";
import type { HomeConfig, QuickActionKey } from "@/lib/live-home-config";
import type { NavItem } from "@/lib/navigation";
import type { HomeResearch, Load } from "./use-home-work";

/**
 * 首屏主行动点与可继续工作选取（Refs #8867 / #8871，ANTIGRAVITY-HANDOFF.md §2.3）：
 * 1. 仅当 `recentWork` 开启且 `orgId` 非空时检查个人研究数据；加载中先给加载态，不提前回退；
 * 2. 若有 `status === "active"` 的进行中研究，取 `updatedAt` 最新的一项，链向 `guidedResearchRoute`；
 * 3. 无合适研究（含 `recentWork` 关闭、接口失败、全为已完成/失败、或后台 `orgId === null` 预览）时，
 *    回退至按组织 `order` 排列的首个已启用快捷入口，沿用其既有名称与路由；
 * 4. 若快捷入口也全部关闭，则只保留欢迎语与横幅文案，不渲染无去处按钮。
 */
export interface EnabledHomeQuickAction {
  readonly key: QuickActionKey;
  readonly item: NavItem;
}

export type PrimaryHomeAction =
  | { readonly kind: "loading" }
  | { readonly kind: "research"; readonly item: HomeResearch; readonly href: string }
  | { readonly kind: "quick-action"; readonly key: QuickActionKey; readonly item: NavItem; readonly href: string }
  | { readonly kind: "none" };

export function enabledQuickActions(actions: HomeConfig["quickActions"]): EnabledHomeQuickAction[] {
  return [...actions]
    .filter((action) => action.enabled)
    .sort((a, b) => a.order - b.order)
    .map(({ key }) => ({ key, item: QUICK_ACTION_CATALOG[key] }));
}

export function selectPrimaryHomeAction(input: {
  readonly orgId: string | null;
  readonly showRecent: boolean;
  readonly research: Load<HomeResearch[]> | undefined;
  readonly quickActions: HomeConfig["quickActions"];
}): PrimaryHomeAction {
  const { orgId, showRecent, research, quickActions } = input;
  if (showRecent && orgId !== null && research !== undefined) {
    if (research.status === "loading") {
      return { kind: "loading" };
    }
    if (research.status === "ready") {
      const active = [...research.items]
        .filter((item) => item.status === "active")
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
      if (active !== undefined) {
        return {
          kind: "research",
          item: active,
          href: guidedResearchRoute(active.sessionId, active.stage),
        };
      }
    }
  }

  const firstQuick = enabledQuickActions(quickActions)[0];
  if (firstQuick !== undefined) {
    return {
      kind: "quick-action",
      key: firstQuick.key,
      item: firstQuick.item,
      href: firstQuick.item.href,
    };
  }

  return { kind: "none" };
}
