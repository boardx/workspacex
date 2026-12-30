"use client";

import * as React from "react";
import { listMessages, listThreadArtifacts, listThreadAttachments, type ThreadCard, type ListPersonalThreadsOut } from "@/lib/live-chat";
import { getGuestThreadRecord, hydrateGuestThreadDetailFromCore } from "@/lib/guest-chat-store";
import { displayThreadTitle, isRetryInstruction } from "@/lib/thread-title-display";
import { highlightChatMessage } from "@/lib/chat-message-focus";
import { chatPrivacyEpoch, subscribeChatPrivacy } from "@/lib/chat/history-privacy";

export type SearchFilter = "all" | "failed" | "files";
type Scope = { bearer: string; local: boolean };
type Message = { id: string; text: string; human: boolean; run: string | null };
type Excerpt = { id: string; text: string };
type Details = { files?: { count: number; types: string }; first?: string; latest?: string; hits: Excerpt[]; run?: string; privacyEpoch?: number };
type Group = { label: string; cards: ThreadCard[] };
const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
const clip = (text: string, start: number) => {
  const from = Math.max(0, start - 28);
  return (from ? "…" : "") + text.slice(from, from + 110) + (text.length > from + 110 ? "…" : "");
};

/** Both catalogues enforce caller visibility. Composer drafts aren't attached to a message yet. */
export async function readThreadFiles(
  card: Pick<ThreadCard, "id" | "artifactCount">, scope: Scope & { project: string | null }, signal: AbortSignal,
) {
  const files = new Map<string, string>();
  if (!scope.local && scope.bearer) {
    signal.throwIfAborted();
    const uploads = await listThreadAttachments(card.id, scope.project, scope.bearer);
    signal.throwIfAborted();
    if (uploads.items.length) {
      const { mimeLabel } = await import("@/lib/chat-attachment-format");
      for (const file of uploads.items) {
        if (!file.id || !file.messageId) continue;
        const mime = file.mime.toLowerCase();
        const type = mime === "audio/mpeg" ? "MP3" : /^audio\/(?:x-)?wav(?:e)?$/u.test(mime) ? "WAV" : mimeLabel(mime);
        files.set("attachment:" + file.id, type);
      }
    }
    if (card.artifactCount > 0) {
      signal.throwIfAborted();
      const outputs = await listThreadArtifacts(card.id, scope.project, scope.bearer);
      signal.throwIfAborted();
      for (const item of outputs.items) {
        const suffix = item.title.match(/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|csv|md|txt|mp3|wav)$/iu)?.[1]?.toUpperCase();
        files.set("artifact:" + item.artifactId, !suffix || suffix === "MD" ? "Markdown" : suffix === "JPEG" ? "JPG" : suffix);
      }
    }
  }
  return { count: files.size, types: [...new Set(files.values())].join(" · ") };
}

