"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Inbox, LayoutGrid, PanelLeft, Pin, X } from "lucide-react";
import { CheckboxItem, RadioItem } from "@radix-ui/react-dropdown-menu";
import { Menu, MenuContent, MenuGroup, MenuItem, MenuLabel, MenuRadioGroup, MenuTrigger } from "@/components/ui/menu";
import type { NavItem, NavSegment } from "@/lib/navigation";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

interface RailPreferences {
  mode: "favorites" | "all";
  pins: string[];
}

const FORMERLY_FIXED_APPS = ["workspace-messaging", "workspace-meetings"];
const DEFAULTS: RailPreferences = {
  mode: "favorites",
  pins: [...FORMERLY_FIXED_APPS, "whiteboard", "research", "interview", "recording"],
};

function readPreferences(key: string | null): RailPreferences {
  if (!key) return DEFAULTS;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if ((saved?.mode === "favorites" || saved?.mode === "all")
      && Array.isArray(saved.pins) && saved.pins.every((id: unknown) => typeof id === "string")) {
      // Old pin lists excluded the always-visible messages and meetings.
      // After the first edit their absence means an explicit unpin.
      const pins = saved.pinsVersion == null
        ? [...new Set([...FORMERLY_FIXED_APPS, ...saved.pins])]
        : saved.pins;
      return { mode: saved.mode, pins };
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
        localStorage.setItem(key, JSON.stringify({ ...preferences, pinsVersion: 2 }));
      } catch {
        // Continue with an in-memory preference when storage is unavailable.
      }
    }
  };
  return { preferences: state.key === key ? state.preferences : DEFAULTS, update };
}

const iconTone: Record<string, string> = {
  "workspace-messaging": "bg-success/10 text-success",
  "workspace-meetings": "bg-accent text-accent-foreground",
  aidt: "bg-ai-tint text-ai-tint-foreground",
  consulting: "bg-success/10 text-success",
  whiteboard: "bg-warning-tint text-warning",
  research: "bg-ai-tint text-ai-tint-foreground",
  interview: "bg-success/10 text-success",
  recording: "bg-accent text-accent-foreground",
  survey: "bg-ai-tint text-ai-tint-foreground",
  "design-workbench": "bg-warning-tint text-warning",
  brain: "bg-ai-tint text-ai-tint-foreground",
};

const itemFocus = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0";

