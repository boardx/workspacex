import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrganizationAiCatalog } from "@/components/admin/organization-ai-catalog";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const viewer = vi.hoisted(() => ({ role: "admin", org: "org-a" }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    status: "authenticated",
    session: { currentOrgId: viewer.org, userId: "u", sessionToken: "test" },
    identity: { orgRole: viewer.role },
  }),
}));
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/admin/admin-nav", () => ({ AdminNav: () => null }));
vi.mock("@/components/admin/managed-ai-catalog", () => ({
  ManagedAiCatalog: ({ kind, orgId, orgView, tabs }: {
    kind: string; orgId: string; orgView: string; tabs: React.ReactNode;
  }) => <>{tabs}<div>{kind} {orgView} {orgId}</div></>,
}));
vi.mock("@/components/agent/agent-directory-workspace", () => ({ AgentDirectoryWorkspace: () => <div>Member agents</div> }));
vi.mock("@/components/admin/capability-catalog-screen", () => ({ CapabilityCatalogScreen: () => <div>Catalog entries</div> }));
vi.mock("@/components/admin/public-ai-catalog", () => ({ PublicAiCatalog: () => <div>Public entries</div> }));
vi.mock("@/components/skill/skill-catalog-live", () => ({ SkillCatalogLive: () => <div>Skill library</div> }));
vi.mock("@/components/skill/work-skill-catalog", () => ({ WorkSkillCatalog: () => <div>Work skills</div> }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  viewer.role = "admin";
  viewer.org = "org-a";
  window.history.replaceState({}, "", "/");
});

it("retains query parameters and restores both legacy Skill directories", async () => {
  window.history.replaceState({}, "", "/org-admin/skill?org=org-a");
  const view = render(<OrganizationAiCatalog kind="skill" initialScreen="work-catalog" />);
  expect(screen.getByText("Work skills")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "可启用目录" }));
  expect(router.replace).toHaveBeenCalledWith("/org-admin/skill?org=org-a&screen=public", { scroll: false });
  expect(screen.getByText("skill public org-a")).toBeVisible();
  view.rerender(<OrganizationAiCatalog kind="skill" initialScreen="catalog" />);
  expect(await screen.findByText("Catalog entries")).toBeVisible();
  expect(screen.queryByText("skill public org-a")).toBeNull();
});

it.each(["agent", "skill"] as const)("uses one organization %s list for all four filters and deep links", kind => {
  const view = render(<OrganizationAiCatalog kind={kind} />);
  expect(screen.getByText(kind + " all org-a")).toBeVisible();
  expect(screen.queryByRole("button", { name: "发布审核" })).toBeNull();
  for (const [tab, filter, label] of [
    ["drafts", "drafts", "我的草稿"],
    ["library", "library", "本组织可用"],
    ["public", "public", "可启用目录"],
    ["manage", "all", "全部条目"],
    ["reviews", "all", "全部条目"],
  ] as const) {
    view.rerender(<OrganizationAiCatalog kind={kind} initialScreen={tab} />);
    expect(screen.getByText(`${kind} ${filter} org-a`)).toBeVisible();
    expect(screen.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
  }
});

it.each(["agent", "skill"] as const)("retains the separate member %s library and public directory", kind => {
  const view = render(<OrganizationAiCatalog kind={kind} initialScreen="library" standalone />);
  expect(screen.getByText(kind === "agent" ? "Member agents" : "Skill library")).toBeVisible();
  view.rerender(<OrganizationAiCatalog kind={kind} initialScreen="public" standalone />);
  expect(screen.getByText("Public entries")).toBeVisible();
  expect(screen.queryByRole("button", { name: "我的草稿" })).toBeNull();
});

it("never mounts a management scope for a missing organization or a member", () => {
  viewer.org = "";
  const view = render(<OrganizationAiCatalog kind="agent" />);
  expect(view.container).toBeEmptyDOMElement();
  viewer.org = "org-a";
  viewer.role = "consultant";
  view.rerender(<OrganizationAiCatalog kind="agent" initialScreen="manage" />);
  expect(view.container).toBeEmptyDOMElement();
  view.rerender(<OrganizationAiCatalog kind="agent" initialScreen="manage" standalone />);
  expect(screen.getByText("Member agents")).toBeVisible();
  expect(screen.queryByRole("button", { name: "我的草稿" })).toBeNull();
  expect(screen.queryByText(/agent all org-a/)).toBeNull();
});
