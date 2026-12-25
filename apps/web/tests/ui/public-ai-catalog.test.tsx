import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { AiCatalogPage } from "@/lib/ai-catalog-admin";
const state = vi.hoisted(() => ({
  org: "org-a",
  role: "admin",
  list: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: { currentOrgId: state.org, userId: "u", sessionToken: "t" },
    identity: { orgRole: state.role },
  }),
}));
vi.mock("@/lib/ai-catalog-admin", () => ({
  listPublicAiCatalog: state.list,
  enablePublicAiCatalog: state.enable,
  disableTenantEntry: state.disable,
}));
import { PublicAiCatalog } from "@/components/admin/public-ai-catalog";
const page = (name = "Public agent", enabled = false): AiCatalogPage => ({
  entries: [
    {
      orgId: "org-platform",
      kind: "agent",
      id: "a",
      versionId: "v1",
      name,
      description: "Short description",
      avatarUrl: null,
      scope: "public",
      published: true,
      enabled,
    },
  ],
  nextCursor: null,
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.org = "org-a";
  state.role = "admin";
});
describe("public capability enablement", () => {
  it("keeps card minimal and enables the selected exact version only from details", async () => {
    state.list.mockResolvedValue(page());
    state.enable.mockResolvedValue({
      id: "local",
      versionId: "lv",
      kind: "agent",
      originId: "a",
      originVersionId: "v1",
    });
    render(<PublicAiCatalog kind="agent" />);
    fireEvent.click(await screen.findByText("Public agent"));
    fireEvent.click(screen.getByRole("button", { name: "为本组织启用" }));
    await waitFor(() =>
      expect(state.enable).toHaveBeenCalledWith(
        "org-a",
        expect.objectContaining({ id: "a", versionId: "v1" }),
        expect.any(String),
      ),
    );
  });
  it("lets members browse without an enable action", async () => {
    state.role = "consultant";
    state.list.mockResolvedValue(page());
    render(<PublicAiCatalog kind="agent" />);
    fireEvent.click(await screen.findByText("Public agent"));
    expect(screen.queryByRole("button", { name: "为本组织启用" })).toBeNull();
    expect(screen.getByText("请联系组织管理员启用")).toBeTruthy();
  });
  it("rejects late results after the organization changes", async () => {
    let resolve!: (p: AiCatalogPage) => void;
    state.list
      .mockImplementationOnce(
        () => new Promise<AiCatalogPage>((r) => (resolve = r)),
      )
      .mockResolvedValue(page("New organization"));
    const view = render(<PublicAiCatalog kind="agent" />);
    state.org = "org-b";
    view.rerender(<PublicAiCatalog kind="agent" />);
    await screen.findByText("New organization");
    await act(async () => resolve(page("Old organization")));
    expect(screen.queryByText("Old organization")).toBeNull();
  });
});

it.each(["agent", "skill"] as const)("updates %s usage immediately after enabling, disabling and re-enabling", async kind => {
  const fresh = { ...page().entries[0]!, kind, tenantEnabled: false };
  state.list.mockResolvedValue({ entries: [fresh], nextCursor: null });
  state.enable.mockResolvedValue({});
  state.disable.mockResolvedValue({});
  render(<PublicAiCatalog kind={kind} />);
  const list = within(await screen.findByTestId(`public-${kind}-list`));
  expect(list.getByText("未启用")).toHaveClass("text-muted-foreground");
  expect(list.queryByText("已停用")).toBeNull();
  fireEvent.click(list.getByText(fresh.name));
  fireEvent.click(screen.getByRole("button", { name: "为本组织启用" }));
  expect(await list.findByText("已启用")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "停用" }));
  expect(await list.findByText("已停用")).toBeInTheDocument();
  expect(list.queryByText("未启用")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "为本组织启用" }));
  expect(await list.findByText("已启用")).toBeInTheDocument();
  expect(list.queryByText("已停用")).toBeNull();
});

