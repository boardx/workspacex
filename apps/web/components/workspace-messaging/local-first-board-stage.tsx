"use client";

import * as React from "react";
import { Download, FileCode2, HardDrive, LayoutTemplate, MousePointer2, Plus, Redo2, Scan, StickyNote, Undo2 } from "lucide-react";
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
  const [undoStack, setUndoStack] = React.useState<readonly (readonly PreviewBoardObject[])[]>([]);
  const [redoStack, setRedoStack] = React.useState<readonly (readonly PreviewBoardObject[])[]>([]);

  const commitObjects = React.useCallback(
    (next: readonly PreviewBoardObject[]) => {
      setUndoStack((prev) => [...prev.slice(-29), objects]);
      setRedoStack([]);
      onObjectsChange(next);
    },
    [objects, onObjectsChange],
  );

  const handleUndo = React.useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1]!;
      setRedoStack((r) => [...r.slice(-29), objects]);
      onObjectsChange(previous);
      return prev.slice(0, -1);
    });
  }, [objects, onObjectsChange]);

  const handleRedo = React.useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1]!;
      setUndoStack((u) => [...u.slice(-29), objects]);
      onObjectsChange(next);
      return prev.slice(0, -1);
    });
  }, [objects, onObjectsChange]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  const addQuickSticky = (e: React.FormEvent) => {
    e.preventDefault();
    const label = quickStickyText.trim();
    if (!label) return;
    const idx = objects.length;
    const fills = ["#F8D76E", "#BBDDF8", "#CDEBD7", "#D9CDF7"] as const;
    const fill = fills[idx % fills.length]!;
    commitObjects([
      ...objects,
      {
        id: crypto.randomUUID(),
        kind: "sticky",
        label,
        x: 80 + (idx % 4) * 220,
        y: 80 + Math.floor(idx / 4) * 168,
        width: 200,
        height: 140,
        fill,
      },
    ]);
    setQuickStickyText("");
  };

  const exportMermaid = () => {
    const lines = ["flowchart TD"];
    objects.forEach((o, i) => {
      const safe = (o.label || `Item ${i + 1}`).replace(/"/g, "'").replace(/\r?\n/g, " ");
      lines.push(`  N${i + 1}["${safe}"]`);
    });
    const blob = new Blob([`${lines.join("\n")}\n`], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${roomName.replace(/\s+/g, "-")}-board.mmd`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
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
              ? "已离线保存（本机可用）"
              : syncState === "synced"
                ? "已离线保存 · 实时同步中"
                : "本机已保存 · 等待同步"}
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
                if (objects.length > 0 && typeof window !== "undefined" && !window.confirm(`套用「${BOARD_SCENARIO_TEMPLATES[key].label}」模板将替换当前白板内容（可按 Ctrl/Cmd+Z 撤销），确定继续吗？`)) {
                  return;
                }
                commitObjects([...BOARD_SCENARIO_TEMPLATES[key].objects]);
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
          <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="导出 Mermaid 流程图" aria-label="导出 Mermaid 流程图" onClick={exportMermaid}>
            <FileCode2 className="h-3.5 w-3.5" />
          </Button>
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
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label="撤销" title="撤销 (Ctrl/Cmd+Z)" disabled={undoStack.length === 0} onClick={handleUndo}>
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label="重做" title="重做 (Ctrl/Cmd+Shift+Z)" disabled={redoStack.length === 0} onClick={handleRedo}>
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label="适应视图" onClick={() => setFitSignal((v) => v + 1)}>
            <Scan className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </section>
  );
}
