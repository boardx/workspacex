"use client";

import * as React from "react";
import { listMessages, listThreadArtifacts, listThreadAttachments, type ThreadCard, type ListPersonalThreadsOut } from "@/lib/live-chat";
import { getGuestThreadRecord, hydrateGuestThreadDetailFromCore } from "@/lib/guest-chat-store";
import { displayThreadTitle, isRetryInstruction } from "@/lib/thread-title-display";
import { highlightChatMessage } from "@/lib/chat-message-focus";

export type SearchFilter = "all" | "failed" | "files";
type Scope = { bearer: string; local: boolean };
type Message = { id: string; text: string; human: boolean; run: string | null };
type Excerpt = { id: string; text: string };
type Details = { files?: { count: number; types: string }; first?: string; latest?: string; hits: Excerpt[]; run?: string };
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
  let epoch: number | undefined;
  const seen = new Set<string>();
  do {
    signal.throwIfAborted();
    const page = await listMessages(id, { cursor, limit: firstOnly ? 10 : 100, signal }, scope.bearer);
    signal.throwIfAborted();
    if (cursor && page.privacyEpoch !== epoch) throw new Error("对话可见范围已更新，请重新读取。");
    epoch = page.privacyEpoch;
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

// Polls replace card objects every ten seconds. Keep the scan independent from
// display-only changes while still rendering the latest card metadata.
function sameWork(previous: ThreadCard[], next: ThreadCard[]) {
  return previous.length === next.length && previous.every((card, i) => {
    const other = next[i]!;
    return card.id === other.id && card.lastActivityAt === other.lastActivityAt &&
      card.visibilityScope === other.visibilityScope && card.artifactCount === other.artifactCount &&
      isRetryInstruction(card.title) === isRetryInstruction(other.title);
  });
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
    return { source, work };
  }, [body, query, groups, legacy, owner, filter]);

  const previous = React.useRef(search.work);
  const cards = sameWork(previous.current, search.work) ? previous.current : search.work;
  React.useEffect(() => { previous.current = cards; }, [cards]);
  const scan = React.useMemo(() => ({ cards, owner, body, query, filter }), [cards, owner, body, query, filter]);
  const [state, setState] = React.useState<{ scan: typeof scan; data: Map<string, Details | null> }>();
  React.useEffect(() => {
    const { cards, owner, body, query, filter } = scan;
    if (!owner.bearer || !cards.length) return;
    const work = cards.slice();
    const index = work.findIndex(card => card.id === selected.current);
    if (index > 0) work.unshift(...work.splice(index, 1));
    const abort = new AbortController();
    const data = new Map<string, Details | null>();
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
    return () => abort.abort();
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