it.each(["agent", "skill"] as const)("offers upgrade and disable for an older enabled %s version", async kind => {
  const older = page();
  older.entries[0]!.kind = kind;
  older.entries[0]!.tenantEnabled = true;
  state.list.mockResolvedValue(older);
  render(<PublicAiCatalog kind={kind} />);
  const list = await screen.findByTestId(`public-${kind}-list`);
  expect(list).toHaveTextContent("可升级");
  fireEvent.click(await screen.findByText("Public agent"));
  expect(
    screen.getByRole("button", { name: "升级到此版本" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "停用" }));
  await waitFor(() =>
    expect(state.disable).toHaveBeenCalledWith("org-a", older.entries[0]),
  );
  expect(
    await screen.findByRole("button", { name: "为本组织启用" }),
  ).toBeInTheDocument();
  expect(list).toHaveTextContent("已停用");
});

it("enables an offered exact Skill dependency on explicit request before retrying the Agent", async () => {
  const { ApiError } = await import("@/lib/api-client");
  state.list.mockResolvedValue(page());
  state.enable
    .mockRejectedValueOnce(
      new ApiError(409, "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION", {
        missingSkills: [
          { id: "skill", versionId: "old", name: "Required skill" },
        ],
      }),
    )
    .mockResolvedValue({});
  render(<PublicAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByText("Public agent"));
  fireEvent.click(screen.getByRole("button", { name: "为本组织启用" }));
  expect(await screen.findByText("Required skill · old")).toBeVisible();
  expect(state.enable).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "启用此 Skill 版本" }));
  await waitFor(() =>
    expect(screen.queryByText("Required skill · old")).toBeNull(),
  );
  expect(state.enable).toHaveBeenNthCalledWith(
    2,
    "org-a",
    { kind: "skill", id: "skill", versionId: "old" },
    expect.any(String),
  );
  fireEvent.click(screen.getByRole("button", { name: "为本组织启用" }));
  expect(await screen.findByText("本组织已启用")).toBeVisible();
  expect(state.enable.mock.calls[2]?.[2]).toBe(state.enable.mock.calls[0]?.[2]);
});

it("filters untouched, explicitly disabled and upgradable offers for a member", async () => {
  state.role = "consultant";
  const offer = page().entries[0]!;
  state.list.mockResolvedValue({
    entries: [
      { ...offer, id: "fresh", name: "Untried", tenantEnabled: false },
      { ...offer, id: "stopped", name: "Stopped", tenantEnabled: false, tenantDisabled: true },
      { ...offer, tenantEnabled: true },
    ],
    nextCursor: null,
  });
  render(<PublicAiCatalog kind="agent" />);
  const filter = await screen.findByRole("combobox", { name: "使用状态" });
  for (const [value, name] of [["未启用", "Untried"], ["已停用", "Stopped"], ["可升级", "Public agent"]] as const) {
    fireEvent.change(filter, { target: { value } });
    const row = within(screen.getByTestId("public-agent-list")).getByRole("button");
    expect(row).toHaveTextContent(name);
    expect(row).toHaveTextContent(value);
  }
  fireEvent.click(screen.getByText("Public agent"));
  expect(screen.getByText("请联系组织管理员升级")).toBeVisible();
  expect(screen.queryByRole("button", { name: "升级到此版本" })).toBeNull();
});

it("merges public pages by identity and stops when the backend repeats its cursor", async () => {
  const first = { ...page("Initial name"), nextCursor: "next" };
  const updated = page("Updated name");
  state.list.mockResolvedValueOnce(first).mockResolvedValueOnce({
    entries: [...updated.entries, ...updated.entries], nextCursor: "next",
  });
  render(<PublicAiCatalog kind="agent" />);
  fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
  expect(await screen.findByText("Updated name")).toBeVisible();
  expect(screen.queryByText("Initial name")).toBeNull();
  expect(screen.queryByRole("button", { name: "加载更多" })).toBeNull();
});
