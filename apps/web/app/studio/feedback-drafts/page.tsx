import { AppShell } from "@/components/shell/app-shell";
import { StudioFeedbackDraftsScreen } from "@/components/design-loop/studio-drafts-screen";
import { resolvePreviewState } from "@/lib/ui-state";
import { resolvePreviewRole } from "@/lib/identity";

/**
 * 个人菜单「反馈草稿」的独立落点，保留原 Studio 路由。
 *
 * 与 `/platform-admin/feedback-drafts`（`app/platform-admin/[module]/page.tsx`）
 * 复用同一个真栈组件（`DesignLoopDraftsScreen`），区别只是这里不套 `AdminNav`。
 * 平台后台那个入口本身不下线，两者是独立路由、独立入口。
 */
export default function StudioFeedbackDraftsPage({
  searchParams,
}: {
  searchParams: { state?: string; as?: string };
}) {
  const state = resolvePreviewState(searchParams.state);
  const previewRole = resolvePreviewRole(searchParams.as);

  return (
    <AppShell previewRole={previewRole}>
      <StudioFeedbackDraftsScreen state={state} />
    </AppShell>
  );
}
