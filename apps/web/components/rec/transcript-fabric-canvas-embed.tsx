"use client";

import * as React from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  FolderInput,
  LayoutGrid,
  Maximize2,
  RefreshCw,
} from "lucide-react";
import {
  CanvasStage,
  type CanvasStageHandle,
} from "@/components/canvas/canvas-stage";
import {
  CanvasToolbar,
  ZOOM_MAX,
  ZOOM_MIN,
  type CanvasTool,
} from "@/components/canvas/canvas-toolbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { listChatBoardTargets } from "@/lib/chat-board-targets";
import {
  buildTranscriptFabricMarkdown,
  canMountInteractiveFabricCanvas,
  ensureTranscriptFabricTemplatesRegistered,
} from "@/lib/transcript-fabric-markdown";
import {
  formatTranscriptTimestamp,
  type PersonalTranscriptionSynthesisOutput,
  type TranscriptCanvasTemplateId,
} from "@/lib/transcript-local-synthesis";
import {
  insertTranscriptIntoExistingWhiteboard,
  type LinkedTranscriptBoard,
} from "@/lib/transcript-whiteboard-bridge";

function groupBadgeTone(group: string): "neutral" | "success" | "warning" | "danger" {
  if (group === "decisions" || group === "q_s") return "success";
  if (group === "actions" || group === "q_o") return "warning";
  if (group === "risks" || group === "q_w" || group === "q_t") return "danger";
  return "neutral";
}

export interface TranscriptFabricCanvasEmbedProps {
  readonly isZh: boolean;
  readonly sessionId?: string;
  readonly title: string;
  readonly canvasTemplate: TranscriptCanvasTemplateId;
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly orgId?: string | null;
  readonly userId?: string | null;
  readonly projectId?: string | null;
  readonly creatingCanvas?: boolean;
  readonly linkedBoards?: readonly LinkedTranscriptBoard[];
  readonly onJumpToTimestamp?: (timestampMs: number) => void;
  readonly onCreateStandaloneBoard: (
    templateId: TranscriptCanvasTemplateId,
    fabricMarkdown: string,
  ) => void;
  readonly onBoardLinked?: (board: LinkedTranscriptBoard) => void;
  readonly onNavigate?: (href: string) => void;
}

