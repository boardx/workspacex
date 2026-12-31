import { registerSessionCacheClearer } from "@/lib/session-cache-purge";

// Only server-projected metadata advances a thread's privacy boundary. No message
// body, SDK event or attachment is cached here.
const epochs = new Map<string, number>();
const listeners = new Set<() => void>();
const key = (threadId: string, bearer?: string | null) => JSON.stringify([bearer ?? null, threadId]);

export function clearChatPrivacyEpochs(): void {
  epochs.clear();
}

registerSessionCacheClearer(clearChatPrivacyEpochs);

export function chatPrivacyEpoch(threadId?: string | null, bearer?: string | null) {
  return threadId ? epochs.get(key(threadId, bearer)) : undefined;
}

export function observeChatPrivacy(threadId: string, bearer: string | undefined, epoch: number | undefined) {
  const scope = key(threadId, bearer);
  const previous = epochs.get(scope);
  if (previous !== undefined && (epoch === undefined || epoch < previous))
    throw new Error("对话可见范围已更新，请重新读取。");
  if (epoch !== undefined && epoch !== previous) {
    epochs.set(scope, epoch);
    for (const listener of listeners) listener();
  }
}

export function subscribeChatPrivacy(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const CHAT_PRIVACY_RECHECK = "workspacex-chat-privacy-recheck";
export function requestChatPrivacyRecheck(projectId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CHAT_PRIVACY_RECHECK, { detail: projectId }));
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(CHAT_PRIVACY_RECHECK);
    channel.postMessage(projectId);
    channel.close();
  } catch { /* Local listeners and authorized polling remain available. */ }
}
