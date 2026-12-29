import * as React from "react";
import { z } from "zod";
import { useOptionalSession } from "@/components/session/session-provider";
import type { HistorySort } from "@/components/studio/studio-history";
import type { GuidedResearchHomeFilter } from "./guided-research-home-status";

const savedList = z.object({
  query: z.string().max(100),
  selectedTags: z.array(z.string()),
  statusFilter: z.enum(["active", "attention", "completed"]).optional(),
  sort: z.enum(["recent", "oldest"]),
  scrollTop: z.number().finite(),
});

// The React subtree and the saved snapshot must have the same lifetime and scope.
export function useResearchHomeKey(projectId: string | null) {
  const session = useOptionalSession()?.session;
  return "wsx.research.home." + JSON.stringify([session?.currentOrgId, session?.userId, projectId]);
}

// Save only on same-tab navigation. Both browser Back and the in-app back button
// can remount the entire shell, including the scroll container.
export function useResearchHomeState(key: string, loaded: boolean) {
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<HistorySort>("recent");
  const [selectedTags, setSelectedTags] = React.useState<readonly string[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<GuidedResearchHomeFilter>();
  const historyRegion = React.useRef<HTMLElement>(null);
  const restoreScroll = React.useRef<number>();

  React.useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      window.sessionStorage.removeItem(key);
      const saved = savedList.parse(JSON.parse(raw));
      setQuery(saved.query);
      setSort(saved.sort);
      setSelectedTags(saved.selectedTags);
      setStatusFilter(saved.statusFilter);
      restoreScroll.current = saved.scrollTop;
    } catch { /* Invalid or unavailable session storage should not block the list. */ }
  }, [key]);

  React.useEffect(() => {
    if (!loaded || restoreScroll.current === undefined) return;
    const container = historyRegion.current?.closest("[data-research-scroll]");
    if (container) container.scrollTop = restoreScroll.current;
    restoreScroll.current = undefined;
  }, [loaded]);

  function rememberList() {
    const scrollTop = historyRegion.current?.closest("[data-research-scroll]")?.scrollTop ?? 0;
    try {
      window.sessionStorage.setItem(key, JSON.stringify({ query, selectedTags, statusFilter, sort, scrollTop }));
    } catch { /* Navigation must keep working in private browsing. */ }
  }
  return { query, setQuery, sort, setSort, selectedTags, setSelectedTags, statusFilter, setStatusFilter, historyRegion, rememberList };
}
