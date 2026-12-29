import type { MouseEvent } from "react";

export const OPEN_CHAT_DRAFT = "workspacex:open-chat-draft";

// The mounted personal Chat owns both the selection and its pending router
// fallback. Other pages, modified clicks and new tabs keep normal Link semantics.
export function openChatDraft(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
    event.shiftKey || event.altKey || event.currentTarget.target === "_blank") return;
  if (!window.dispatchEvent(new Event(OPEN_CHAT_DRAFT, { cancelable: true }))) event.preventDefault();
}