export function TranscriptFabricCanvasEmbed(props: TranscriptFabricCanvasEmbedProps) {
  const { isZh, canvasTemplate, synthesis, title } = props;
  const stageRef = React.useRef<CanvasStageHandle>(null);
  const fullscreenStageRef = React.useRef<CanvasStageHandle>(null);

  const [canMountFabric, setCanMountFabric] = React.useState(false);
  const [tool, setTool] = React.useState<CanvasTool>("select");
  const [viewMode, setViewMode] = React.useState<"canvas" | "source">("canvas");
  const [zoom, setZoom] = React.useState(1);
  const [fullscreenOpen, setFullscreenOpen] = React.useState(false);
  const [fullscreenZoom, setFullscreenZoom] = React.useState(1);
  const [customEdited, setCustomEdited] = React.useState(false);
  const [resetEpoch, setResetEpoch] = React.useState(0);

  // Insert-into-existing-board dialog state
  const [insertOpen, setInsertOpen] = React.useState(false);
  const [boardsLoading, setBoardsLoading] = React.useState(false);
  const [boardTargets, setBoardTargets] = React.useState<Array<{ id: string; name: string }>>([]);
  const [targetBoardId, setTargetBoardId] = React.useState("");
  const [inserting, setInserting] = React.useState(false);
  const [insertNotice, setInsertNotice] = React.useState<string>("");
  const [insertedBoard, setInsertedBoard] = React.useState<LinkedTranscriptBoard | null>(null);

  React.useEffect(() => {
    ensureTranscriptFabricTemplatesRegistered();
    setCanMountFabric(canMountInteractiveFabricCanvas());
  }, []);

  const generatedBundle = React.useMemo(
    () =>
      buildTranscriptFabricMarkdown({
        templateId: canvasTemplate,
        title,
        synthesis,
        isZh,
      }),
    [canvasTemplate, title, synthesis, isZh],
  );

  const [liveMarkdown, setLiveMarkdown] = React.useState<string>(generatedBundle.markdown);

  React.useEffect(() => {
    setCustomEdited(false);
    setTool("select");
    setLiveMarkdown(generatedBundle.markdown);
  }, [canvasTemplate, generatedBundle.markdown]);

  const handleExportPng = (targetRef: React.RefObject<CanvasStageHandle>) => {
    const pic = targetRef.current?.exportPNG({ multiplier: 2 });
    if (!pic) return;
    const link = document.createElement("a");
    link.href = pic.dataUrl;
    link.download = `workspacex-rec-${canvasTemplate}.png`;
    link.click();
  };

  const canInsertExistingBoard = Boolean(
    props.orgId && props.orgId !== "guest-local-org" && props.userId,
  );

  const openInsertExistingDialog = async () => {
    setInsertNotice("");
    setInsertedBoard(null);
    setBoardTargets([]);
    setTargetBoardId("");
    setInsertOpen(true);
    setBoardsLoading(true);
    try {
      const targets = await listChatBoardTargets(props.projectId ?? undefined);
      setBoardTargets(targets);
      setTargetBoardId(targets[0]?.id ?? "");
    } catch {
      setInsertNotice(
        isZh
          ? "读取组织白板列表失败，可直接点击「新建独立白板协作」。"
          : "Unable to load existing boards. You can create a new board directly.",
      );
    } finally {
      setBoardsLoading(false);
    }
  };

  const handleConfirmInsertExisting = async () => {
    if (!targetBoardId || !props.orgId || !props.userId || inserting) return;
    const chosen = boardTargets.find((b) => b.id === targetBoardId);
    setInserting(true);
    setInsertNotice("");
    try {
      const linked = await insertTranscriptIntoExistingWhiteboard({
        sessionId: props.sessionId ?? "local-session",
        boardId: targetBoardId,
        boardName: chosen?.name ?? title,
        canvas: synthesis.canvas,
        fabricMarkdown: liveMarkdown,
        orgId: props.orgId,
        userId: props.userId,
      });
      setInsertedBoard(linked);
      props.onBoardLinked?.(linked);
      setInsertOpen(false);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "BOARD_ARCHIVED") {
        setInsertNotice(isZh ? "该白板已归档，请选择其他可编辑白板。" : "This board is archived.");
      } else if (code === "BOARD_READ_ONLY") {
        setInsertNotice(isZh ? "你在此白板仅有只读权限，请选择可编辑白板。" : "Read-only permission on selected board.");
      } else {
        setInsertNotice(isZh ? "插入失败，请重试或直接新建独立白板。" : "Insertion failed. Please retry.");
      }
    } finally {
      setInserting(false);
    }
  };

  const stageKey = `${canvasTemplate}:${resetEpoch}`;

  return (
    <div data-testid="rec-fabric-markdown-embed" className="flex flex-col gap-3">
      {/* Header status & action bar (mirrors /chat inline fabric-markdown controls) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-12 font-semibold text-foreground">
            <LayoutGrid aria-hidden className="size-3.5 text-primary" />
            {isZh ? "内嵌交互画布" : "Interactive Fabric Canvas"}
          </span>
          <Badge tone="neutral">
            {isZh ? generatedBundle.engineBadgeZh : generatedBundle.engineBadgeEn}
          </Badge>
          {customEdited && (
            <Badge tone="warning">
              {isZh ? "已本地编辑（插入白板时同步带入）" : "Edited Locally"}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {customEdited && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="rec-fabric-reset"
              onClick={() => {
                setCustomEdited(false);
                setLiveMarkdown(generatedBundle.markdown);
                setResetEpoch((n) => n + 1);
              }}
            >
              <RefreshCw aria-hidden className="size-3" />
              {isZh ? "重置为录音提炼" : "Reset"}
            </Button>
          )}
          {canMountFabric && (
            <>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="rec-fabric-export-png"
                onClick={() => handleExportPng(stageRef)}
              >
                <Download aria-hidden className="size-3.5" />
                {isZh ? "高清 PNG" : "PNG"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="rec-fabric-maximize"
                onClick={() => setFullscreenOpen(true)}
              >
                <Maximize2 aria-hidden className="size-3.5" />
                {isZh ? "全屏编辑" : "Maximize"}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Main @repo/fabric-markdown CanvasStage + CanvasToolbar Container */}
      <div
        data-testid="rec-canvas-visual-preview"
        className="overflow-hidden rounded-lg border border-border bg-card shadow-sm"
      >
        <CanvasToolbar
          tool={tool}
          onToolChange={setTool}
          mode={viewMode}
          onModeChange={setViewMode}
          readOnly={!canMountFabric}
          zoom={zoom}
          onZoomIn={() => setZoom((z) => Math.min(ZOOM_MAX, Number((z + 0.15).toFixed(2))))}
          onZoomOut={() => setZoom((z) => Math.max(ZOOM_MIN, Number((z - 0.15).toFixed(2))))}
          onZoomFit={() => stageRef.current?.fitToContent()}
        />

        {canMountFabric ? (
          <div className="relative">
            <div
              data-testid="rec-fabric-canvas-stage"
              className={viewMode === "source" ? "hidden" : "h-[440px] min-h-[380px] w-full"}
            >
              <CanvasStage
                key={stageKey}
                ref={stageRef}
                readOnly={false}
                tool={tool}
                zoom={zoom}
                onZoomChange={setZoom}
                markdown={liveMarkdown}
                fitOnLoad
                onMarkdownChange={(next) => {
                  setCustomEdited(true);
                  setLiveMarkdown(next);
                }}
              />
            </div>

            {viewMode === "source" && (
              <div className="flex flex-col gap-2 bg-muted/30 p-3">
                <div className="flex items-center justify-between text-11 text-muted-foreground">
                  <span>
                    {isZh
                      ? "fabric-markdown 双向实时源码（修改后切回画布即重绘）"
                      : "Live fabric-markdown source (edits re-render on canvas)"}
                  </span>
                  <span className="font-mono">{`\`\`\`${generatedBundle.fenceLang}`}</span>
                </div>
                <Textarea
                  data-testid="rec-fabric-source-editor"
                  value={liveMarkdown}
                  onChange={(e) => {
                    setCustomEdited(true);
                    setLiveMarkdown(e.target.value);
                  }}
                  className="min-h-[360px] resize-y font-mono text-12 leading-relaxed"
                />
              </div>
            )}
          </div>
        ) : (
          /* Clean non-WebGL / jsdom fallback keeping timestamp jump cards & source editor accessible */
          <div className="p-3">
            {viewMode === "source" ? (
              <Textarea
                data-testid="rec-fabric-source-editor"
                value={liveMarkdown}
                onChange={(e) => {
                  setCustomEdited(true);
                  setLiveMarkdown(e.target.value);
                }}
                className="min-h-[260px] resize-y font-mono text-12 leading-relaxed"
              />
            ) : (
              <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                {synthesis.canvas.nodes.map((node, idx) => (
                  <div
                    key={node.id}
                    className="flex flex-col gap-1 rounded-md border border-border bg-background p-2.5 text-12 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <Badge tone={groupBadgeTone(node.group)}>{node.group}</Badge>
                      {node.timestampMs !== undefined && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => props.onJumpToTimestamp?.(node.timestampMs!)}
                          className="h-5 px-1.5 font-mono text-11"
                        >
                          {formatTranscriptTimestamp(node.timestampMs)}
                        </Button>
                      )}
                    </div>
                    <p className="line-clamp-3 text-foreground">{`#${idx + 1} ${node.label}`}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Canonical raw preview node preserved for screen-readers & deterministic assertions */}
        <pre
          data-testid="canvas-mermaid-preview"
          className="sr-only"
        >
          {liveMarkdown}
        </pre>
      </div>

      {/* Clickable timestamp anchors strip beneath interactive Fabric canvas */}
      {canMountFabric && synthesis.canvas.nodes.some((n) => n.timestampMs !== undefined) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/70 bg-muted/25 px-2.5 py-1.5 text-11">
          <span className="font-medium text-muted-foreground">
            {isZh ? "画布原声锚点回跳：" : "Canvas Audio Anchors:"}
          </span>
          {synthesis.canvas.nodes
            .filter((n) => n.timestampMs !== undefined)
            .slice(0, 6)
            .map((node) => (
              <Button
                key={node.id}
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => props.onJumpToTimestamp?.(node.timestampMs!)}
                className="h-6 px-1.5 font-mono text-11"
              >
                {`${formatTranscriptTimestamp(node.timestampMs!)} ${node.label.slice(0, 12)}${node.label.length > 12 ? "…" : ""}`}
              </Button>
            ))}
        </div>
      )}

      {/* Inserted confirmation banner */}
      {insertedBoard && (
        <div
          role="status"
          data-testid="rec-inserted-board-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-muted/40 px-3 py-2 text-12"
        >
          <span className="text-foreground">
            {isZh
              ? `已将当前画布（${insertedBoard.nodeCount} 个节点）无重叠插入白板「${insertedBoard.title}」`
              : `Inserted ${insertedBoard.nodeCount} canvas items into "${insertedBoard.title}"`}
          </span>
          <Button asChild size="xs" variant="primary">
            <Link href={insertedBoard.url} data-testid="rec-open-inserted-board">
              <ExternalLink aria-hidden className="size-3.5" />
              {isZh ? "打开独立白板协作" : "Open Board"}
            </Link>
          </Button>
        </div>
      )}

      {/* Linked boards history + Standalone Board Collaboration CTAs */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {props.linkedBoards && props.linkedBoards.length > 0 ? (
          <div data-testid="rec-linked-boards" className="flex flex-wrap items-center gap-1.5">
            <span className="text-11 font-medium text-muted-foreground">
              {isZh ? "已关联协作白板：" : "Linked Boards:"}
            </span>
            {props.linkedBoards.map((board) => (
              <Button key={board.boardId} asChild size="xs" variant="outline">
                <Link href={board.url}>
                  <ExternalLink aria-hidden className="size-3" />
                  <span className="max-w-44 truncate">{board.title}</span>
                </Link>
              </Button>
            ))}
          </div>
        ) : (
          <span className="text-11 text-muted-foreground">
            {isZh
              ? "可先在上方画布内直接增改便签/节点，需要多人实时协作时一键送入独立白板。"
              : "Edit stickies or nodes inline above, then insert into a standalone Board for multiplayer collaboration."}
          </span>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canInsertExistingBoard && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="rec-insert-existing-board"
              onClick={() => void openInsertExistingDialog()}
            >
              <FolderInput aria-hidden className="size-4" />
              {isZh ? "插入已有白板…" : "Insert into Board…"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="primary"
            data-testid="rec-create-whiteboard"
            disabled={Boolean(props.creatingCanvas)}
            onClick={() => props.onCreateStandaloneBoard(canvasTemplate, liveMarkdown)}
          >
            <LayoutGrid aria-hidden className="size-4" />
            {props.creatingCanvas
              ? isZh ? "正在创建独立白板…" : "Creating Board…"
              : isZh ? "新建独立白板协作" : "New Collaborative Board"}
          </Button>
        </div>
      </div>

      {/* Fullscreen Maximize Interactive Fabric-Markdown Modal */}
      <Dialog open={fullscreenOpen} onOpenChange={setFullscreenOpen}>
        <DialogContent
          closeTestId="rec-fabric-fullscreen-close"
          className="max-h-[92vh] w-[calc(100%-2rem)] max-w-6xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div>
              <DialogTitle>
                {isZh ? `${title} · 可视化画布全屏精修` : `${title} · Fullscreen Canvas Studio`}
              </DialogTitle>
              <DialogDescription>
                {isZh
                  ? "双击便签或节点可内联改字，拖拽调整布局；完成后可导出高清 PNG 或一键送入独立白板多人协作。"
                  : "Double-click to edit labels inline, drag to arrange, export HD PNG, or send to a standalone Board."}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleExportPng(fullscreenStageRef)}
              >
                <Download aria-hidden className="size-3.5" />
                {isZh ? "导出高清 PNG" : "Export PNG"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={Boolean(props.creatingCanvas)}
                onClick={() => {
                  setFullscreenOpen(false);
                  props.onCreateStandaloneBoard(canvasTemplate, liveMarkdown);
                }}
              >
                <LayoutGrid aria-hidden className="size-3.5" />
                {isZh ? "送入独立白板协作" : "Open in Standalone Board"}
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <CanvasToolbar
              tool={tool}
              onToolChange={setTool}
              mode={viewMode}
              onModeChange={setViewMode}
              readOnly={false}
              zoom={fullscreenZoom}
              onZoomIn={() =>
                setFullscreenZoom((z) => Math.min(ZOOM_MAX, Number((z + 0.15).toFixed(2))))
              }
              onZoomOut={() =>
                setFullscreenZoom((z) => Math.max(ZOOM_MIN, Number((z - 0.15).toFixed(2))))
              }
              onZoomFit={() => fullscreenStageRef.current?.fitToContent()}
            />
            {canMountFabric && fullscreenOpen && (
              <div className={viewMode === "source" ? "hidden" : "h-[68vh] min-h-[480px] w-full"}>
                <CanvasStage
                  key={`fs:${stageKey}`}
                  ref={fullscreenStageRef}
                  readOnly={false}
                  tool={tool}
                  zoom={fullscreenZoom}
                  onZoomChange={setFullscreenZoom}
                  markdown={liveMarkdown}
                  fitOnLoad
                  onMarkdownChange={(next) => {
                    setCustomEdited(true);
                    setLiveMarkdown(next);
                  }}
                />
              </div>
            )}
            {viewMode === "source" && (
              <div className="p-3">
                <Textarea
                  value={liveMarkdown}
                  onChange={(e) => {
                    setCustomEdited(true);
                    setLiveMarkdown(e.target.value);
                  }}
                  className="min-h-[56vh] font-mono text-12 leading-relaxed"
                />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Insert into Existing Board Dialog (parallels ChatDiagramBoardHandoff) */}
      <Dialog open={insertOpen} onOpenChange={setInsertOpen}>
        <DialogContent closeTestId="rec-insert-board-close" className="sm:max-w-lg">
          <DialogTitle>
            {isZh ? "插入到已有独立白板协作" : "Insert into Existing Collaborative Board"}
          </DialogTitle>
          <DialogDescription>
            {isZh
              ? "自动计算与目标白板现有内容的无重叠安全落点，保留你在上方画布中的全部编辑。"
              : "Automatically computes a non-overlapping placement offset on the selected Board."}
          </DialogDescription>

          {boardsLoading ? (
            <div className="h-20 motion-safe:animate-pulse rounded-lg bg-muted" />
          ) : boardTargets.length > 0 ? (
            <Select
              aria-label={isZh ? "目标协作白板" : "Target Board"}
              data-testid="rec-target-board-select"
              disabled={inserting}
              value={targetBoardId}
              onValueChange={(val) => {
                setTargetBoardId(val);
                setInsertNotice("");
              }}
              options={boardTargets.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : !insertNotice ? (
            <p className="rounded-md border border-dashed border-border bg-muted/30 p-3 text-12 text-muted-foreground">
              {isZh
                ? "当前空间暂无已有白板。你可以直接点击下方「改为新建独立白板」立即开启多人协作。"
                : "No existing boards found in this workspace yet. Create a new standalone Board instead."}
            </p>
          ) : null}

          {insertNotice ? (
            <p role="alert" className="text-12 text-destructive">
              {insertNotice}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={inserting}
              onClick={() => setInsertOpen(false)}
            >
              {isZh ? "取消" : "Cancel"}
            </Button>
            {boardTargets.length === 0 ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setInsertOpen(false);
                  props.onCreateStandaloneBoard(canvasTemplate, liveMarkdown);
                }}
              >
                {isZh ? "改为新建独立白板" : "Create New Board"}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                data-testid="rec-confirm-insert-existing-board"
                disabled={!targetBoardId || inserting || boardsLoading}
                onClick={() => void handleConfirmInsertExisting()}
              >
                {inserting
                  ? isZh ? "插入中…" : "Inserting…"
                  : isZh ? "确认无重叠插入" : "Confirm Insert"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
