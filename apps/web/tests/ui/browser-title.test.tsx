import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MobileTabs } from "@/components/shell/mobile-tabs";
import { I18nProvider } from "@/lib/i18n/provider";
import { BrowserTitleProvider, useBrowserTitle } from "@/components/system/browser-title";

// This suite exercises the explicitly enabled teaching navigation; default-off behavior is covered by module compatibility tests.
vi.mock("@/lib/aidt-module-config", () => ({ isAidtModuleEnabled: () => true }));

const route = vi.hoisted(() => ({ pathname: "/projects", search: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useSearchParams: () => new URLSearchParams(route.search) }));
afterEach(cleanup);

function ContentTitle({ name }: { name?: string }) {
  useBrowserTitle(name);
  return null;
}
function app(name?: string) {
  return <I18nProvider initialLocale="zh-CN"><BrowserTitleProvider><ContentTitle name={name} /></BrowserTitleProvider></I18nProvider>;
}

it("uses module names and replaces them with saved content names when available", () => {
  route.pathname = "/projects";
  const view = render(app());
  expect(document.title).toBe("项目");
  route.pathname = "/projects/project-1";
  view.rerender(app("课程项目"));
  expect(document.title).toBe("课程项目");
  view.rerender(app("改名后的项目"));
  expect(document.title).toBe("改名后的项目");
  route.pathname = "/inbox";
  view.rerender(app());
  expect(document.title).toBe("站内信");
  route.pathname = "/org-admin/invites";
  view.rerender(app());
  expect(document.title).toBe("邀请");
});

it("restores the content name after query-only navigation replaces server metadata", () => {
  route.pathname = "/projects/project-1";
  route.search = "tab=overview";
  const view = render(app("课程项目"));
  expect(document.title).toBe("课程项目");
  document.title = "工作台";
  route.search = "tab=content";
  view.rerender(app("课程项目"));
  expect(document.title).toBe("课程项目");
});

it("resolves the separate AIDT navigation title in both languages without crashing", () => {
  route.pathname = "/aidt/p1";
  const view = render(<I18nProvider initialLocale="zh-CN"><BrowserTitleProvider><span>AIDT</span></BrowserTitleProvider></I18nProvider>);
  expect(document.title).toBe("AIDT");
  view.unmount();
  render(<I18nProvider initialLocale="en"><BrowserTitleProvider><span>AIDT</span></BrowserTitleProvider></I18nProvider>);
  expect(document.title).toBe("AIDT");
});

it("keeps AIDT independently reachable in mobile navigation", () => {
  route.pathname = "/aidt/p1";
  render(<I18nProvider initialLocale="zh-CN"><MobileTabs /></I18nProvider>);
  expect(screen.getByTestId("mobile-tab-aidt")).toHaveAttribute("href", "/aidt");
  expect(screen.getByTestId("mobile-tab-aidt")).toHaveAttribute("aria-current", "page");
  expect(screen.getByTestId("mobile-tab-projects")).toHaveAttribute("href", "/projects");
});


it("presents permitted apps in the mobile directory and identifies the current nested page", () => {
  route.pathname = "/studio/board/example";
  render(<I18nProvider initialLocale="zh-CN"><MobileTabs viewer={{ orgName: "远洋", orgRole: "member" }} /></I18nProvider>);
  fireEvent.click(screen.getByRole("button", { name: "应用" }));
  const directory = within(screen.getByRole("dialog", { name: "工作区应用" }));
  expect(directory.getByRole("link", { name: "白板" })).toHaveAttribute("aria-current", "page");
  expect(directory.getByRole("link", { name: "访谈" })).toHaveAttribute("href", "/itv");
  expect(directory.queryByRole("link", { name: "组织后台" })).toBeNull();
  expect(directory.queryByRole("link", { name: "平台后台" })).toBeNull();
});

it("uses the same recording name in the app directory and browser title", () => {
  route.pathname = "/rec";
  render(app());
  expect(document.title).toBe("录音转写");
});

it("keeps the drafts title and mobile language switch outside the personal menu", () => {
  route.pathname = "/studio/feedback-drafts";
  render(
    <I18nProvider initialLocale="zh-CN">
      <BrowserTitleProvider><MobileTabs viewer={{ orgName: "远洋", orgRole: "member" }} /></BrowserTitleProvider>
    </I18nProvider>,
  );
  expect(document.title).toBe("反馈草稿");
  expect(screen.getByTestId("mobile-tab-me")).toHaveAttribute("aria-current", "page");
  fireEvent.click(screen.getByTestId("mobile-apps"));
  const directory = within(screen.getByTestId("mobile-app-directory"));
  expect(directory.queryByRole("link", { name: "反馈草稿" })).toBeNull();
  fireEvent.click(directory.getByTestId("mobile-language-toggle"));
  expect(document.title).toBe("Feedback drafts");
  expect(directory.getByTestId("mobile-language-toggle")).toHaveTextContent("中文");
});

it("keeps organization settings within the administration destination for administrators", () => {
  route.pathname = "/org-admin/profile";
  render(<I18nProvider initialLocale="zh-CN"><MobileTabs viewer={{ orgName: "测试组织", orgRole: "admin" }} /></I18nProvider>);
  fireEvent.click(screen.getByRole("button", { name: "应用" }));
  const directory = within(screen.getByRole("dialog", { name: "工作区应用" }));
  expect(directory.getByRole("link", { name: "组织后台" })).toHaveAttribute("aria-current", "page");
  expect(directory.queryByRole("link", { name: "平台后台" })).toBeNull();
});
