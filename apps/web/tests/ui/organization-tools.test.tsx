import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import OrganizationToolsPage from "@/app/org-admin/tools/page";
import LegacyToolsPage from "@/app/admin/tools/page";
import { I18nProvider } from "@/lib/i18n/provider";

const api = vi.hoisted(() => ({
  listMcp: vi.fn(),
  readiness: vi.fn(),
  listGrants: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: api.redirect }));
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children, left }: { children: ReactNode; left: ReactNode }) => <>{left}{children}</>,
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: "org-a" } }),
  useOptionalSession: () => ({ status: "authenticated", identity: { orgRole: "admin" } }),
}));
vi.mock("@/lib/live-admin-nav-counts", () => ({ useLiveAdminNavCounts: () => ({}) }));
vi.mock("@/lib/live-mcp-admin", () => ({ listMcpServers: api.listMcp }));
vi.mock("@/lib/live-work-skill", () => ({ getWorkSkillReadiness: api.readiness }));
vi.mock("@/lib/live-org-admin", () => ({ listStandingToolGrants: api.listGrants, revokeStandingToolGrant: vi.fn() }));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("preserves dependency context when redirecting the legacy admin URL", () => {
  LegacyToolsPage({ searchParams: { capabilityCategory: "sandbox.exec", skillId: "skill/test" } });
  expect(api.redirect).toHaveBeenCalledWith("/org-admin/tools?capabilityCategory=sandbox.exec&skillId=skill%2Ftest");
});

it("shows Tools in organization navigation and refreshes capability readiness independently of MCP connections", async () => {
  api.listMcp.mockResolvedValue([{ serverId: "server-1", name: "QA tools", toolCount: 2 }]);
  api.listGrants.mockResolvedValue([]);
  api.readiness
    .mockResolvedValueOnce({ items: [{ category: "sandbox.exec", reasonCode: "NO_ENABLED_TOOL" }] })
    .mockResolvedValueOnce({ items: [{ category: "sandbox.exec", reasonCode: "OK" }] });

  render(
    <I18nProvider initialLocale="en">
      <OrganizationToolsPage searchParams={{ capabilityCategory: "sandbox.exec", skillId: "skill-13" }} />
    </I18nProvider>,
  );

  expect(screen.getByRole("link", { name: /Tools/ })).toHaveAttribute("href", "/org-admin/tools");
  expect(await screen.findByText("This organization has no enabled tool configured for this capability.")).toBeVisible();
  window.history.replaceState(null, "", "/org-admin/tools?skillId=skill-13#settings");
  fireEvent.click(screen.getByTestId("org-tools-connections-tab"));
  expect(location.search).toBe("?skillId=skill-13&tab=connections");
  expect(location.hash).toBe("#settings");
  expect(screen.getByTestId("organization-tools-connections")).toBeVisible();
  expect(screen.getByText("QA tools")).toBeVisible();
  expect(api.readiness).toHaveBeenCalledWith("skill-13");
  fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  expect(await screen.findByText("This capability is available to this Skill.")).toBeVisible();
  fireEvent.click(screen.getByTestId("org-tools-bindings-tab"));
  expect(location.search).toBe("?skillId=skill-13");
  window.history.replaceState(null, "", "/");
});
