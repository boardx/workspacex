"use client";
import * as React from "react";
import { registerSessionCacheClearer } from "@/lib/session-cache-purge";
export type DraftScope = { orgId: string | null; userId: string | null; projectId: string | null; threadId: string | null };
const OFFER_EVENT = "workbench:offer-composer-draft";
export type ComposerOfferResult = "accepted" | "occupied" | "unavailable";
type ComposerOffer = { key: string; text: string; result: ComposerOfferResult };
/** User-triggered handoff to a mounted composer; never sends or replaces an existing draft. */
export function offerComposerDraft(scope: DraftScope, text: string): ComposerOfferResult {
  const key = keyOf(scope);
  if (!key || !scope.threadId || !text.trim()) return "unavailable";
  const detail: ComposerOffer = { key, text, result: "unavailable" };
  window.dispatchEvent(new CustomEvent<ComposerOffer>(OFFER_EVENT, { detail }));
  return detail.result;
}
function keyOf(scope: DraftScope): string | null {
  return scope.orgId && scope.userId ? `workbench-draft:${JSON.stringify([scope.orgId, scope.userId, scope.projectId, scope.threadId])}` : null;
}
// A panel unmounts on every conversation switch. Keep failed writes in this tab,
// including a failed removal ("") so an older, already-sent draft cannot reappear.
const unsaved = new Map<string, string>();
export function clearComposerDraftCache(): void {
  unsaved.clear();
}
registerSessionCacheClearer(clearComposerDraftCache);
function read(key: string | null): string {
  if (!key) return "";
  const pending = unsaved.get(key);
  if (pending !== undefined) return pending;
  try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
}
function write(key: string | null, text: string) {
  if (!key || typeof window === "undefined") return;
  try {
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, text);
  }
}
/**
 * Seed the draft for a scope once, e.g. from a `/chat?prefill=` deep link (agent detail
 * 「在对话中发起」). Never overwrites text the user already typed in that scope.
 */
export function seedComposerDraft(scope: DraftScope, text: string): boolean {
  const key = keyOf(scope);
  if (!key || !text.trim() || read(key)) return false;
  write(key, text);
  return true;
}
/** Unsent text survives task navigation. A newly created task takes ownership of its draft. */
export function useComposerDraft(scope: DraftScope) {
  const key = keyOf(scope);
  const identity = JSON.stringify([scope.orgId, scope.userId, scope.projectId]);
  const [state, setState] = React.useState(() => ({ key, identity, threadId: scope.threadId, text: read(key), revision: 0 }));
  const migrating = state.key !== key && state.identity === identity && state.threadId === null && scope.threadId !== null;
  const current = React.useMemo(() => state.key === key ? state : { key, identity, threadId: scope.threadId, text: migrating ? state.text : read(key), revision: state.revision + 1 }, [state, key, identity, scope.threadId, migrating]);
  const latest = React.useRef(current); latest.current = current;
  const mounted = React.useRef(true);
  React.useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  React.useEffect(() => {
    if (state.key === key) return;
    if (migrating) { write(key, current.text); write(state.key, ""); }
    setState(current);
  }, [key, state, current, migrating]);
  const setText = React.useCallback((value: React.SetStateAction<string>) => {
    // A late retry or recording callback belongs to the panel that initiated it.
    if (!mounted.current) return;
    const previous = latest.current;
    const text = typeof value === "function" ? value(previous.text) : value;
    const next = { ...previous, text, revision: previous.revision + 1 };
    latest.current = next; write(next.key, text); setState(next);
  }, []);
  const clear = React.useCallback((revision?: number) => {
    if (revision !== undefined && latest.current.revision !== revision) return;
    setText("");
  }, [setText]);
  React.useEffect(() => {
    function receive(event: Event) {
      const offer = (event as CustomEvent<ComposerOffer>).detail;
      if (offer.key !== latest.current.key || offer.result !== "unavailable") return;
      if (latest.current.text) { offer.result = "occupied"; return; }
      setText(offer.text);
      offer.result = "accepted";
    }
    window.addEventListener(OFFER_EVENT, receive);
    return () => window.removeEventListener(OFFER_EVENT, receive);
  }, [setText]);
  // A failed write survives a component remount in memory only. Never promise
  // refresh persistence for that case, an unscoped draft or a migration.
  const storedForTab = !!key && !migrating && !unsaved.has(key);
  return { text: current.text, revision: current.revision, setText, clear, storedForTab };
}
