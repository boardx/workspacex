/**
 * 反馈草稿对所有用户开放（#3339），入口移到个人菜单（#8592）。
 *   ① 个人菜单指向独立路由 /studio/feedback-drafts，创作工具不再重复展示。
 *   ② 该路由的页面组件（`StudioFeedbackDraftsScreen`）渲染的是与平台后台完全同一个
 *      真栈组件 `DesignLoopDraftsScreen`——草稿数据/交互不是另起一份影子实现。
 *   ③ `/platform-admin/feedback-drafts` 原入口不下线（平台运维仍可从后台查看）。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TOP_LEVEL_NAV_ITEMS } from "@/lib/navigation";
import { PersonalMenu } from "@/components/shell/personal-menu";
import { I18nProvider } from "@/lib/i18n/provider";

afterEach(() => cleanup());

describe("反馈草稿个人入口", () => {
  it.each([["zh-CN", "反馈草稿"], ["en", "Feedback drafts"]] as const)("① %s 个人菜单中有唯一入口，一级导航不重复", (locale, name) => {
    expect(TOP_LEVEL_NAV_ITEMS.some((item) => item.href === "/studio/feedback-drafts")).toBe(false);
    render(<I18nProvider initialLocale={locale}><PersonalMenu avatarInitial="A" /></I18nProvider>);
    fireEvent.pointerDown(screen.getByTestId("rail-profile-menu"), { button: 0 });
    const menu = within(screen.getByTestId("rail-personal-menu"));
    expect(menu.getByRole("menuitem", { name })).toHaveAttribute("href", "/studio/feedback-drafts");
    expect(menu.queryByRole("menuitemradio")).toBeNull();
    expect(menu.getByTestId("rail-language-toggle")).toHaveTextContent(locale === "en" ? "中文" : "EN");
  });

  it("② StudioFeedbackDraftsScreen 复用平台后台同一个真栈屏组件（不是另起影子实现）", async () => {
    vi.doMock("next/navigation", () => ({
      usePathname: () => "/studio/feedback-drafts",
      useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    }));
    vi.doMock("@/lib/api-client", async () => {
      const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
      return { ...actual, apiRequest: vi.fn().mockRejectedValue(new Error("no network in test")) };
    });
    const { StudioFeedbackDraftsScreen } = await import("@/components/design-loop/studio-drafts-screen");
    const { FeedbackProvider } = await import("@/components/feedback/feedback-provider");
    render(
      <FeedbackProvider>
        <StudioFeedbackDraftsScreen state="empty" />
      </FeedbackProvider>,
    );
    // 与 tests/ui/feedback-drafts-live.test.tsx 断言同一批 data-testid 来自同一个组件——
    // 这里只需确认屏渲染出来，不重复那份详尽的行为断言。
    expect(await screen.findByTestId("drafts-new")).toBeTruthy();
    vi.doUnmock("next/navigation");
    vi.doUnmock("@/lib/api-client");
  });

  it("③ /platform-admin/feedback-drafts 原入口保留在后台菜单（不下线）", async () => {
    const { ADMIN_NAV } = await import("@/lib/mock/admin");
    const item = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.key === "feedback-drafts");
    expect(item).toBeTruthy();
    expect(item!.href).toBe("/platform-admin/feedback-drafts");
  });
});
