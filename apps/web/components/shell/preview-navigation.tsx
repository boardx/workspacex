"use client";

import { createContext, useContext } from "react";
import type { NavItem } from "@/lib/navigation";

type PreviewNavigation = {
  item: NavItem;
  afterKey: string;
  unread: number;
  unreadLabel: string;
  destinations?: Record<string, { active: boolean; href: string; open: () => void }>;
  visibleKeys?: readonly string[];
};

const PreviewNavigationContext = createContext<PreviewNavigation | null>(null);

export const PreviewNavigationProvider = PreviewNavigationContext.Provider;

export function usePreviewNavigation() {
  return useContext(PreviewNavigationContext);
}

export function NavigationUnreadBadge({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null;
  return (
    <span aria-label={label} className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-10 font-semibold text-primary-foreground">
      {count > 99 ? "99+" : count}
    </span>
  );
}