export function RailApps({
  segments, preferences, update, buttonClass, compact, isCurrent,
}: {
  segments: NavSegment[];
  isCurrent: (item: NavItem) => boolean;
  buttonClass: string;
  compact: boolean;
} & ReturnType<typeof useRailPreferences>) {
  const { t } = useI18n();
  const headingId = useId();
  const { mode, pins } = preferences;
  const pinnedCount = segments.flatMap(group => group.items).filter(item => pins.includes(item.key)).length;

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
        aria-labelledby={headingId}
        side="right" align="center" sideOffset={18} collisionPadding={12}
        className={cn(
          "flex max-h-[var(--radix-dropdown-menu-content-available-height)] w-[26rem] max-w-[var(--radix-dropdown-menu-content-available-width)] flex-col rounded-container p-0",
          // Radix focuses the menu itself on pointer open. Only actionable items need a focus ring.
          "focus-visible:ring-0 focus-visible:ring-offset-0",
        )}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-border-subtle py-3 pl-5 pr-3">
          <MenuLabel id={headingId} className="p-0 text-16 font-semibold text-popover-foreground">{t("shell.nav.allApps")}</MenuLabel>
          <span className="text-12 text-muted-foreground" title={t("shell.nav.pinHint")}>
            {t("shell.nav.pinnedCount", { count: pinnedCount })}
          </span>
          <MenuItem asChild>
            <Link
              href="/inbox"
              data-testid="rail-apps-inbox"
              className={cn(
                "ml-auto inline-flex h-7 items-center gap-1 rounded-pill border border-border-subtle bg-muted/60 px-2.5 text-11 font-medium text-popover-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted",
                itemFocus,
              )}
            >
              <Inbox aria-hidden className="size-3.5" />
              <span>{t("notifications.inbox")}</span>
              <ArrowUpRight aria-hidden className="size-3" />
            </Link>
          </MenuItem>
          <MenuItem aria-label={t("shell.nav.closeApps")} className={cn("size-8 justify-center p-0 text-muted-foreground", itemFocus)}>
            <X aria-hidden className="size-4" />
          </MenuItem>
        </div>

        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-3 py-4">
          {segments.map((segment) => (
            <MenuGroup key={segment.key} aria-label={segment.label ?? undefined}>
              <MenuLabel className="mb-1 flex items-center gap-3 px-2 py-0 text-12 font-medium text-muted-foreground after:h-px after:flex-1 after:bg-border-subtle">
                {segment.label}
              </MenuLabel>
              <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 min-[520px]:grid-cols-2">
                {segment.items.map((item) => (
                  <RailAppRow
                    key={item.key}
                    item={item}
                    current={isCurrent(item)}
                    pinned={pins.includes(item.key)}
                    onPin={(checked) => update({
                      mode,
                      pins: checked ? [...pins, item.key] : pins.filter((key) => key !== item.key),
                    })}
                  />
                ))}
              </div>
            </MenuGroup>
          ))}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-panel px-5 py-3">
          <span className="flex items-center gap-2 text-13 text-muted-foreground">
            <PanelLeft aria-hidden className="size-4" />
            {t("shell.nav.railDisplay")}
          </span>
          <MenuRadioGroup aria-label={t("shell.nav.railDisplay")} value={mode} className="grid w-48 max-w-full grid-cols-2 gap-1 rounded-card bg-muted p-1">
            {(["favorites", "all"] as const).map((value) => (
              <RadioItem
                value={value}
                key={value}
                data-testid={`rail-mode-${value}`}
                onSelect={() => update({ mode: value, pins })}
                className={cn("flex min-h-8 cursor-pointer items-center justify-center gap-1 rounded-control px-2 text-13 transition-colors duration-base",
                  itemFocus, mode === value
                    ? "bg-card font-medium text-accent-foreground shadow-sm"
                    : "text-muted-foreground data-[highlighted]:bg-background")}
              >
                {mode === value && <Check aria-hidden className="size-3.5" />}
                {t(value === "all" ? "shell.nav.showAll" : "shell.nav.favorites")}
              </RadioItem>
            ))}
          </MenuRadioGroup>
        </div>
      </MenuContent>
    </Menu>
  );
}

function RailAppRow({ item, current, pinned, onPin }: {
  item: NavItem;
  current: boolean;
  pinned: boolean;
  onPin: (checked: boolean) => void;
}) {
  const { t } = useI18n();
  const action = t(pinned ? "shell.nav.unpin" : "shell.nav.pin", { label: item.label });
  return (
    <div className={cn(
      "flex items-center rounded-card pr-1 transition-colors duration-base",
      current ? "bg-accent" : "hover:bg-muted focus-within:bg-muted",
    )}>
      <MenuItem asChild>
        <Link
          href={item.href}
          data-testid={`rail-catalog-${item.key}`}
          aria-current={current ? "page" : undefined}
          className={cn(
            "min-h-12 min-w-0 flex-1 gap-2.5 rounded-card px-2 text-14 font-medium",
            itemFocus,
            current && "font-semibold text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
          )}
        >
          <span className={cn(
            "grid size-8 shrink-0 place-items-center rounded-control",
            iconTone[item.key] ?? "bg-muted text-secondary-foreground",
          )}>
            <item.icon aria-hidden className="size-[18px]" />
          </span>
          <span className="min-w-0 break-words leading-tight">{item.label}</span>
        </Link>
      </MenuItem>
      <CheckboxItem
        checked={pinned}
        aria-label={action}
        title={action}
        data-testid={`rail-pin-${item.key}`}
        onSelect={(event) => event.preventDefault()}
        onCheckedChange={onPin}
        className={cn(
          "grid size-8 shrink-0 cursor-pointer place-items-center rounded-control transition-colors duration-base",
          "data-[highlighted]:bg-popover data-[highlighted]:text-accent-foreground",
          itemFocus,
          pinned ? "text-accent-foreground" : "text-muted-foreground/80",
        )}
      >
        <Pin aria-hidden className={cn("size-3.5 rotate-45", pinned && "fill-current")} />
      </CheckboxItem>
    </div>
  );
}
