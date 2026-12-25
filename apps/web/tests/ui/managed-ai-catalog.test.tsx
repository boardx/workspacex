import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AiCatalogEntry } from "@/lib/ai-catalog-admin";
import { ManagedAiCatalog } from "@/components/admin/managed-ai-catalog";

const api = vi.hoisted(() => ({
  list: vi.fn(), detail: vi.fn(), enable: vi.fn(), disable: vi.fn(),
}));
vi.mock("@/lib/ai-catalog-admin", () => ({
  authorCatalog: () => ({ list: api.list, detail: api.detail }),
  enablePublicAiCatalog: api.enable,
  disableTenantEntry: api.disable,
}));

const entry: AiCatalogEntry = {
  kind: "agent", orgId: "org-a", scope: "organization", id: "agent-a",
  versionId: "draft", name: "Local agent", description: "", avatarUrl: null,
  authoredByMe: true, hasDraft: true, enabled: true, published: true,
  offer: { versionId: "release", enabled: false, tenantEnabled: false },
};
const snapshot: AiCatalogEntry = {
  kind: "skill", orgId: null, scope: "public", id: "skill-a",
  versionId: "old", name: "Installed skill", description: "", avatarUrl: null,
  libraryOnly: true, tenantEnabled: true, enabled: true, published: true,
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function select(row: AiCatalogEntry) {
  api.list.mockResolvedValue({ entries: [row], nextCursor: null });
  render(<ManagedAiCatalog kind={row.kind} orgId="org-a" draftsOnly={false} orgView="all" />);
  fireEvent.click(await screen.findByText(row.name));
}

it.each([false, true])("blocks editing until the tenant write finishes (disable=%s)", async disable => {
  let finish!: () => void;
  const write = disable ? api.disable : api.enable;
  write.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  await select({ ...entry, offer: { versionId: "release", enabled: disable, tenantEnabled: disable } });
  fireEvent.click(screen.getByRole("button", { name: disable ? "停用" : "为本组织启用" }));
  expect(write).toHaveBeenCalledOnce();
  for (const name of ["新建", "导入", "编辑", "发布"]) {
    const button = screen.getByRole("button", { name });
    expect(button).toBeDisabled();
    fireEvent.click(button);
  }
  expect(api.detail).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => finish());
  expect(api.list).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "新建" })).toBeEnabled();
});

it("prevents enablement from reloading the catalog while a draft is being written", async () => {
  await select(entry);
  const enable = screen.getByRole("button", { name: "为本组织启用" });
  fireEvent.click(screen.getByRole("button", { name: "新建" }));
  const name = screen.getByLabelText("名称");
  fireEvent.change(name, { target: { value: "Unsaved" } });
  expect(enable).toBeDisabled();
  fireEvent.click(enable);
  expect(api.enable).not.toHaveBeenCalled();
  expect(name).toHaveValue("Unsaved");
});

it("allows only disabling a pinned release that is no longer offered", async () => {
  await select(snapshot);
  expect(screen.queryByRole("button", { name: /^(为本组织启用|升级到此版本|编辑|发布)$/ })).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "停用" })); });
  expect(api.disable).toHaveBeenCalledWith("org-a", snapshot);
  expect(api.list).toHaveBeenCalledTimes(2);
});

it.each([{ tenantEnabled: false }, { versionId: null }])("keeps other snapshots read-only (%o)", async flags => {
  await select({ ...snapshot, ...flags });
  expect(screen.queryByRole("button", { name: /^(为本组织启用|升级到此版本|停用|编辑|发布)$/ })).toBeNull();
});

it.each(["all", "drafts", "library", "public"] as const)("labels an Agent draft consistently in %s", async orgView => {
  api.list.mockResolvedValue({ entries: [{ ...entry, reviewStatus: "pending" }], nextCursor: null });
  render(<ManagedAiCatalog kind="agent" orgId="org-a" draftsOnly={orgView === "drafts"} orgView={orgView} />);
  expect(await screen.findByTestId("org-author-agent-row-agent:agent-a")).toHaveTextContent("新版本待发布");
});

it.each(["agent", "skill"] as const)("distinguishes untouched, disabled and upgradable %s offers in usage filters and details", async kind => {
  const offer: AiCatalogEntry = {
    kind, orgId: null, scope: "public", id: "fresh", name: "Untried", versionId: "v2",
    description: "", avatarUrl: null, published: true, enabled: false,
    tenantEnabled: false, organizationAvailable: false,
  };
  api.list.mockResolvedValue({
    entries: [
      offer,
      { ...offer, id: "stopped", name: "Stopped", tenantDisabled: true },
      { ...offer, id: "older", name: "Older", tenantEnabled: true, organizationAvailable: true },
    ],
    nextCursor: null,
  });
  render(<ManagedAiCatalog kind={kind} orgId="org-a" draftsOnly={false} orgView="public" />);
  const prefix = `org-author-${kind}`;
  const usage = await screen.findByRole("combobox", { name: "使用状态" });
  for (const [filter, label, name, color, action] of [
    ["not-enabled", "未启用", "Untried", "text-muted-foreground", "为本组织启用"],
    ["disabled", "已停用", "Stopped", "text-destructive", "为本组织启用"],
    ["enabled", "已启用", "Older", "text-success", "升级到此版本"],
  ] as const) {
    expect(within(usage).getByRole("option", { name: label })).toHaveValue(filter);
    fireEvent.change(usage, { target: { value: filter } });
    const row = within(screen.getByTestId(`${prefix}-list`)).getByRole("button");
    expect(row).toHaveTextContent(name);
    expect(within(row).getByText(label)).toHaveClass(color);
    fireEvent.click(row);
    const detail = screen.getByTestId(`${prefix}-detail`);
    expect(within(detail).getByText(label)).toBeVisible();
    expect(within(detail).getByRole("button", { name: action })).toBeEnabled();
    fireEvent.keyDown(detail, { key: "Escape" });
  }
});
