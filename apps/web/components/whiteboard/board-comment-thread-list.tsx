"use client";

import { useState, type ReactNode } from "react";
import type { WhiteboardCommentThread } from "@repo/contracts/whiteboard-collaboration";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

export function BoardCommentThreadList({ threads, renderThread }: {
  threads: WhiteboardCommentThread[];
  renderThread: (thread: WhiteboardCommentThread) => ReactNode;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const open = threads.filter(thread => thread.status === "open");
  const resolved = threads.filter(thread => thread.status === "resolved");
  const visible = filter === "all" ? threads : filter === "open" ? open : resolved;
  const filters = [
    { id: "all", label: t("englishCleanup.boardCommentAll", { count: threads.length }) },
    { id: "open", label: t("englishCleanup.boardCommentOpen", { count: open.length }) },
    { id: "resolved", label: t("englishCleanup.boardCommentResolved", { count: resolved.length }) },
  ] as const;

  return <>
    {threads.length > 0 && <div role="group" aria-label={t("englishCleanup.boardCommentFilter")} className="flex flex-wrap gap-1">
      {filters.map(({ id, label }) => <Button key={id} type="button" size="sm"
        variant={filter === id ? "secondary" : "ghost"} aria-pressed={filter === id}
        data-testid={`board-comment-filter-${id}`} onClick={() => setFilter(id)}>{label}</Button>)}
    </div>}
    {visible.length ? visible.map(renderThread) : <p className="text-13 text-muted-foreground">
      {threads.length ? t("englishCleanup.boardCommentNoMatch") : t("englishCleanup.boardCommentEmpty")}
    </p>}
  </>;
}
