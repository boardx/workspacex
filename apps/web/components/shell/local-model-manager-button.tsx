"use client";

import * as React from "react";
import { SlidersHorizontal } from "lucide-react";

function desktopBridge() {
  return (window as Window & {
    workspaceXDesktop?: { openLocalModels?: () => Promise<boolean> };
  }).workspaceXDesktop;
}

export function LocalModelManagerButton(): React.ReactElement | null {
  const [available, setAvailable] = React.useState(false);
  const [unavailable, setUnavailable] = React.useState(false);
  React.useEffect(() => setAvailable(typeof desktopBridge()?.openLocalModels === "function"), []);
  if (!available) return null;

  async function open(): Promise<void> {
    try {
      setUnavailable(!await desktopBridge()?.openLocalModels?.());
    } catch {
      setUnavailable(true);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => void open()}
        className="inline-flex items-center gap-1.5 rounded-control border border-ai-tint-foreground/30 px-2 py-1 text-11 font-semibold transition-colors hover:bg-ai-tint-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
        本机模型
      </button>
      {unavailable ? <span role="status" className="text-11">暂时无法打开模型管理，请从「本机」菜单重试。</span> : null}
    </span>
  );
}
