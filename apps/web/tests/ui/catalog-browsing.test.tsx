import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AiCatalogWorkspace } from "@/components/admin/ai-catalog-workspace";
import type { AiCatalogEntry, AiCatalogPage } from "@/lib/ai-catalog-admin";

const api = vi.hoisted(() => ({ list: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: api.replace }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: { currentOrgId: "org-a", userId: "u", sessionToken: "test" },
    identity: { orgRole: "admin" },
  }),
}));
vi.mock("@/lib/ai-catalog-admin", () => ({
  listCatalogReviews: async () => ({ counts: { pending: 0 } }),
  listPlatformAiCatalog: api.list,
  authorCatalog: () => ({ list: api.list }),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const entries: AiCatalogEntry[] = Array.from({ length: 3 }, (_, i) => ({
  id: "id-" + i, name: "Item " + i, description: "", kind: "agent", scope: "public",
  orgId: null, versionId: "v" + i, enabled: true, published: true, avatarUrl: null,
}));
const page: AiCatalogPage = { entries, nextCursor: "after" };
const press = (target: HTMLElement, key: string) => fireEvent.keyDown(target, { key });

it("browses views without navigating or discarding the active search", async () => {
  api.list.mockResolvedValue(page);
  render(<AiCatalogWorkspace scope="platform" kind="agent" />);
  await screen.findByText("Item 0");
  const tabs = within(screen.getByRole("group", { name: "Agent 目录" })).getAllByRole("button");
  const query = screen.getByRole("searchbox");
  fireEvent.change(query, { target: { value: "Item 1" } });
  expect(screen.getByTestId("platform-agent-count")).toHaveTextContent("已加载 3 项 · 匹配 1 项");
  press(tabs[0]!, "ArrowLeft");
  expect(tabs[2]).toHaveFocus();
  press(tabs[2]!, "Home");
  expect(tabs[0]).toHaveFocus();
  expect(tabs[0]).toHaveAttribute("aria-pressed", "true");
  expect(query).toHaveValue("Item 1");
  expect(api.replace).not.toHaveBeenCalled();
  expect(api.list).toHaveBeenCalledOnce();
});

it("stays within loaded entries when navigating from search and hides the pager in narrow detail", async () => {
  api.list.mockResolvedValue(page);
  render(<AiCatalogWorkspace scope="organization" orgId="org-a" kind="agent">{null}</AiCatalogWorkspace>);
  const rows = within(await screen.findByTestId("org-author-agent-list")).getAllByRole("button");
  const query = screen.getByRole("searchbox");
  expect(rows[0]).toHaveTextContent("平台");
  press(query, "ArrowUp");
  expect(rows[2]).toHaveFocus();
  press(rows[2]!, "PageUp");
  expect(rows[0]).toHaveFocus();
  press(rows[0]!, "PageDown");
  expect(rows[2]).toHaveFocus();
  press(rows[2]!, "Home");
  press(rows[0]!, "ArrowUp");
  expect(query).toHaveFocus();
  fireEvent.click(rows[1]!);
  expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "关闭详情" }));
  expect(screen.getByRole("button", { name: "加载更多" })).toBeEnabled();
  expect(api.list).toHaveBeenCalledOnce();
});

it("retains loaded rows and retries the failed cursor without reloading the first page", async () => {
  let fail!: (error: Error) => void;
  api.list.mockResolvedValueOnce(page)
    .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
    .mockResolvedValueOnce({ entries: [entries[2]], nextCursor: null });
  render(<AiCatalogWorkspace scope="platform" kind="agent" />);
  const pager = await screen.findByRole("button", { name: "加载更多" });
  fireEvent.click(pager);
  expect(pager).toBeDisabled();
  expect(pager).toHaveAttribute("aria-busy", "true");
  await act(async () => fail(new Error("offline")));
  expect(pager).toHaveAccessibleName("重试");
  expect(pager.parentElement).toContainElement(screen.getByRole("alert"));
  expect(screen.getByText("Item 0")).toBeVisible();
  fireEvent.click(pager);
  await screen.findByTestId("platform-agent-list");
  expect(api.list).toHaveBeenNthCalledWith(2, "agent", "after");
  expect(api.list).toHaveBeenNthCalledWith(3, "agent", "after");
  expect(screen.getAllByText("Item 2")).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});
