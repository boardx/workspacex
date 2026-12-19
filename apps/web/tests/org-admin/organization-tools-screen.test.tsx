import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ApiError } from "@/lib/api-client";
import { I18nProvider } from "@/lib/i18n/provider";
import { OrganizationToolsScreen } from "@/components/org-admin/organization-tools-screen";

const mocks = vi.hoisted(() => ({
  listMcpServers: vi.fn(),
  getWorkSkillReadiness: vi.fn(),
  listOrgToolCapabilityGrants: vi.fn(),
  upsertOrgToolCapabilityGrant: vi.fn(),
  deleteOrgToolCapabilityGrant: vi.fn(),
  listStandingToolGrants: vi.fn(),
  revokeStandingToolGrant: vi.fn(),
}));

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children, left }: { children: ReactNode; left: ReactNode }) => <>{left}{children}</>,
}));
vi.mock("@/components/admin/admin-nav", () => ({
  AdminNav: () => <nav data-testid="admin-nav-stub" />,
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: "org-m3-ui", userId: "u-admin" } }),
  useOptionalSession: () => ({ status: "authenticated", identity: { orgRole: "admin" } }),
}));
vi.mock("@/lib/live-mcp-admin", () => ({
  listMcpServers: (...args: unknown[]) => mocks.listMcpServers(...args),
}));
vi.mock("@/lib/live-work-skill", () => ({
  getWorkSkillReadiness: (...args: unknown[]) => mocks.getWorkSkillReadiness(...args),
  listOrgToolCapabilityGrants: (...args: unknown[]) => mocks.listOrgToolCapabilityGrants(...args),
  upsertOrgToolCapabilityGrant: (...args: unknown[]) => mocks.upsertOrgToolCapabilityGrant(...args),
  deleteOrgToolCapabilityGrant: (...args: unknown[]) => mocks.deleteOrgToolCapabilityGrant(...args),
}));
vi.mock("@/lib/live-org-admin", () => ({
  listStandingToolGrants: (...args: unknown[]) => mocks.listStandingToolGrants(...args),
  revokeStandingToolGrant: (...args: unknown[]) => mocks.revokeStandingToolGrant(...args),
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listStandingToolGrants.mockResolvedValue([]);
  mocks.listMcpServers.mockResolvedValue([{ serverId: "kb-1", name: "Knowledge MCP", toolCount: 3 }]);
});

afterEach(() => {
  cleanup();
});

describe("OrganizationToolsScreen (#7857 capability binding)", () => {
  it("pre-fills capabilityCategory, binds a toolRef from MCP connections, and immediately re-fetches readiness (noEnabledTool -> ready)", async () => {
    let currentGrants: Array<{
      category: string;
      toolRef: string;
      enabled: boolean;
      grantState: "granted" | "denied";
      updatedBy: string;
      updatedAt: string;
    }> = [];

    mocks.listOrgToolCapabilityGrants.mockImplementation(async () => ({ items: currentGrants }));
    mocks.getWorkSkillReadiness
      .mockResolvedValueOnce({
        skillId: "skill-1",
        skillVersionId: "ver-1",
        overall: "not_ready",
        missingRequired: 1,
        items: [{ category: "knowledge.search", kind: "required", state: "missing", reasonCode: "NO_ENABLED_TOOL", grantHref: null }],
        computedAt: "2026-12-14T00:00:00.000Z",
      })
      .mockResolvedValueOnce({
        skillId: "skill-1",
        skillVersionId: "ver-1",
        overall: "ready",
        missingRequired: 0,
        items: [{ category: "knowledge.search", kind: "required", state: "satisfied", reasonCode: "OK", grantHref: null }],
        computedAt: "2026-12-14T00:00:01.000Z",
      });

    mocks.upsertOrgToolCapabilityGrant.mockImplementation(async (input) => {
      const saved = { ...input, updatedBy: "u-admin", updatedAt: "2026-12-14T00:00:01.000Z" };
      currentGrants = [saved];
      return saved;
    });

    render(
      <I18nProvider initialLocale="en">
        <OrganizationToolsScreen category="knowledge.search" skillId="skill-1" />
      </I18nProvider>,
    );

    expect(await screen.findByTestId("org-tools-readiness-badge")).toHaveAttribute("data-readiness-state", "noEnabledTool");
    expect(screen.getByTestId("org-tools-grant-category")).toHaveValue("knowledge.search");

    fireEvent.click(await screen.findByTestId("org-tools-pick-server-kb-1"));
    expect(screen.getByTestId("org-tools-grant-tool-ref")).toHaveValue("mcp:kb-1");

    fireEvent.click(screen.getByTestId("org-tools-grant-submit"));

    await waitFor(() => {
      expect(mocks.upsertOrgToolCapabilityGrant).toHaveBeenCalledWith({
        category: "knowledge.search",
        toolRef: "mcp:kb-1",
        enabled: true,
        grantState: "granted",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("org-tools-readiness-badge")).toHaveAttribute("data-readiness-state", "ready");
    });
    expect(mocks.getWorkSkillReadiness).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("org-tools-grant-row")).toHaveTextContent("mcp:kb-1");
  });

  it("renders denied and unregistered readiness states distinctly and supports toggle & delete", async () => {
    let currentGrants = [
      {
        category: "knowledge.search",
        toolRef: "mcp:kb-1",
        enabled: true,
        grantState: "denied" as const,
        updatedBy: "u-admin",
        updatedAt: "2026-12-14T00:00:00.000Z",
      },
    ];
    mocks.listOrgToolCapabilityGrants.mockImplementation(async () => ({ items: currentGrants }));
    mocks.getWorkSkillReadiness
      .mockResolvedValueOnce({
        skillId: "skill-2",
        skillVersionId: "ver-2",
        overall: "not_ready",
        missingRequired: 1,
        items: [{ category: "knowledge.search", kind: "required", state: "denied", reasonCode: "GRANT_DENIED", grantHref: null }],
        computedAt: "2026-12-14T00:00:00.000Z",
      })
      .mockResolvedValueOnce({
        skillId: "skill-2",
        skillVersionId: "ver-2",
        overall: "not_ready",
        missingRequired: 1,
        items: [{ category: "knowledge.search", kind: "required", state: "missing", reasonCode: "NO_ENABLED_TOOL", grantHref: null }],
        computedAt: "2026-12-14T00:00:01.000Z",
      });
    mocks.deleteOrgToolCapabilityGrant.mockImplementation(async () => {
      currentGrants = [];
      return { deleted: true };
    });

    const { unmount } = render(
      <I18nProvider initialLocale="en">
        <OrganizationToolsScreen category="knowledge.search" skillId="skill-2" />
      </I18nProvider>,
    );

    expect(await screen.findByTestId("org-tools-readiness-badge")).toHaveAttribute("data-readiness-state", "denied");
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: "enabled denied" } });
    expect(screen.getByTestId("org-tools-grant-row")).toHaveTextContent("mcp:kb-1");
    fireEvent.click(await screen.findByTestId("org-tools-grant-delete"));
    expect(mocks.deleteOrgToolCapabilityGrant).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("mcp:kb-1");
    fireEvent.click(screen.getByTestId("org-tools-confirm-delete"));

    await waitFor(() => {
      expect(mocks.deleteOrgToolCapabilityGrant).toHaveBeenCalledWith({
        category: "knowledge.search",
        toolRef: "mcp:kb-1",
      });
      expect(screen.getByTestId("org-tools-readiness-badge")).toHaveAttribute("data-readiness-state", "noEnabledTool");
    });
    expect(await screen.findByText("Tool binding removed")).toBeVisible();
    unmount();

    // Unregistered state + API 422 error display
    mocks.getWorkSkillReadiness.mockResolvedValueOnce({
      skillId: "skill-3",
      skillVersionId: "ver-3",
      overall: "not_ready",
      missingRequired: 1,
      items: [{ category: "legacy.retired", kind: "required", state: "missing", reasonCode: "CATEGORY_UNREGISTERED", grantHref: null }],
      computedAt: "2026-12-14T00:00:02.000Z",
    });
    mocks.upsertOrgToolCapabilityGrant.mockRejectedValueOnce(
      new ApiError(422, null, { code: "WORK_SKILL_CAPABILITY_UNREGISTERED", message: "unregistered" }),
    );

    render(
      <I18nProvider initialLocale="en">
        <OrganizationToolsScreen category="legacy.retired" skillId="skill-3" />
      </I18nProvider>,
    );

    expect(await screen.findByTestId("org-tools-readiness-badge")).toHaveAttribute("data-readiness-state", "unregistered");
    fireEvent.change(screen.getByTestId("org-tools-grant-tool-ref"), { target: { value: "mcp:kb-1" } });
    fireEvent.click(screen.getByTestId("org-tools-grant-submit"));
    expect(await screen.findByTestId("org-tools-grant-error")).toHaveTextContent("This capability is not registered.");
  });
});

