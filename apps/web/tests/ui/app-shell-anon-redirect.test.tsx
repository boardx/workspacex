/**
 * 画布模板后台管理刷新掉回根目录一案的反证：`SessionAppShell` 检测到匿名态时，
 * 此前 `router.replace("/login")` 会把当前深链彻底丢掉。现在要带上
 * `?next=` 编码后的当前路径 + 查询串，见 `components/shell/app-shell.tsx`
 * 与 `lib/return-to.ts`。
 */
import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/lib/i18n/server", () => ({ readLocale: () => "zh-CN" }));

const sessionStatus = vi.hoisted(() => ({ current: "anonymous" as string }));
vi.mock("@/components/session/session-provider", () => ({
  GuestSessionProvider: () => <div data-testid="guest-workspace" />,
  useOptionalSession: () => ({ status: sessionStatus.current }),
}));

import RecPage from "@/app/rec/page";
import { AppShell } from "@/components/shell/app-shell";
import { EditionProvider } from "@/lib/edition";
import { GUEST_MODE_STORAGE_KEY } from "@/lib/onboarding/user-journey";

function setUrl(pathname: string, search = "") {
  window.history.replaceState({}, "", `${pathname}${search}`);
}

describe("SessionAppShell 匿名跳转带 next", () => {
  beforeEach(() => {
    replace.mockReset();
    window.localStorage.clear();
    sessionStatus.current = "anonymous";
  });

  it("刷新 /canvas/template-admin 时，跳转带上原路径的 ?next=", async () => {
    setUrl("/canvas/template-admin");
    render(
      <AppShell management previewRole={null}>
        <div>content</div>
      </AppShell>,
    );

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        `/login?next=${encodeURIComponent("/canvas/template-admin")}`,
      ),
    );
  });

  it.each(["/platform-admin/agent", "/org-admin/skill"])("访客模式下仍要求登录并保留后台深链 %s", async path => {
    setUrl(path, "?guest=1");
    render(<AppShell management previewRole={null}><div>content</div></AppShell>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/login?next=${encodeURIComponent(path)}`));
  });

  it.each([
    ["/home", "", "/login"],
    ["/home", "?guest=1", "/login"],
    ["/aidt", "?guest=1&group=alpha", "/login?next=%2Faidt%3Fgroup%3Dalpha"],
    ["/chat", "?projectId=abc", "/login?next=%2Fchat%3FprojectId%3Dabc"],
  ])("网页版匿名访问 %s%s 时清除旧访客状态并要求登录", async (path, search, target) => {
    setUrl(path, search);
    window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
    const view = render(<AppShell previewRole={null}>content</AppShell>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(target));
    expect(view.queryByTestId("guest-workspace")).toBeNull();
    expect(window.localStorage.getItem(GUEST_MODE_STORAGE_KEY)).toBeNull();
  });

  it("不会在登录状态尚未恢复时渲染访客工作区", () => {
    setUrl("/home", "?guest=1");
    sessionStatus.current = "loading";
    const view = render(<AppShell previewRole={null}>content</AppShell>);
    expect(view.queryByTestId("guest-workspace")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    ["/home", "", "/login"],
    ["/home", "?guest=1", "/login"],
    ["/chat", "?guest=1", "/login?next=%2Fchat"],
    ["/aidt", "?guest=1&group=alpha", "/login?next=%2Faidt%3Fgroup%3Dalpha"],
    ["/billing", "", "/login?next=%2Fbilling"],
    ["/canvas", "", "/login?next=%2Fcanvas"],
  ])("桌面端匿名访问 %s%s 清理访客状态并要求登录", async (path, search, target) => {
    setUrl(path, search);
    window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
    const view = render(<EditionProvider edition="local">
      <AppShell previewRole={null}>content</AppShell>
    </EditionProvider>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(target));
    expect(view.queryByTestId("guest-workspace")).toBeNull();
    expect(view.queryByText("content")).toBeNull();
    expect(window.localStorage.getItem(GUEST_MODE_STORAGE_KEY)).toBeNull();
  });

  it("桌面端进入项目录音页不能通过预览身份绕过登录", async () => {
    setUrl("/rec", "?mode=project&guest=1");
    const view = render(<EditionProvider edition="local">
      <RecPage searchParams={{ mode: "project" }} />
    </EditionProvider>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?next=%2Frec%3Fmode%3Dproject"));
    expect(view.queryByTestId("guest-workspace")).toBeNull();
    expect(view.queryByTestId("app-shell")).toBeNull();
  });

  it.each(["/home", "/billing", "/canvas"])("仅隔离测试版保留访客入口 %s", async path => {
    setUrl(path);
    const view = render(<EditionProvider edition="local" guestPreview>
      <AppShell previewRole={null}><div>content</div></AppShell>
    </EditionProvider>);
    expect(await view.findByTestId("guest-workspace")).toBeVisible();
    expect(replace).not.toHaveBeenCalled();
  });
});
