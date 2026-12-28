"use client";

import * as React from "react";
import { CHAT_OVERVIEW_WIDTH } from "@/lib/chat-workbench/panel-width";

/** Preview can borrow the sidebar's space without overwriting the user's saved layout. */
export function useChatSessionPane(layoutRef: React.RefObject<HTMLElement>, enabled: boolean) {
  const [width, setInspectorWidth] = React.useState(0);
  const [available, setAvailable] = React.useState<number>();
  const [collapsed, setCollapsed] = React.useState(false);
  const [closeRequest, requestClose] = React.useReducer((n: number) => n + 1, 0);
  // Base breakpoints on the space left by the global app rail. Dragging the
  // divider must not toggle the list or move the divider out from under the pointer.
  const overviewPage = enabled && available !== undefined &&
    available < Math.max(768, CHAT_OVERVIEW_WIDTH.centerMin + CHAT_OVERVIEW_WIDTH.min);
  const compact = enabled && width > 0 && available !== undefined && available < 1100;
  React.useEffect(() => {
    if (!enabled) return;
    try {
      setCollapsed(window.localStorage.getItem("chat.sessionListCollapsed") === "1");
    } catch { /* Browser storage is optional. */ }
    const container = layoutRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setAvailable(entry.contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [enabled, layoutRef]);
  const updateSessionListCollapsed = React.useCallback((next: boolean) => {
    if (!next && compact) requestClose();
    setCollapsed(next);
    try { window.localStorage.setItem("chat.sessionListCollapsed", next ? "1" : "0"); } catch { /* Browser storage is optional. */ }
  }, [compact]);
  return {
    sessionListCollapsed: collapsed || compact,
    closeRequest,
    requestClose,
    updateSessionListCollapsed,
    overviewPage,
    setInspectorWidth,
  };
}