describe("Tool grant guardrails", () => {
  const binding = {
    category: "knowledge.search", toolRef: "mcp:kb-1", enabled: true, grantState: "granted",
    updatedBy: "admin", updatedAt: "2026-12-14T00:00:00Z",
  };

  it("focuses the deep-linked category after the initial permission read without stealing focus on refresh", async () => {
    let finish!: () => void;
    const initial = new Promise(resolve => { finish = () => resolve({ items: [] }); });
    mocks.listOrgToolCapabilityGrants.mockReturnValueOnce(initial).mockResolvedValue({ items: [] });
    render(<I18nProvider initialLocale="en"><OrganizationToolsScreen category={binding.category} /></I18nProvider>);
    const category = screen.getByTestId("org-tools-grant-category");
    expect(category).toBeDisabled();
    expect(category).not.toHaveFocus();
    await act(async () => finish());
    await waitFor(() => expect(category).toHaveFocus());
    const refresh = screen.getByRole("button", { name: /Refresh/ });
    refresh.focus();
    fireEvent.click(refresh);
    await screen.findByTestId("org-tools-grants-empty");
    expect(refresh).toHaveFocus();
  });

  it("closes a stale edit and never upserts a removed binding after a successful refresh", async () => {
    mocks.listOrgToolCapabilityGrants.mockResolvedValueOnce({ items: [binding] }).mockResolvedValue({ items: [] });
    render(<I18nProvider initialLocale="en"><OrganizationToolsScreen /></I18nProvider>);
    fireEvent.click(await screen.findByTestId("org-tools-grant-edit"));
    fireEvent.click(screen.getByTestId("org-tools-grant-state-denied"));
    const submit = screen.getByTestId("org-tools-grant-submit");
    expect(submit).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await screen.findByTestId("org-tools-grant-error")).toHaveTextContent("This binding was removed");
    expect(submit).not.toBeVisible();
    expect(submit).toBeDisabled();
    fireEvent.submit(submit.closest("form")!);
    expect(mocks.upsertOrgToolCapabilityGrant).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("org-tools-edit-binding"));
    expect(screen.getByTestId("org-tools-grant-tool-ref")).toHaveValue("");
    expect(screen.queryByTestId("org-tools-grant-error")).toBeNull();
  });

  it("keeps writes locked when access is denied, then allows a read-only retry", async () => {
    mocks.listOrgToolCapabilityGrants.mockRejectedValueOnce(new ApiError(403, null, {})).mockResolvedValue({ items: [] });
    render(<I18nProvider initialLocale="en"><OrganizationToolsScreen /></I18nProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Organization admin permission");
    expect(screen.getByTestId("org-tools-grant-submit")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Refresh/ }));
    await screen.findByTestId("org-tools-grants-empty");
    fireEvent.click(screen.getByTestId("org-tools-edit-binding"));
    expect(screen.getByTestId("org-tools-grant-submit")).toBeEnabled();
    expect(mocks.upsertOrgToolCapabilityGrant).not.toHaveBeenCalled();
  });

  it("focuses the first invalid binding field and clears each error independently", async () => {
    mocks.listOrgToolCapabilityGrants.mockResolvedValue({ items: [] });
    render(<I18nProvider initialLocale="zh-CN"><OrganizationToolsScreen /></I18nProvider>);
    fireEvent.click(await screen.findByTestId("org-tools-edit-binding"));
    const category = screen.getByRole("textbox", { name: "能力分类" });
    const tool = screen.getByRole("textbox", { name: "工具标识" });
    const submit = screen.getByRole("button", { name: "保存能力绑定" });
    expect(category).toHaveFocus();
    expect(category).toBeRequired();
    expect(tool).toBeRequired();
    expect(category).toHaveAccessibleDescription(/64/);
    expect(tool).toHaveAccessibleDescription(/255/);
    fireEvent.click(submit);
    expect(category).toHaveFocus();
    expect(category).toHaveAccessibleDescription(/请填写能力分类/);
    expect(tool).toHaveAccessibleDescription(/请填写工具标识/);
    fireEvent.change(category, { target: { value: binding.category } });
    expect(category).toHaveAttribute("aria-invalid", "false");
    expect(tool).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(tool, { target: { value: "a".repeat(256) } });
    fireEvent.click(submit);
    expect(tool).toHaveFocus();
    expect(tool).toHaveAccessibleDescription(/过长/);
    fireEvent.click(screen.getByTestId("org-tools-pick-server-kb-1"));
    expect(tool).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.upsertOrgToolCapabilityGrant).not.toHaveBeenCalled();
  });

  it("filters by reference, exposes the selected server and prevents duplicate or invalid writes", async () => {
    mocks.listOrgToolCapabilityGrants.mockResolvedValue({ items: [binding] });
    render(<I18nProvider initialLocale="en"><OrganizationToolsScreen category={binding.category} /></I18nProvider>);
    const search = await screen.findByRole("searchbox", { name: "Search tool bindings" });
    fireEvent.change(search, { target: { value: "other" } });
    expect(screen.queryByTestId("org-tools-grant-row")).toBeNull();
    fireEvent.change(search, { target: { value: " KB-1 " } });
    expect(screen.getByTestId("org-tools-grant-row")).toBeVisible();
    const server = screen.getByTestId("org-tools-pick-server-kb-1");
    fireEvent.click(server);
    expect(server).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/This binding already exists/)).toBeVisible();
    expect(screen.queryByText("Binding unchanged")).toBeNull();
    const submit = screen.getByTestId("org-tools-grant-submit");
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByTestId("org-tools-grant-category"), { target: { value: "bad category" } });
    fireEvent.click(submit);
    expect(screen.getByTestId("org-tools-grant-category")).toHaveAccessibleDescription(/valid capability category/);
    expect(screen.getByTestId("org-tools-grant-category")).toHaveFocus();
    expect(mocks.upsertOrgToolCapabilityGrant).not.toHaveBeenCalled();
  });

  it("filters the list and opens an edit form without changing an existing grant", async () => {
    mocks.listOrgToolCapabilityGrants.mockResolvedValue({ items: [binding] });
    render(<I18nProvider initialLocale="en"><OrganizationToolsScreen /></I18nProvider>);
    fireEvent.change(await screen.findByRole("combobox", { name: "Grant decision" }), {target:{value:"denied"}});
    expect(screen.queryByTestId("org-tools-grant-row")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name:"Clear filters"}));
    expect(screen.getByTestId("org-tools-grant-row")).toBeVisible();
    fireEvent.change(await screen.findByRole("combobox", { name: "Status" }), { target: { value: "disabled" } });
    expect(screen.queryByTestId("org-tools-grant-row")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "all" } });
    fireEvent.click(screen.getByTestId("org-tools-grant-edit"));
    expect(screen.getByTestId("org-tools-grant-state-granted")).toHaveFocus();
    expect(screen.getByTestId("org-tools-grant-tool-ref")).toHaveValue(binding.toolRef);
    expect(screen.getByTestId("org-tools-grant-submit")).toBeDisabled();
    fireEvent.click(screen.getByTestId("org-tools-grant-state-denied"));
    expect(screen.getByTestId("org-tools-grant-submit")).toBeEnabled();
    fireEvent.click(screen.getByTestId("org-tools-edit-binding"));
    expect(screen.getByTestId("org-tools-grant-category")).not.toBeVisible();
    expect(mocks.upsertOrgToolCapabilityGrant).not.toHaveBeenCalled();
  });

  it("keeps the active search available after a revocation drops the standing grants below four", async () => {
    const rows = [1, 2, 3, 4].map((i) => ({
      grantId: String(i), toolName: `tool-${i}`, grantedByUserId: null, grantedAt: binding.updatedAt,
    }));
    mocks.listOrgToolCapabilityGrants.mockResolvedValue({ items: [] });
    mocks.listStandingToolGrants.mockResolvedValueOnce(rows).mockResolvedValue(rows.slice(1));
    render(<I18nProvider initialLocale="en"><OrganizationToolsScreen /></I18nProvider>);
    fireEvent.click(screen.getByTestId("org-tools-standing-tab"));
    fireEvent.change(await screen.findByTestId("standing-tool-grants-search"), { target: { value: "tool-1" } });
    fireEvent.click(screen.getByTestId("standing-tool-grant-revoke"));
    expect(await screen.findByText("No matching records")).toBeVisible();
    fireEvent.change(screen.getByTestId("standing-tool-grants-search"), { target: { value: "" } });
    expect(screen.getAllByTestId("standing-tool-grant-row")).toHaveLength(3);
    expect(mocks.revokeStandingToolGrant).toHaveBeenCalledWith("1");
  });
});

it("locks global refresh while revoking and skips session-dependent reads after leaving the organization", async () => {
  let finish!: () => void;
  mocks.revokeStandingToolGrant.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  mocks.listStandingToolGrants.mockResolvedValue([{
    grantId: "g1", toolName: "snapshot", grantedByUserId: null, grantedAt: "2026-11-03T00:00:00Z",
  }]);
  mocks.listOrgToolCapabilityGrants.mockResolvedValue({ items: [] });
  const page = render(<I18nProvider initialLocale="en"><OrganizationToolsScreen /></I18nProvider>);
  fireEvent.click(screen.getByTestId("org-tools-standing-tab"));
  fireEvent.click(await screen.findByTestId("standing-tool-grant-revoke"));
  expect(screen.getByRole("button", { name: /Refresh/ })).toBeDisabled();
  page.unmount();
  await act(async () => finish());
  expect(mocks.listStandingToolGrants).toHaveBeenCalledTimes(1);
});
