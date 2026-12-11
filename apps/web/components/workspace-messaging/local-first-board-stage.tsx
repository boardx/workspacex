"use client";

import * as React from "react";
import { Download, HardDrive, LayoutTemplate, MousePointer2, Plus, Scan, StickyNote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BoardFabricSurface,
  type BoardPreviewTool,
  type PreviewBoardObject,
} from "@/components/whiteboard/fabric-preview/board-fabric-surface";
import { BOARD_SCENARIO_TEMPLATES, type LocalSyncState } from "@/lib/workspace-messaging/local-first-store";

const noop = () => {};

/**
 * Local-First Embedded Board Stage inside any Messaging Room:
 * - Works 100% offline/locally in Desktop & Web (IndexedDB persisted)
 * - Syncs in real time via Yjs Y.Map when online
 * - Supports Steelcase 4-Scenario Starter Templates (经营 / 创新 / 项目管理 / 运营)
 */
export function LocalFirstBoardStage({
  roomName,
  objects,
  syncState,
  onObjectsChange,
}: {
  roomName: string;
  objects: readonly PreviewBoardObject[];
  syncState: LocalSyncState;
  onObjectsChange: (next: readonly PreviewBoardObject[]) => void;
}) {
  const [tool, setTool] = React.useState<BoardPreviewTool>("select");
  const [zoom, setZoom] = React.useState(1);
  const [fitSignal, setFitSignal] = React.useState(0);
  const [quickStickyText, setQuickStickyText] = React.useState("");

  const addQuickSticky = (e: React.FormEvent) => {
    e.preventDefault();
    const label = quickStickyText.trim();
    if (!label) return;
    const nextY = Math.max(80, ...objects.map((o) => o.y + o.height)) + 24;
    const fills = ["#F8D76E", "#BBDDF8", "#CDEBD7", "#D9CDF7"] as const;
    const fill = fills[objects.length % fills.length]!;
    onObjectsChange([
      ...objects,
      {
        id: crypto.randomUUID(),
        kind: "sticky",
        label,
        x: 80 + (objects.length % 3) * 220,
        y: Math.min(nextY, 420),
        width: 200,
        height: 140,
        fill,
      },
    ]);
    setQuickStickyText("");
    setFitSignal((v) => v + 1);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ roomName, exportedAt: new Date().toISOString(), objects }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${roomName.replace(/\s+/g, "-")}-board.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <section className="flex h-full min-h-0 flex-1 flex-col bg-background" data-testid="local-first-board-stage">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-panel px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
            <HardDrive className="h-3 w-3" aria-hidden />
            {syncState === "local_only"
              ? "Local-First 本地白板（离线可用）"
              : syncState === "synced"
                ? "Local-First + Yjs 实时已同步"
                : "本地已保存 · 等待云端同步"}
          </span>

          <div className="mx-1 h-4 w-px bg-border" />
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <LayoutTemplate className="h-3 w-3" aria-hidden />场景模板：
          </span>
          {(Object.keys(BOARD_SCENARIO_TEMPLATES) as (keyof typeof BOARD_SCENARIO_TEMPLATES)[]).map((key) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[11px]"
              onClick={() => {
                onObjectsChange([...BOARD_SCENARIO_TEMPLATES[key].objects]);
                setFitSignal((v) => v + 1);
              }}
            >
              {BOARD_SCENARIO_TEMPLATES[key].label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <form onSubmit={addQuickSticky} className="flex items-center gap-1">
            <Input
              value={quickStickyText}
              onChange={(e) => setQuickStickyText(e.target.value)}
              placeholder="快速添加便签…"
              className="h-7 w-40 text-xs"
            />
            <Button type="submit" size="sm" className="h-7 gap-1 px-2 text-xs" disabled={!quickStickyText.trim()}>
              <Plus className="h-3 w-3" />便签
            </Button>
          </form>
          <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="导出本地白板 JSON" aria-label="导出本地白板 JSON" onClick={exportJson}>
            <Download className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="relative min-h-72 flex-1 overflow-hidden bg-muted/30">
        <BoardFabricSurface
          tool={tool}
          initialObjects={objects}
          externalObjects={objects}
          zoom={zoom}
          fitSignal={fitSignal}
          selectionRequest={null}
          onZoomChange={setZoom}
          onSelectionChange={noop}
          onObjectsChange={onObjectsChange}
        />
        <div className="absolute left-3 top-3 flex gap-1 rounded-xl border border-border bg-card/95 p-1 shadow-sm backdrop-blur">
          <Button type="button" size="icon" variant={tool === "select" ? "secondary" : "ghost"} className="h-7 w-7" aria-label="选择工具" onClick={() => setTool("select")}>
            <MousePointer2 className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant={tool === "sticky" ? "secondary" : "ghost"} className="h-7 w-7" aria-label="放置便签" onClick={() => setTool("sticky")}>
            <StickyNote className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label="适应视图" onClick={() => setFitSignal((v) => v + 1)}>
            <Scan className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </section>
  );
}
