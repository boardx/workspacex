"use client";

import * as React from "react";
import { LayoutGrid, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { EntityViewMode } from "./view-mode-toggle";

/** The project library filters loaded rows, the canvas library asks the API for a filtered page. */
export function TemplateStateFilter<T extends string>({ prefix, options, active, onChange }: {
  prefix: string; options: readonly { value: T; label: string }[]; active: T; onChange: (state: T) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex w-full flex-wrap gap-x-5 border-b border-border sm:gap-x-7" role="tablist" aria-label={t("blueprintFlow.templateState")}>
      {options.map(({ value, label }) => (
        <Button key={value} size="sm" variant="ghost" role="tab" aria-selected={value === active} tabIndex={value === active ? 0 : -1}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const index = options.findIndex(item => item.value === active);
            const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 :
              (index + options.length + (event.key === "ArrowRight" ? 1 : -1)) % options.length;
            event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
            onChange(options[next]!.value);
          }}
          className="-mb-px rounded-none border-b-2 border-transparent px-0 text-13 text-muted-foreground transition-colors duration-fast hover:bg-transparent aria-selected:border-brand-ink aria-selected:text-brand-ink"
          onClick={() => onChange(value)} data-testid={prefix + "-filter-" + value}>
          {label}
        </Button>
      ))}
    </div>
  );
}

export function TemplateViewSwitch({ module, value, onChange }: {
  module: "blueprint" | "canvasadmin"; value: EntityViewMode; onChange: (mode: EntityViewMode) => void;
}) {
  const { t } = useI18n();
  const prefix = "admin-" + module + "-view-toggle";
  return (
    <div role="group" aria-label={t("adminCommon.viewSwitch")} data-testid={prefix}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-control border border-border-subtle bg-muted p-0.5">
      {(["card", "list"] as const).map((mode) => {
        const Icon = mode === "card" ? LayoutGrid : List;
        const label = t(mode === "card" ? "adminCommon.cards" : "adminCommon.list");
        return (
          <Button key={mode} size="icon" variant="ghost" aria-pressed={mode === value} aria-label={label} title={label}
            className="h-8 w-8 text-muted-foreground aria-pressed:bg-card aria-pressed:text-brand-ink aria-pressed:shadow-sm"
            onClick={() => onChange(mode)} data-testid={prefix + "-" + mode}>
            <Icon aria-hidden className="h-4 w-4" />
          </Button>
        );
      })}
    </div>
  );
}
