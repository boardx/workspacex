"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

const STUDIO_VIEWS = [
  { id: "workshop", label: "工作坊" },
  { id: "academy", label: "设计思维学院" },
  { id: "models", label: "模型与 3D" },
] as const;

export function resolveAidtStudioUrl(
  view?: string | null,
  overrideUrl?: string | null,
): string {
  const base = overrideUrl?.trim() || "/_aidt/index.html";
  const trimmedView = view?.trim();
  if (!trimmedView) return base;
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}view=${encodeURIComponent(trimmedView)}`;
}

export function AidtStudioFrame({ initialView }: { initialView?: string | null }) {
  const searchParams = useSearchParams();
  const routeView = searchParams?.get("view") ?? initialView ?? null;
  const [selectedView, setSelectedView] = React.useState<string | null>(routeView);

  React.useEffect(() => {
    setSelectedView(routeView);
  }, [routeView]);

  const iframeSrc = resolveAidtStudioUrl(
    selectedView,
    process.env.NEXT_PUBLIC_AIDT_STUDIO_URL,
  );
  const activeTabId = selectedView || "workshop";

  return (
    <section
      className="flex h-full min-h-0 flex-1 flex-col bg-background"
      data-testid="aidt-studio-frame"
    >
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/aidt"
            data-testid="aidt-studio-back"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-control px-2.5 py-1.5 text-13 font-medium text-muted-foreground transition-colors duration-fast ease-fast hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft aria-hidden className="h-4 w-4" />
            返回 AIDT
          </Link>
          <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
          <h1 className="truncate text-14 font-semibold text-card-foreground">
            AIDT Studio · 完整工作台
          </h1>
        </div>

        <nav aria-label="AIDT Studio 视图切换" className="flex shrink-0 items-center gap-1">
          {STUDIO_VIEWS.map((view) => {
            const isActive = activeTabId === view.id;
            return (
              <button
                key={view.id}
                type="button"
                aria-pressed={isActive}
                data-testid={`aidt-studio-tab-${view.id}`}
                onClick={() => setSelectedView(view.id)}
                className={
                  isActive
                    ? "rounded-control bg-primary px-3 py-1.5 text-13 font-medium text-primary-foreground transition-colors duration-fast ease-fast hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    : "rounded-control px-3 py-1.5 text-13 font-medium text-muted-foreground transition-colors duration-fast ease-fast hover:bg-muted hover:text-background-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                }
              >
                {view.label}
              </button>
            );
          })}
        </nav>
      </header>

      <iframe
        data-testid="aidt-studio-iframe"
        title="AIDT Studio · 完整工作台"
        src={iframeSrc}
        className="min-h-0 w-full flex-1 border-0 bg-background"
        allow="microphone; clipboard-read; clipboard-write; fullscreen"
        allowFullScreen
      />
    </section>
  );
}
