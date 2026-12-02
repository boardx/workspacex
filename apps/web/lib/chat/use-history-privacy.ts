"use client";
import * as React from "react";
import { listMessages } from "../live-chat";
import { ApiError } from "../api-client";
import { chatPrivacyEpoch, CHAT_PRIVACY_RECHECK, subscribeChatPrivacy } from "./history-privacy";

export function useChatPrivacyEpoch(threadId?: string | null, bearer?: string | null) {
  return React.useSyncExternalStore(subscribeChatPrivacy, () => chatPrivacyEpoch(threadId, bearer), () => undefined);
}

/** A new boundary replaces the whole message/trace surface, including the
 * streaming proxy. Late events can only reach the discarded proxy. */
export function useChatPrivacyBoundary(threadId?: string | null, bearer?: string | null, projectId?: string | null) {
  const epoch = useChatPrivacyEpoch(threadId, bearer);
  const scope = JSON.stringify([threadId, bearer]);
  const [denied, setDenied] = React.useState<string>();
  React.useEffect(() => {
    if (!threadId || !bearer || epoch === undefined) return;
    let active = true;
    let serial = 0;
    const refresh = async () => {
      const attempt = ++serial;
      try {
        await listMessages(threadId, { limit: 1 }, bearer);
        if (active && attempt === serial) setDenied(undefined);
      } catch (error) {
        if (active && attempt === serial && error instanceof ApiError && [401, 403, 404].includes(error.status)) setDenied(scope);
      }
    };
    const recheck = (target?: string) => { if (!target || !projectId || target === projectId) void refresh(); };
    const onEvent = (event: Event) => recheck((event as CustomEvent<string>).detail);
    const onFocus = () => recheck();
    const poll = window.setInterval(() => { if (!document.hidden) recheck(); }, 3000);
    window.addEventListener(CHAT_PRIVACY_RECHECK, onEvent);
    window.addEventListener("focus", onFocus);
    let channel: BroadcastChannel | undefined;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(CHAT_PRIVACY_RECHECK);
        channel.onmessage = event => recheck(event.data);
      }
    } catch { /* Browsers can disable this channel for an embedded origin. */ }
    return () => {
      active = false;
      window.clearInterval(poll);
      window.removeEventListener(CHAT_PRIVACY_RECHECK, onEvent);
      window.removeEventListener("focus", onFocus);
      channel?.close();
    };
  }, [epoch, scope, threadId, bearer, projectId]);
  return { epoch, denied: denied === scope };
}
