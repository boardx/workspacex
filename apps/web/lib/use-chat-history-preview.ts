import { AIDT_ENTITY_THREAD_PREFIX } from "@repo/contracts/aidt-stages";
import { chatPrivacyEpoch, subscribeChatPrivacy } from "./chat/history-privacy";
import * as React from "react";
import type { AbstractAgent } from "@ag-ui/client";
import type { PersistedMessage } from "./copilotkit-v2-persisted-messages";

type PreviewAgent = Pick<AbstractAgent, "messages" | "setMessages">;
type Snapshot = { threadId: string; bearer?: string | null; messages: PersistedMessage[]; savedAt: number };
const snapshots = new Map<string, Snapshot>();
let activeScope: string | null = null;
const MAX_AGE = 60_000;
subscribeChatPrivacy(() => {
  for (const [key, snapshot] of snapshots) {
    if (chatPrivacyEpoch(snapshot.threadId, snapshot.bearer) !== undefined) snapshots.delete(key);
  }
});

/** Memory-only presentation cache. Never supplies write permissions or crosses identity scopes. */
export function useChatHistoryPreview(scope: string | null, threadId: string | null, agent: PreviewAgent,
  ready: boolean, setLoading: (value: boolean) => void, bearer?: string | null) {
  if (activeScope !== scope) { snapshots.clear(); activeScope = scope; }
  const key = scope && threadId ? JSON.stringify([scope, threadId]) : null;
  const previewed = React.useRef<Snapshot | null>(null);
  React.useLayoutEffect(() => {
    if (key && (threadId?.startsWith(AIDT_ENTITY_THREAD_PREFIX) || chatPrivacyEpoch(threadId, bearer) !== undefined)) {
      snapshots.delete(key);
      return;
    }
    const snapshot = key ? snapshots.get(key) : undefined;
    if (!ready || !snapshot || Date.now() - snapshot.savedAt > MAX_AGE || agent.messages.length) return;
    agent.setMessages(snapshot.messages.map(({ id, role, content }) => ({ id, role, content })));
    previewed.current = snapshot;
    setLoading(false);
  }, [key, ready, agent, setLoading, threadId, bearer]);
  const remember = React.useCallback((messages: PersistedMessage[]) => {
    if (!key || !threadId || activeScope !== scope) return;
    snapshots.delete(key);
    if (threadId?.startsWith(AIDT_ENTITY_THREAD_PREFIX) || chatPrivacyEpoch(threadId, bearer) !== undefined) return;
    snapshots.set(key, { threadId, bearer, messages, savedAt: Date.now() });
    if (snapshots.size > 12) snapshots.delete(snapshots.keys().next().value!);
  }, [key, scope, threadId, bearer]);
  const discard = React.useCallback(() => {
    if (key) snapshots.delete(key);
    if (previewed.current) {
      const cached = previewed.current.messages;
      agent.setMessages(agent.messages.filter(message => !cached.some(old => old.id === message.id
        && old.role === message.role && old.content === message.content)));
      previewed.current = null;
    }
  }, [key, agent]);
  return { remember, discard };
}
