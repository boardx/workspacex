"use client";

import * as React from "react";

/** Preview can borrow the sidebar's space without overwriting the user's saved layout. */
export function useChatSessionPane(layoutRef: React.RefObject<HTMLElement>, enabled: boolean) {
  const [width, setInspectorWidth] = React.useState(0);
  const [narrow, setNarrow] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [override, setOverride] = React.useState(false);
  const compact = enabled && (width >= 480 || (width > 0 && narrow));
  React.useEffect(() => {
    if (!enabled) return;
    try {
      setCollapsed(window.localStorage.getItem("chat.sessionListCollapsed") === "1");
    } catch { /* Browser storage is optional. */ }
    const container = layoutRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < 1300);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [enabled, layoutRef]);
  React.useEffect(() => { setOverride(false); }, [compact]);
  const updateSessionListCollapsed = React.useCallback((next: boolean) => {
    setOverride(compact && !next);
    setCollapsed(next);
    try { window.localStorage.setItem("chat.sessionListCollapsed", next ? "1" : "0"); } catch { /* Browser storage is optional. */ }
  }, [compact]);
  return {
    sessionListCollapsed: collapsed || (compact && !override),
    updateSessionListCollapsed,
    setInspectorWidth,
  };
}
