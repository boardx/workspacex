/**
 * Multi-Org SaaS AI Ecosystem 10-Round Test-First Suite — Rounds 9-10:
 *   R9: Multi-Role AiEcosystemCatalogConsole UI & Desktop vs Browser Badges (11 issues)
 *   R10: Multi-Org Scale, Performance Stress & Cross-Tenant Isolation Benchmarks (11 issues)
 */
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  AiEcosystemCatalogConsole,
  filterEcosystemCatalogItems,
  type EcosystemCatalogItem,
} from "@/components/ai-ecosystem/ai-ecosystem-catalog-console";

const CATALOG_ITEMS: EcosystemCatalogItem[] = [
  { id: "dh-1", name: "产品经理 D003", kind: "digital_human", scope: "platform", ownerOrgId: "org-platform", state: "platform_published", compatibility: "browser_ready", enabled: true, description: "PRD & roadmap partner" },
  { id: "sk-1", name: "Local Git Auditor", kind: "skill", scope: "org", ownerOrgId: "org-alpha", state: "internal_published", compatibility: "desktop_only", enabled: true, description: "Runs local git diff via stdio MCP" },
  { id: "mcp-1", name: "Linear Remote MCP", kind: "mcp_server", scope: "platform", ownerOrgId: "org-platform", state: "platform_published", compatibility: "browser_ready", enabled: false, description: "Remote HTTPS SSE issue sync" },
  { id: "wf-1", name: "PRD Review Workflow", kind: "workflow", scope: "org", ownerOrgId: "org-alpha", state: "submitted_to_platform", compatibility: "hybrid", enabled: true, description: "Multi-step PRD with HITL gate" },
];

describe("Round 9 (11 issues): Multi-Role AiEcosystemCatalogConsole UI & Client/Browser UX", () => {
  it("R9-01: renders all asset kinds with compatibility badges (browser_ready / desktop_only / hybrid)", () => {
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" />);
    expect(screen.getByTestId("eco-compat-dh-1").textContent).toContain("Browser & Desktop");
    expect(screen.getByTestId("eco-compat-sk-1").textContent).toContain("Desktop only");
    expect(screen.getByTestId("eco-compat-wf-1").textContent).toContain("Hybrid");
  });

  it("R9-02: blocks Run CTA for desktop_only asset on Browser and shows Switch-to-Desktop hint", () => {
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" onRun={vi.fn()} />);
    const runBtn = screen.getByTestId("eco-run-sk-1") as HTMLButtonElement;
    expect(runBtn.disabled).toBe(true);
    expect(screen.getByTestId("eco-desktop-hint-sk-1")).toBeTruthy();
  });

  it("R9-03: enables Run CTA for desktop_only asset when running on WorkspaceX Desktop Client", () => {
    const onRun = vi.fn();
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="desktop" onRun={onRun} />);
    const runBtn = screen.getByTestId("eco-run-sk-1") as HTMLButtonElement;
    expect(runBtn.disabled).toBe(false);
    fireEvent.click(runBtn);
    expect(onRun).toHaveBeenCalledWith("sk-1");
  });

  it("R9-04: shows 1-click Import button for developer & org_admin, hides for end_user", () => {
    const { rerender } = render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" onImport={vi.fn()} />);
    expect(screen.queryByTestId("eco-import-btn")).toBeNull();
    rerender(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="developer" surface="browser" onImport={vi.fn()} />);
    expect(screen.getByTestId("eco-import-btn")).toBeTruthy();
  });

  it("R9-05: shows 1-click Enable/Disable toggle for org_admin, hides for end_user", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" onToggleEnable={onToggle} />);
    expect(screen.queryByTestId("eco-toggle-mcp-1")).toBeNull();
    rerender(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="org_admin" surface="browser" onToggleEnable={onToggle} />);
    fireEvent.click(screen.getByTestId("eco-toggle-mcp-1"));
    expect(onToggle).toHaveBeenCalledWith("mcp-1", true);
  });

  it("R9-06: shows Approve-to-Platform CTA ONLY for platform_operator on submitted_to_platform items", () => {
    const onApprove = vi.fn();
    const { rerender } = render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="org_admin" surface="browser" onApprovePlatform={onApprove} />);
    expect(screen.queryByTestId("eco-approve-wf-1")).toBeNull();
    rerender(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="platform_operator" surface="browser" onApprovePlatform={onApprove} />);
    fireEvent.click(screen.getByTestId("eco-approve-wf-1"));
    expect(onApprove).toHaveBeenCalledWith("wf-1");
  });

  it("R9-07: filters catalog by asset kind tab (Digital Humans / Skills / Workflows / MCP)", () => {
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" />);
    fireEvent.click(screen.getByTestId("eco-kind-tab-mcp_server"));
    expect(screen.getByTestId("eco-card-mcp-1")).toBeTruthy();
    expect(screen.queryByTestId("eco-card-dh-1")).toBeNull();
  });

  it("R9-08: filters catalog live by search keyword across name & description", () => {
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" />);
    fireEvent.change(screen.getByTestId("eco-search-input"), { target: { value: "Linear" } });
    expect(screen.getByTestId("eco-card-mcp-1")).toBeTruthy();
    expect(screen.queryByTestId("eco-card-sk-1")).toBeNull();
  });

  it("R9-09: filters to Browser-compatible only when user toggles 'Runnable here' on Browser", () => {
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" />);
    fireEvent.click(screen.getByTestId("eco-runnable-only-toggle"));
    expect(screen.queryByTestId("eco-card-sk-1")).toBeNull();
    expect(screen.getByTestId("eco-card-dh-1")).toBeTruthy();
  });

  it("R9-10: renders empty state with reset button when search matches nothing", () => {
    render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" />);
    fireEvent.change(screen.getByTestId("eco-search-input"), { target: { value: "no-such-asset-xyz" } });
    expect(screen.getByTestId("eco-empty-state")).toBeTruthy();
    fireEvent.click(screen.getByTestId("eco-reset-filters"));
    expect(screen.getByTestId("eco-card-dh-1")).toBeTruthy();
  });

  it("R9-11: displays active surface indicator (Desktop Client vs Browser SaaS)", () => {
    const { rerender } = render(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="browser" />);
    expect(screen.getByTestId("eco-surface-badge").textContent).toContain("Browser");
    rerender(<AiEcosystemCatalogConsole items={CATALOG_ITEMS} role="end_user" surface="desktop" />);
    expect(screen.getByTestId("eco-surface-badge").textContent).toContain("Desktop");
  });
});

