import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
