"use client";
/**
 * Multi-Org SaaS AI Ecosystem Rounds 9-10:
 *   Unified Multi-Role Catalog Console for Digital Humans, Skills, Workflows, MCP Servers & Tools,
 *   with Desktop Client vs Browser surface awareness, 1-click Import/Enable/Approve, and
 *   strict cross-tenant filtering.
 */
import * as React from "react";

export type CatalogAssetKind = "digital_human" | "skill" | "workflow" | "mcp_server" | "tool";
export type CatalogRole = "platform_operator" | "org_admin" | "developer" | "end_user";
export type CatalogSurface = "desktop" | "browser";
export type CatalogCompat = "browser_ready" | "desktop_only" | "hybrid";

export interface EcosystemCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly kind: CatalogAssetKind;
  readonly scope: "platform" | "org";
  readonly ownerOrgId: string;
  readonly state: string;
  readonly compatibility: CatalogCompat;
  readonly enabled: boolean;
  readonly description: string;
}

export interface CatalogFilterOptions {
  readonly orgId?: string;
  readonly surface: CatalogSurface;
  readonly kind?: CatalogAssetKind | "all";
  readonly scope?: "all" | "platform" | "org";
  readonly runnableOnly?: boolean;
  readonly query?: string;
}

export function filterEcosystemCatalogItems(
  items: readonly EcosystemCatalogItem[],
  options: CatalogFilterOptions,
): readonly EcosystemCatalogItem[] {
  const needle = options.query?.trim().toLowerCase() ?? "";
  return items.filter((item) => {
    if (options.orgId && item.ownerOrgId !== "org-platform" && item.ownerOrgId !== options.orgId) {
      return false;
    }
    if (options.kind && options.kind !== "all" && item.kind !== options.kind) {
      return false;
    }
    if (options.scope && options.scope !== "all" && item.scope !== options.scope) {
      return false;
    }
    if (options.runnableOnly && options.surface === "browser" && item.compatibility === "desktop_only") {
      return false;
    }
    if (needle) {
      const hay = `${item.name} ${item.description} ${item.kind}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

const COMPAT_LABELS: Readonly<Record<CatalogCompat, string>> = {
  browser_ready: "Browser & Desktop",
  desktop_only: "Desktop only",
  hybrid: "Hybrid (Local/Cloud)",
};

const KIND_TABS: ReadonlyArray<{ id: CatalogAssetKind | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "digital_human", label: "Digital Humans" },
  { id: "skill", label: "Skills" },
  { id: "workflow", label: "Workflows" },
  { id: "mcp_server", label: "MCP Servers" },
  { id: "tool", label: "Tools" },
];

export function AiEcosystemCatalogConsole({
  items,
  role,
  surface,
  orgId,
  onRun,
  onImport,
  onToggleEnable,
  onApprovePlatform,
}: {
  items: readonly EcosystemCatalogItem[];
  role: CatalogRole;
  surface: CatalogSurface;
  orgId?: string;
  onRun?: (id: string) => void;
  onImport?: () => void;
  onToggleEnable?: (id: string, nextEnabled: boolean) => void;
  onApprovePlatform?: (id: string) => void;
}) {
  const [kind, setKind] = React.useState<CatalogAssetKind | "all">("all");
  const [query, setQuery] = React.useState("");
  const [runnableOnly, setRunnableOnly] = React.useState(false);

  const visible = React.useMemo(
    () => filterEcosystemCatalogItems(items, { orgId, surface, kind, runnableOnly, query }),
    [items, orgId, surface, kind, runnableOnly, query],
  );

  const canImport = role === "developer" || role === "org_admin" || role === "platform_operator";
  const canToggleOrg = role === "org_admin" || role === "platform_operator";
  const canApprovePlatform = role === "platform_operator";

  const resetFilters = () => {
    setKind("all");
    setQuery("");
    setRunnableOnly(false);
  };

  return (
    <section data-testid="ai-ecosystem-catalog-console" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">AI Ecosystem Catalog</h2>
          <span data-testid="eco-surface-badge" className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
            {surface === "desktop" ? "WorkspaceX Desktop Client" : "WorkspaceX Browser SaaS"}
          </span>
          <span data-testid="eco-result-count" className="text-xs text-muted-foreground tabular-nums">
            {visible.length} / {items.length}
          </span>
        </div>
        {canImport && onImport && (
          <button
            type="button"
            data-testid="eco-import-btn"
            onClick={onImport}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
          >
            + Import Skill / Digital Human
          </button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {KIND_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            data-testid={`eco-kind-tab-${tab.id}`}
            aria-pressed={kind === tab.id}
            onClick={() => setKind(tab.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${kind === tab.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search digital humans, skills, workflows, MCP..."
          aria-label="Search AI ecosystem catalog"
          data-testid="eco-search-input"
          className="min-w-48 flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm"
        />
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={runnableOnly}
            onChange={(e) => setRunnableOnly(e.target.checked)}
            data-testid="eco-runnable-only-toggle"
          />
          Runnable here
        </label>
      </div>

      {visible.length === 0 ? (
        <div data-testid="eco-empty-state" className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          <p>No assets match the current filters.</p>
          <button
            type="button"
            data-testid="eco-reset-filters"
            onClick={resetFilters}
            className="mt-2 rounded-md border border-border px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((item) => {
            const blockedOnBrowser = surface === "browser" && item.compatibility === "desktop_only";
            return (
              <li key={item.id} data-testid={`eco-card-${item.id}`} className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{item.name}</h3>
                    <span data-testid={`eco-compat-${item.id}`} className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">
                      {COMPAT_LABELS[item.compatibility]}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{item.description}</p>
                  {blockedOnBrowser && (
                    <p data-testid={`eco-desktop-hint-${item.id}`} className="text-[11px] text-warning">
                      Requires WorkspaceX Desktop Client (local stdio/FS runtime).
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onRun && (
                    <button
                      type="button"
                      data-testid={`eco-run-${item.id}`}
                      disabled={blockedOnBrowser || !item.enabled}
                      onClick={() => onRun(item.id)}
                      className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:bg-disabled disabled:text-disabled-foreground"
                    >
                      Run
                    </button>
                  )}
                  {canToggleOrg && onToggleEnable && (
                    <button
                      type="button"
                      data-testid={`eco-toggle-${item.id}`}
                      onClick={() => onToggleEnable(item.id, !item.enabled)}
                      className="rounded-md border border-border px-2.5 py-1 text-xs transition-colors hover:bg-muted"
                    >
                      {item.enabled ? "Disable for Org" : "Enable for Org"}
                    </button>
                  )}
                  {canApprovePlatform && onApprovePlatform && item.state === "submitted_to_platform" && (
                    <button
                      type="button"
                      data-testid={`eco-approve-${item.id}`}
                      onClick={() => onApprovePlatform(item.id)}
                      className="rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground"
                    >
                      Approve to Platform
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
