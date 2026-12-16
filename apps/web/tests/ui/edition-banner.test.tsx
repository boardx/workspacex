/**
 * 2026-09-22 —— 本地版标识条的三条反证：
 *   ① 在线版不挂任何标识（否则在线界面上会出现一条说谎的「数据不出本机」）；
 *   ② 本地版**无条件**挂（不是 `hidden lg:block`——那正是改动前那条提示的问题）；
 *   ③ 能力差异清单逐字来自契约，不是界面自己编的一句安慰。
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CAPABILITY_AVAILABILITY_LABEL, LOCAL_EGRESS_FACTS, capabilitiesMissingIn } from "@repo/contracts/deployment";
import { EditionProvider } from "@/lib/edition";
import { EditionBanner } from "@/components/shell/edition-banner";

afterEach(() => vi.unstubAllGlobals());

it("renders nothing in the cloud edition", () => {
  vi.stubGlobal("workspaceXDesktop", { openLocalModels: vi.fn() });
  render(<EditionProvider edition="cloud"><EditionBanner /></EditionProvider>);
  expect(screen.queryByTestId("edition-banner")).toBeNull();
});

it("opens and closes the in-page model manager dialog with current routing preset badge", () => {
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  const btn = screen.getByRole("button", { name: "模型管理 · A" });
  expect(btn).toBeTruthy();
  fireEvent.click(btn);
  const dialog = screen.getByRole("dialog", { name: "本地与云端模型配置管理" });
  expect(dialog).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "关闭模型管理" }));
  expect(screen.queryByRole("dialog", { name: "本地与云端模型配置管理" })).toBeNull();
});

it("keeps model management accessible while hiding desktop upgrade pill in a normal local browser session", () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  expect(screen.getByRole("button", { name: "模型管理 · A" })).toBeTruthy();
  expect(screen.queryByTestId("topbar-version-badge")).toBeNull();
  const updateCalls = fetchMock.mock.calls.filter(([u]) =>
    String(u).includes("/_core/update-") || String(u).includes("latest.json"),
  );
  expect(updateCalls).toHaveLength(0);
});

it("is always present in the local edition, with no responsive hiding", () => {
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  const banner = screen.getByTestId("edition-banner");
  expect(within(banner).getByTestId("edition-banner-label").textContent).toBe("本地版");
  // 反证：改动前顶栏那条提示带 `hidden lg:block`，笔记本以下整条不渲染。
  expect(banner.className).not.toMatch(/\bhidden\b/);
});

it("lists exactly the contract's capability gaps, with the contract's own reason", () => {
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  const gaps = capabilitiesMissingIn("local");
  expect(gaps.length).toBeGreaterThan(0);
  fireEvent.click(screen.getByTestId("edition-banner-toggle"));
  const list = screen.getByTestId("edition-capability-gaps");
  expect(list.children.length).toBe(gaps.length);
  for (const row of gaps) {
    const item = within(list).getByTestId(`edition-capability-gap-${row.id}`);
    expect(item.textContent).toContain(row.capability);
    expect(item.textContent).toContain(row.why);
    expect(within(item).getByTestId(`edition-capability-state-${row.id}`).textContent)
      .toBe(`本地版${CAPABILITY_AVAILABILITY_LABEL[row.local]}`);
  }
});

/*
 * R9 —— 这条横幅原本逐字写着「请求不出网」。那是假的：#3716 起本地版刻意挂了
 * `fetch_url` / `web_search`，用它们就会真的出网（`standard-web-service.ts` 那条路径
 * 还显式传 `localOnlyOrg: false`，不走个人本地组织的出站守卫）。一条假承诺比没有承诺更糟。
 */
it("never claims that requests do not leave the machine", () => {
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  const banner = screen.getByTestId("edition-banner").textContent ?? "";
  expect(banner).not.toContain("请求不出网");
  expect(banner).toContain("读网页");
});

it("classifies egress into the contract's three buckets, verbatim", () => {
  render(<EditionProvider edition="local"><EditionBanner /></EditionProvider>);
  fireEvent.click(screen.getByTestId("edition-banner-toggle"));
  const facts = screen.getByTestId("edition-egress-facts");
  expect(facts.children.length).toBe(LOCAL_EGRESS_FACTS.length);
  for (const fact of LOCAL_EGRESS_FACTS) {
    const row = within(facts).getByTestId(`edition-egress-${fact.id}`).textContent ?? "";
    expect(row).toContain(fact.when);
    expect(row).toContain(fact.statement);
  }
  // 「只在你明确要求时」那一条必须说清楚是什么离开了这台电脑
  const onRequest = LOCAL_EGRESS_FACTS.find((f) => f.id === "on-request");
  expect(onRequest?.statement).toContain("离开这台电脑");
});