describe("Round 10 (11 issues): Multi-Org Scale, Performance & Isolation Stress Benchmarks", () => {
  const bigCatalog: EcosystemCatalogItem[] = Array.from({ length: 500 }, (_, i) => ({
    id: `asset-${i}`,
    name: `Asset ${i} ${i % 5 === 0 ? "Enterprise MCP" : "Skill"}`,
    kind: (["digital_human", "skill", "workflow", "mcp_server", "tool"] as const)[i % 5]!,
    scope: i % 3 === 0 ? "platform" : "org",
    ownerOrgId: i % 3 === 0 ? "org-platform" : `org-${i % 50}`,
    state: i % 3 === 0 ? "platform_published" : "internal_published",
    compatibility: (["browser_ready", "desktop_only", "hybrid"] as const)[i % 3]!,
    enabled: i % 4 !== 0,
    description: `Multi-org catalog item ${i}`,
  }));

  it("R10-01: filters 500 multi-org assets in < 40ms", () => {
    const t0 = performance.now();
    const res = filterEcosystemCatalogItems(bigCatalog, { orgId: "org-1", surface: "browser", runnableOnly: true, query: "Enterprise" });
    expect(res.length).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(40);
  });

  it("R10-02: guarantees zero cross-tenant leakage across 50 organizations", () => {
    const res = filterEcosystemCatalogItems(bigCatalog, { orgId: "org-7", surface: "desktop" });
    expect(res.every((i) => i.ownerOrgId === "org-platform" || i.ownerOrgId === "org-7")).toBe(true);
  });

  it("R10-03: excludes desktop_only assets when runnableOnly=true on browser", () => {
    const res = filterEcosystemCatalogItems(bigCatalog, { orgId: "org-1", surface: "browser", runnableOnly: true });
    expect(res.some((i) => i.compatibility === "desktop_only")).toBe(false);
  });

  it("R10-04: includes desktop_only assets when runnableOnly=true on desktop", () => {
    const res = filterEcosystemCatalogItems(bigCatalog, { orgId: "org-1", surface: "desktop", runnableOnly: true });
    expect(res.some((i) => i.compatibility === "desktop_only")).toBe(true);
  });

  it("R10-05: never mutates caller's catalog array", () => {
    const before = bigCatalog.map((i) => i.id);
    filterEcosystemCatalogItems(bigCatalog, { orgId: "org-1", surface: "browser", kind: "skill" });
    expect(bigCatalog.map((i) => i.id)).toEqual(before);
  });

  it("R10-06: filters by scope='platform' accurately", () => {
    const res = filterEcosystemCatalogItems(bigCatalog, { orgId: "org-1", surface: "desktop", scope: "platform" });
    expect(res.every((i) => i.scope === "platform")).toBe(true);
  });

  it("R10-07: filters by scope='org' accurately without including platform items", () => {
    const res = filterEcosystemCatalogItems(bigCatalog, { orgId: "org-1", surface: "desktop", scope: "org" });
    expect(res.every((i) => i.scope === "org" && i.ownerOrgId === "org-1")).toBe(true);
  });

  it("R10-08: renders 100 catalog cards in AiEcosystemCatalogConsole smoothly within budget", () => {
    const t0 = performance.now();
    render(<AiEcosystemCatalogConsole items={bigCatalog.slice(0, 100)} role="org_admin" surface="desktop" />);
    expect(screen.getByTestId("eco-result-count").textContent).toContain("100");
    expect(performance.now() - t0).toBeLessThan(1200);
  });

  it("R10-09: handles whitespace-only search query without dropping items", () => {
    const res = filterEcosystemCatalogItems(CATALOG_ITEMS, { orgId: "org-alpha", surface: "desktop", query: "   " });
    expect(res).toHaveLength(4);
  });

  it("R10-10: supports CJK search across Digital Human names", () => {
    const res = filterEcosystemCatalogItems(CATALOG_ITEMS, { orgId: "org-alpha", surface: "browser", query: "产品经理" });
    expect(res.map((i) => i.id)).toEqual(["dh-1"]);
  });

  it("R10-11: returns empty array cleanly for empty catalog input", () => {
    expect(filterEcosystemCatalogItems([], { orgId: "org-alpha", surface: "browser" })).toEqual([]);
  });
});