export async function readThreadDetails(
  id: string, scope: Scope, signal: AbortSignal, query = "", firstOnly = false,
): Promise<Details> {
  const result: Details = { hits: [] };
  const needle = normalize(query);
  function consume(message: Message) {
    if (message.run) result.run = message.run;
    const text = displayThreadTitle(message.text)?.replace(/\s+/gu, " ").trim();
    if (!text) return;
    if (message.human && !result.first) result.first = text.split(/(?<=[。！？!?])/u)[0] || text;
    result.latest = clip(text, 0);
    const at = needle ? normalize(text).indexOf(needle) : -1;
    if (at >= 0) result.hits.push({ id: message.id, text: clip(text, at) });
  }

  if (scope.local) {
    if (!getGuestThreadRecord(id)?.messages.length) await hydrateGuestThreadDetailFromCore(id);
    for (const m of getGuestThreadRecord(id)?.messages ?? []) {
      consume({ id: m.id, text: m.content, human: m.role === "user", run: null });
    }
    return result;
  }
  // Reuse the access-checked message reader. Never retain whole histories or write a search index.
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    signal.throwIfAborted();
    const page = await listMessages(id, { cursor, limit: firstOnly ? 10 : 100, signal }, scope.bearer);
    signal.throwIfAborted();
    // A page may legitimately advance the boundary. Never mix it with excerpts
    // from the previous one, including when a legacy page omitted the epoch.
    if (cursor !== undefined && page.privacyEpoch !== result.privacyEpoch) {
      throw new Error("对话可见范围已更新，请重新读取。");
    }
    result.privacyEpoch = page.privacyEpoch;
    for (const m of page.messages) {
      consume({ id: m.id, text: m.text, human: m.authorKind === "human", run: m.agentRunId });
      if (firstOnly && result.first) return result;
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error("Repeated message cursor");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return result;
}

export function useThreadDiscovery({
  threads, bearer, local, project, query, body, filter, current,
}: {
  threads: ListPersonalThreadsOut | null; bearer?: string | null; local: boolean;
  project: string | null; query: string; body: boolean; filter: SearchFilter; current: string | null;
}) {
  const owner = React.useMemo(() => ({ bearer: bearer ?? "", local, project }), [bearer, local, project]);
  const [legacy, setLegacy] = React.useState<{ owner: typeof owner; cards: ThreadCard[] }>();
  const [target, setTarget] = React.useState<{ threadId: string; message: string }>();
  React.useEffect(() => {
    setTarget(undefined);
  }, [owner]);
  const [missed, setMissed] = React.useState(false);
  React.useEffect(() => {
    setMissed(false);
    if (!target) return;
    if (target.threadId !== current) {
      setTarget(undefined);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (highlightChatMessage(target.message)) window.clearInterval(timer);
      else if (Date.now() - start > 15_000) {
        window.clearInterval(timer);
        setMissed(true);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [target, current]);
  const groups = React.useMemo(() => threads?.groups ?? [], [threads]);
  React.useEffect(() => {
    if (query || !threads) return;
    const cards = groups.flatMap(group => group.cards).filter(card => isRetryInstruction(card.title));
    setLegacy(cards.length ? { owner, cards } : undefined);
  }, [query, threads, groups, owner]);

  const selected = React.useRef(current);
  selected.current = current;
  const search = React.useMemo(() => {
    const eligible = (card: ThreadCard) => filter !== "failed" || card.status === "failed";
    const source: Group[] = groups.map(group => ({ label: group.label, cards: group.cards.filter(eligible) }));
    // Legacy auto-titles cannot match the server's title query. Only re-use a candidate after
    // a fresh authorized read of its original question in the exact same account and project.
    if (!body && query && legacy?.owner === owner) {
      const ids = new Set(source.flatMap(group => group.cards.map(card => card.id)));
      const extra = legacy.cards.filter(card => !ids.has(card.id) && eligible(card));
      if (extra.length) {
        const earlier = source.find(group => group.label === "更早");
        if (earlier) earlier.cards.push(...extra);
        else source.push({ label: "更早", cards: extra });
      }
    }
    const work = source.flatMap(group => group.cards)
      .filter(card => filter === "files" || (body && query) || isRetryInstruction(card.title));
    // A ten-second poll replaces all card objects. Keep a scan alive across
    // equivalent pages, but never across a change of visibility or activity.
    const signature = JSON.stringify(work.map(card => [
      card.id, card.lastActivityAt, card.visibilityScope, card.status, card.artifactCount, isRetryInstruction(card.title),
    ]));
    const index = work.findIndex(card => card.id === selected.current);
    if (index > 0) work.unshift(...work.splice(index, 1));
    return { source, work, signature };
  }, [body, query, groups, legacy, owner, filter]);

  const workRef = React.useRef(search.work);
  React.useEffect(() => { workRef.current = search.work; }, [search.work]);
  const [revision, refresh] = React.useReducer((value: number) => value + 1, 0);
  const scan = React.useMemo(() => ({ signature: search.signature, owner, body, query, filter, revision }),
    [search.signature, owner, body, query, filter, revision]);
  const [state, setState] = React.useState<{ scan: typeof scan; data: Map<string, Details | null> }>();
  React.useEffect(() => {
    const { owner, body, query, filter } = scan;
    const work = workRef.current;
    if (!owner.bearer || !work.length) return;
    const abort = new AbortController();
    const data = new Map<string, Details | null>();
    // Another view may observe a revocation after a hit was already returned.
    // Do not let a stable list signature keep those excerpts alive.
    const unsubscribe = owner.local ? undefined : subscribeChatPrivacy(() => {
      for (const [id, detail] of data) {
        const known = chatPrivacyEpoch(id, owner.bearer);
        if (detail && "privacyEpoch" in detail && known !== undefined && detail.privacyEpoch !== known) {
          abort.abort();
          refresh();
          return;
        }
      }
    });
    let next = 0;
    async function fetchNext() {
      while (next < work.length && !abort.signal.aborted) {
        const card = work[next++]!;
        let details: Details | null = { hits: [] };
        try {
          const files = filter === "files" ? await readThreadFiles(card, owner, abort.signal) : undefined;
          if ((!files || files.count > 0) && ((body && query) || isRetryInstruction(card.title))) {
            details = await readThreadDetails(card.id, owner, abort.signal, body ? query : "", !body);
          }
          details.files = files;
        } catch {
          details = null;
        }
        if (abort.signal.aborted) break;
        data.set(card.id, details);
        setState({ scan, data: new Map(data) });
      }
    }
    // Bound simultaneous requests, even after loading multiple pages of history.
    void fetchNext();
    void fetchNext();
    return () => { unsubscribe?.(); abort.abort(); };
  }, [scan]);
  const data = state?.scan === scan ? state.data : new Map<string, Details | null>();
  const visible = search.source.map(group => ({
    label: group.label, cards: group.cards.flatMap(card => {
      const details = data.get(card.id);
      if (filter === "files" && !details?.files?.count) return [];
      if (body && query && !details?.hits.length) return [];
      const retry = isRetryInstruction(card.title);
      const title = retry ? details?.first ?? "" : card.title;
      if (!body && query && (project || local || retry) && !normalize(title).includes(normalize(query))) return [];
      return [retry ? { ...card, title } : card];
    }),
  }));
  return {
    groups: visible, data, owner, missed, setTarget,
    pending: Boolean(bearer && (query || filter === "files") && data.size < search.work.length),
    incomplete: [...data.values()].some(value => !value),
  };
}
