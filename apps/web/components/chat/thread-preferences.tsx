"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";

export function threadAudienceKey(selectedId: string | null | undefined, thread?: { id: string; visibilityScope?: string | null } | null) {
  if (!selectedId || thread?.id !== selectedId) return "chatEntry.scopePending";
  switch (thread.visibilityScope) {
    case "private": return "chatEntry.privateScope";
    case "member-private": return "chatEntry.memberScope";
    case "group-shared": return "chatEntry.groupScope";
    case "team-visible": return "chatEntry.teamScope";
    case "plenary": return "chatEntry.allScope";
    default: return "chatEntry.scopePending";
  }
}

// Personal filing does not change the shared thread's read-only / archived flag.
// Keep only IDs, scoped to account, organization and project. Server ACLs and
// pagination are authoritative even when browsing the local archive.
export function useFiledThreads(owner: string) {
  const key = "wsx:chat:filed:" + owner;
  const [saved, setSaved] = React.useState({ key: "", ids: [] as string[] });
  const [show, setShow] = React.useState(false);
  const [error, setError] = React.useState(false);
  const ids = saved.key === key ? saved.ids : [];
  React.useEffect(() => {
    setShow(false);
    setError(false);
    function load() {
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
        const next = Array.isArray(parsed) ? parsed.filter(x => typeof x === "string") : [];
        setSaved({ key, ids: next });
        if (!next.length) setShow(false);
        setError(false);
      } catch { setError(true); }
    }
    load();
    const onStorage = (e: StorageEvent) => { if (e.key === key || e.key === null) load(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);
  function toggle(id: string) {
    const next = ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id];
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setSaved({ key, ids: next });
      setError(false);
      if (!next.length) setShow(false);
    } catch { setError(true); }
  }
  return { ids, show, setShow, error, toggle, accept: (card: { id: string }) => ids.includes(card.id) === show };
}

export const validTitle = (title: string) => title.trim().length > 0 && title.trim().length <= 200;

export function TitleField({ value, change, disabled, cancel }: {
  value: string; change: (text: string) => void; disabled: boolean; cancel: () => void;
}) {
  const { t } = useI18n();
  const id = React.useId();
  const left = 200 - value.trim().length;
  return <>
    <input autoFocus aria-label={t("chatEntry.titleInput")} aria-invalid={!validTitle(value)}
      aria-describedby={id} data-testid="chat-thread-title-input"
      className="min-w-0 rounded-md border border-border-subtle px-2 py-1 text-12 focus-visible:ring-2 focus-visible:ring-ring"
      readOnly={disabled} value={value} onChange={e => change(e.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
          if (event.key === "Enter") event.preventDefault();
          return;
        }
        if (!disabled && event.key === "Escape") { event.stopPropagation(); event.preventDefault(); cancel(); }
      }} />
    <span id={id} role="status" className="text-12 text-muted-foreground">
      {!value.trim() ? t("chatEntry.titleRequired") : left < 0 ? t("chatEntry.titleTooLong") :
        left <= 20 ? t("chatEntry.titleLeft", { count: left }) : t("chatEntry.titleKeys")}
    </span>
  </>;
}
