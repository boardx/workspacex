"use client";

import * as React from "react";

/** The full chat route has two extra destinations for its panel. Embedded chats remain self-contained. */
export const ChatEntryContext = React.createContext<{
  sidebar: HTMLDivElement | null;
  noConversations?: boolean;
  title: HTMLDivElement | null;
  showConversation: () => void;
} | null>(null);

export function useChatEntryLayout() {
  return React.useContext(ChatEntryContext);
}

/** Keep space for reviewing a long draft when the centered greeting is hidden. */
export function expandedChatDraft(text: string) {
  return text.includes("\n") || text.length > 90;
}
