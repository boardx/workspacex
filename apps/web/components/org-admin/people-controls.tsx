"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { ChevronsLeft, ChevronsRight, Search, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";

export const selectStyle = "h-9 min-w-0 max-w-full rounded-md border border-border bg-background px-3 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function PeopleSearch({ input, label, hint, value, onChange, disabled = false }: {
  disabled?: boolean;
  input: React.RefObject<HTMLInputElement>;
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  return <div className="relative min-w-0 flex-1 basis-full lg:basis-60">
    <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input ref={input} type="search" autoComplete="off" disabled={disabled} aria-label={label} placeholder={hint} title={hint}
      className="w-full pl-9 pr-10 [&::-webkit-search-cancel-button]:hidden"
      value={value} onChange={e => onChange(e.target.value)}
      onKeyDown={e => {
        if (e.key === "Escape" && value && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          e.stopPropagation();
          onChange("");
        }
      }} />
    {value && <Button type="button" disabled={disabled} size="icon" variant="ghost" aria-label={t("orgPeople.clearText")}
      className="absolute right-0 top-0 size-9" onClick={() => { onChange(""); input.current?.focus(); }}>
      <X aria-hidden className="size-4" />
    </Button>}
  </div>;
}

export function matchesPeople(query: string) {
  const words = query.normalize("NFKC").trim().toLowerCase().split(/\s+/);
  return (...values: string[]) => {
    const text = values.join(" ").normalize("NFKC").toLowerCase();
    return words.every(word => text.includes(word));
  };
}

// On explicit page turns only, put the first row back in view for mouse and keyboard users.
// Filter changes and async refreshes should leave focus on the control being used.
export function usePageTarget(page: number, setPage: (page: number) => void) {
  const target = React.useRef<HTMLUListElement>(null);
  const navigating = React.useRef(false);
  React.useEffect(() => {
    if (!navigating.current) return;
    navigating.current = false;
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView?.({ block: "start" });
  }, [page]);
  return {
    target,
    goTo: (next: number) => {
      navigating.current = next !== page;
      setPage(next);
    },
  };
}

export function usePeoplePage<T>(rows: readonly T[], filters: string[]) {
  const { t } = useI18n();
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(10);
  const filterKey = JSON.stringify(filters);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  React.useEffect(() => setPage(1), [filterKey, size]);
  React.useEffect(() => setPage(previous => Math.min(previous, pages)), [pages]);
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * size;
  const { target, goTo } = usePageTarget(currentPage, setPage);
  const pagination = rows.length > 10 && (
    <nav aria-label={t("orgPeople.pagination")} className="flex flex-wrap items-center justify-end gap-2 py-2 text-13">
      <span role="status" className="mr-auto text-12 tabular-nums text-muted-foreground">
        {t("orgPeople.range", { from: rows.length ? start + 1 : 0, to: Math.min(start + size, rows.length), count: rows.length })}
      </span>
      <select className={selectStyle} aria-label={t("orgPeople.pageSize")} value={size} onChange={e => setSize(Number(e.target.value))}>
        {[10, 25, 50].map(value => <option key={value} value={value}>{t("orgPeople.perPage", { value })}</option>)}
      </select>
      {pages > 1 && <div className="flex flex-wrap items-center gap-2">
        {pages > 2 && <Button type="button" variant="outline" size="sm" aria-label={t("orgPeople.first")} disabled={currentPage === 1} onClick={() => goTo(1)}>
          <ChevronsLeft aria-hidden className="h-4 w-4" />
        </Button>}
        <Button type="button" variant="outline" size="sm" disabled={currentPage === 1} onClick={() => goTo(currentPage - 1)}>{t("orgPeople.previous")}</Button>
        <span className="tabular-nums">{currentPage} / {pages}</span>
        <Button type="button" variant="outline" size="sm" disabled={currentPage === pages} onClick={() => goTo(currentPage + 1)}>{t("orgPeople.next")}</Button>
        {pages > 2 && <Button type="button" variant="outline" size="sm" aria-label={t("orgPeople.last")} disabled={currentPage === pages} onClick={() => goTo(pages)}>
          <ChevronsRight aria-hidden className="h-4 w-4" />
        </Button>}
      </div>}
    </nav>
  );
  return { target, visibleRows: rows.slice(start, start + size), pagination };
}

// Invalidate superseded reads and pending follow-up actions on unmount.
export function useLatestRead() {
  const version = React.useRef(0);
  React.useEffect(() => () => { version.current += 1; }, []);
  return React.useCallback(() => {
    const ticket = ++version.current;
    return () => ticket === version.current;
  }, []);
}

export function useRevokeConfirmation() {
  const [confirming, setConfirming] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const cancel = React.useRef<HTMLButtonElement>(null);
  const restore = React.useRef(false);
  React.useEffect(() => {
    if (confirming) cancel.current?.focus();
    else if (restore.current) trigger.current?.focus();
    restore.current = confirming;
  }, [confirming]);
  return {
    confirming, trigger, cancel, setConfirming,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape" && confirming && !cancel.current?.disabled) {
        event.preventDefault();
        setConfirming(false);
      }
    },
  };
}
