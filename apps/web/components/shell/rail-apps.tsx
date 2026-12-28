"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LayoutGrid, ListChecks, Pin, X } from "lucide-react";
import { CheckboxItem, RadioItem } from "@radix-ui/react-dropdown-menu";
import { Menu, MenuContent, MenuGroup, MenuItem, MenuLabel, MenuRadioGroup, MenuTrigger } from "@/components/ui/menu";
import type { NavSegment } from "@/lib/navigation";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

interface RailPreferences {
  mode: "favorites" | "all";
  pins: string[];
}

const DEFAULTS: RailPreferences = {
  mode: "favorites",
  pins: ["whiteboard", "research", "interview", "recording"],
};

function readPreferences(key: string | null): RailPreferences {
  if (!key) return DEFAULTS;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if ((saved?.mode === "favorites" || saved?.mode === "all")
      && Array.isArray(saved.pins) && saved.pins.every((id: unknown) => typeof id === "string")) {
      return { mode: saved.mode, pins: saved.pins };
    }
  } catch {
    // Private browsing or malformed data: keep the default set of shortcuts.
  }
  return DEFAULTS;
}

export function useRailPreferences(userId: string | undefined, orgId: string) {
  const key = userId ? `wsx:rail:v1:${encodeURIComponent(userId)}:${encodeURIComponent(orgId)}` : null;
  const [state, setState] = useState({ key, preferences: DEFAULTS });
  useEffect(() => {
    setState({ key, preferences: readPreferences(key) });
  }, [key]);

  const update = (preferences: RailPreferences) => {
    setState({ key, preferences });
    if (key) {
      try {
        localStorage.setItem(key, JSON.stringify(preferences));
      } catch {
        // Continue with an in-memory preference when storage is unavailable.
      }
    }
  };
  return { preferences: state.key === key ? state.preferences : DEFAULTS, update };
}

export function RailApps({
  segments, preferences, update, buttonClass, compact,
}: {
  segments: NavSegment[];
  buttonClass: string;
  compact: boolean;
} & ReturnType<typeof useRailPreferences>) {
  const { t } = useI18n();
  const { mode, pins } = preferences;

  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" data-testid="rail-apps" className={cn(buttonClass, "data-[state=open]:bg-accent data-[state=open]:text-accent-foreground")}>
          <LayoutGrid aria-hidden className={compact ? "size-4" : "size-5"} />
          <span className="text-11 leading-tight">{t("shell.nav.apps")}</span>
        </button>
      </MenuTrigger>
      <MenuContent
        data-testid="rail-app-picker"
        aria-label={t("shell.nav.allApps")}
        side="right" align="center" sideOffset={14} collisionPadding={12}
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-96 overflow-y-auto rounded-2xl p-4 shadow-lg"
      >
        <div className="flex items-center justify-between">
          <MenuLabel className="px-1 py-0 text-16 font-semibold text-popover-foreground">{t("shell.nav.allApps")}</MenuLabel>
          <MenuItem aria-label={t("shell.nav.closeApps")} className="size-7 justify-center p-0 text-muted-foreground">
            <X aria-hidden className="size-4" />
          </MenuItem>
        </div>
        <p className="mb-2 px-1 text-12 text-muted-foreground">{t("shell.nav.pinHint")}</p>
        {segments.map((segment) => (
          <MenuGroup key={segment.key} aria-label={segment.label ?? undefined} className="pt-2">
            <MenuLabel className="px-1 py-1 text-12 font-medium text-muted-foreground">{segment.label}</MenuLabel>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {segment.items.map((item) => {
                const pinned = pins.includes(item.key);
                const action = t(pinned ? "shell.nav.unpin" : "shell.nav.pin", { label: item.label });
                return (
                  <div key={item.key} className="flex items-center rounded-control transition-colors duration-base hover:bg-muted">
                    <MenuItem asChild>
                      <Link href={item.href} data-testid={`rail-catalog-${item.key}`} className="min-h-10 min-w-0 flex-1 px-1.5">
                        <item.icon aria-hidden className="size-4 shrink-0" />
                        <span className="leading-tight">{item.label}</span>
                      </Link>
                    </MenuItem>
                    <CheckboxItem
                      checked={pinned}
                      aria-label={action}
                      title={action}
                      data-testid={`rail-pin-${item.key}`}
                      onSelect={(event) => event.preventDefault()}
                      onCheckedChange={(checked) => update({
                        mode,
                        pins: checked ? [...pins, item.key] : pins.filter((key) => key !== item.key),
                      })}
                      className={cn(
                        "grid size-8 shrink-0 cursor-pointer place-items-center rounded-control outline-none data-[highlighted]:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                        pinned ? "text-accent-foreground" : "text-muted-foreground",
                      )}
                    >
                      <Pin aria-hidden className={cn("size-3.5", pinned && "fill-current")} />
                    </CheckboxItem>
                  </div>
                );
              })}
            </div>
          </MenuGroup>
        ))}
        <MenuRadioGroup value={mode} className="mt-3 grid grid-cols-2 gap-1 rounded-container bg-muted p-1">
          {(["favorites", "all"] as const).map((value) => {
            const Icon = value === "all" ? ListChecks : Pin;
            return (
              <RadioItem
                value={value}
                key={value}
                data-testid={`rail-mode-${value}`}
                onSelect={() => update({ mode: value, pins })}
                className={cn("flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-control text-13 outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-base", mode === value
                  ? "bg-card font-medium shadow-sm data-[highlighted]:bg-card"
                  : "text-muted-foreground data-[highlighted]:bg-background")}
              >
                <Icon aria-hidden className="size-4" />
                {t(value === "all" ? "shell.nav.showAll" : "shell.nav.favorites")}
              </RadioItem>
            );
          })}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
