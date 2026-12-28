"use client";

import * as React from "react";

/** The full chat route has two extra destinations for its panel. Embedded chats remain self-contained. */
export const ChatEntryContext = React.createContext<{
  sidebar: HTMLDivElement | null;
  title: HTMLDivElement | null;
  showConversation: () => void;
} | null>(null);

export function useChatEntryLayout() {
  return React.useContext(ChatEntryContext);
}
