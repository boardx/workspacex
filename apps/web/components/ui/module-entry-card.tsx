import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Shared geometry and interaction for organization and project module entry points. */
export function ModuleEntryGrid({ children, testId, label, compact = false }: { children: ReactNode; testId: string; label?: string; compact?: boolean }) {
  const columnWidth = compact ? "10rem" : "13rem";
  return <section aria-label={label} data-testid={testId} className="grid auto-rows-fr gap-2 sm:gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${columnWidth}), 1fr))` }}>{children}</section>;
}

export function ModuleEntryCard({ href, label, description, icon, count, testId }: {
  href: string; label: string; description?: string; icon: ReactNode; count?: ReactNode; testId: string;
}) {
  return (
    <Link href={href} data-testid={testId} className={cn(
      "group relative flex min-w-0 flex-col gap-1 rounded-card border border-border-subtle bg-card p-3 pl-12 shadow-sm transition-shadow duration-fast hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      description ? "min-h-20" : "min-h-14 justify-center",
    )}>
      <span className={cn("absolute left-3 flex size-7 items-center justify-center rounded-control bg-muted text-muted-foreground", description ? "top-3" : "top-1/2 -translate-y-1/2")}>{icon}</span>
      <span className="flex items-center gap-1 text-13 font-medium text-card-foreground">
        {label}<ArrowRight aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground transition-transform duration-fast group-hover:translate-x-0.5" />
        {count !== undefined && <span className="ml-auto font-mono tabular-nums">{count}</span>}
      </span>
      {description && <span className="line-clamp-2 text-12 text-muted-foreground">{description}</span>}
    </Link>
  );
}
