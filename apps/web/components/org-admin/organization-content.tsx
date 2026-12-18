import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Content primitives only. Navigation and permissions remain owned by their existing shells. */
export function OrganizationContent({ children, className, testId }: {
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className={cn("mx-auto flex w-full min-w-0 max-w-screen-2xl flex-col gap-5 px-4 py-5 sm:px-6 lg:gap-6 lg:px-9 lg:py-8", className)}>
      {children}
    </div>
  );
}

export function OrganizationPageHeader({ title, description, actions }: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-24 font-semibold tracking-tight text-background-foreground md:text-30">{title}</h1>
        {description && <div className="mt-1 break-words text-13 leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

type MetricProps = { label: React.ReactNode; value: React.ReactNode };

export function OrganizationCount({ label, value }: MetricProps) {
  return (
    <div className="flex items-center gap-1.5 text-12 text-muted-foreground">
      <span>{label}</span>
      <strong className="text-card-foreground tabular-nums">{value}</strong>
    </div>
  );
}

export function OrganizationStatCard({ label, value, description, icon: Icon, testId }: MetricProps & {
  description?: React.ReactNode;
  icon?: LucideIcon;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="relative h-full min-w-0 overflow-hidden rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-2 text-13 text-muted-foreground">
        {Icon && <Icon aria-hidden className="h-7 w-7 shrink-0 rounded-lg bg-accent p-1.5 text-accent-foreground" />}
        <span>{label}</span>
      </div>
      <div className="mt-2 break-words text-24 font-semibold tracking-tight text-card-foreground tabular-nums sm:text-30">{value}</div>
      {description && <div className="mt-2 text-12 leading-relaxed text-muted-foreground">{description}</div>}
    </div>
  );
}

export function OrganizationSection({ title, description, actions, children, className, testId }: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section data-testid={testId} className={cn("min-w-0 overflow-hidden rounded-xl border border-border bg-card", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="break-words text-16 font-semibold">{title}</h2>}
            {description && <div className="mt-1 text-12 text-muted-foreground">{description}</div>}
          </div>
          {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
