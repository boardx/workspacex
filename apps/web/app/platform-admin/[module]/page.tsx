import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { PlatformConfigurationScreen } from "@/components/admin/platform-configuration-screen";
import { AdminNav } from "@/components/admin/admin-nav";
import { PlatformAiCatalog } from "@/components/admin/platform-ai-catalog";
import { ModelScreen } from "@/components/admin/model-screen";
import { McpScreen } from "@/components/admin/mcp-screen";
import { OpsStatusScreen } from "@/components/admin/ops-status-screen";
import { FeedbackDraftsScreen, DesignLoopInboxAdminScreen, DesignWorkbenchAdminScreen } from "@/components/admin/design-loop-screens";
import { TelemetrySettingsScreen } from "@/components/admin/telemetry-settings-screen";
import { PlatformOrganizationsScreen } from "@/components/admin/platform-organizations-screen";
import { PlatformMembersScreen } from "@/components/admin/platform-members-screen";
import { resolvePreviewState, type UiState } from "@/lib/ui-state";
import { resolvePreviewRole } from "@/lib/identity";
import type { AdminModuleKey } from "@/lib/admin-nav-metadata";
import { PLATFORM_ADMIN_MODULE_ROUTES, platformAdminModuleStaticParams } from "@/lib/platform-admin-routes";

/**
 * 平台后台 `/platform-admin/<module>`（2026-09-02 人类直接裁决，后台切成两面——见
 * `lib/mock/admin.ts` 的 `AdminScope`）。
 *
 * 这一面管的是**整个平台**而不是当前组织：AI 能力目录（Agent / 模型 / MCP，2026-09-02
 * 第二次裁决迁入）、全平台账号名册（平台成员）、全体用户反馈（反馈与迭代）。页头不挂「组织：xxx」身份卡（`hideOrgIdentity`），左栏只画平台面的组。
 *
 * 路由段 → 模块键的表在 `lib/platform-admin-routes.ts`；这里只接模块键 → 屏组件。
 * 两张表的键集合与 `adminNavForScope("platform")` 声明的 href 三方一致，由
 * `tests/ui/admin-scope-split.test.tsx` 机械核对——只补左栏不给落点 = 点进去 404。
 *
 * ⚠ B3.6（2026-09-04，旧屏退役）：`/platform-admin/feedback`（旧的「反馈与迭代」
 *   后台两列屏，`feedback-screen.tsx`）已删除，改成 301 到 `/platform-admin/inbox`
 *   （`REDIRECTS`，先于 `PLATFORM_ADMIN_ROUTES`/`SCREENS` 判定）——新屏是严格超集
 *   （三类来源统一投影 + 同一套四态状态机 + 看板/列表 + drawer），不留死链也不留旧屏。
 */
const REDIRECTS: Partial<Record<string, string>> = {
  feedback: "/platform-admin/inbox",
};

const SCREENS: Partial<Record<AdminModuleKey, (p: { state: UiState }) => React.ReactNode>> = {
  agent: () => <PlatformAiCatalog kind="agent"/>,
  skill: () => <PlatformAiCatalog kind="skill"/>,
  model: ModelScreen,
  mcp: McpScreen,
  platform: PlatformMembersScreen,
  organizations: PlatformOrganizationsScreen,
  "ops-status": OpsStatusScreen,
  telemetry: TelemetrySettingsScreen,
  "feedback-drafts": FeedbackDraftsScreen,
  inbox: DesignLoopInboxAdminScreen,
  "design-workbench": DesignWorkbenchAdminScreen,
  configuration: PlatformConfigurationScreen,
};

export function generateStaticParams() {
  return [...platformAdminModuleStaticParams(), ...Object.keys(REDIRECTS).map((module) => ({ module }))];
}

export default function PlatformAdminModulePage({
  params, searchParams,
}: {
  params: { module: string };
  searchParams: { state?: string; as?: string; org?: string };
}) {
  const redirectTo = REDIRECTS[params.module];
  if (redirectTo) redirect(redirectTo);

  const key = PLATFORM_ADMIN_MODULE_ROUTES[params.module];
  const Screen = key ? SCREENS[key] : undefined;
  if (!key || !Screen) notFound();

  const state = resolvePreviewState(searchParams.state);
  const previewRole = resolvePreviewRole(searchParams.as);

  return (
    <AppShell management previewRole={previewRole} left={<AdminNav active={key} scope="platform" />}>
      <Screen state={state} />
    </AppShell>
  );
}
