import { createContext, useRef, useState } from "react";
import type { ReportReference } from "@/lib/research-report-document";
import type { PaperView } from "./research-paper";

type Jump = (reference: ReportReference, anchor: HTMLAnchorElement) => boolean;

export const CitationNavigation = createContext<Jump | null>(null);

// Keep the original URL on each anchor for copy, modified clicks and the
// standalone reader. Only intercept citations present in the public workspace.
export function useCitationNavigation(setView: (view: PaperView) => void) {
  const origin = useRef("");
  const [selected, setSelected] = useState<ReportReference | null>(null);

  function open(reference: ReportReference, anchor: HTMLAnchorElement) {
    origin.current = anchor.id;
    setSelected(reference);
    setView("sources");
    return true;
  }

  function close() {
    setSelected(null);
    setView("output");
    const id = origin.current;
    requestAnimationFrame(() => {
      // Markdown can recreate its link nodes during a panel change.
      const anchor = document.getElementById(id);
      if (anchor?.isConnected && !anchor.closest("[hidden]")) anchor.focus({ preventScroll: true });
    });
  }

  return { selected, open, close, clear: () => setSelected(null) };
}
