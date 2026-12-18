"use client";

import * as React from "react";
import {
  AlertTriangle,
  Download,
  LayoutGrid,
  List,
  Maximize2,
  Pause,
  Play,
  Plus,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  A1_NOTE_DEFAULT_HEIGHT,
  A1_NOTE_DEFAULT_WIDTH,
  A1_PAPER_CENTER_X,
  A1_PAPER_CENTER_Y,
  A1_PAPER_HEIGHT_MM,
  A1_PAPER_UNITS_HEIGHT,
  A1_PAPER_UNITS_WIDTH,
  A1_PAPER_WIDTH_MM,
  A1_ZOOM_MAX,
  A1_ZOOM_MIN,
  BOARD_EDGE_KIND_SPECS,
  BOARD_NOTE_TYPE_SPECS,
  BoardEdgeKind,
  BoardNoteKind,
  BoardNoteVisibility,
  canResolveBlockingObjection,
  clampA1Zoom,
  computeA1BaseScale,
  paperToScreen,
  resolveBilingualText,
  screenToPaper,
  type BlockingObjection,
  type BoardEdge,
  type BoardNote,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import {
  WORKSHOP_CARDS_BY_ID,
  WORKSHOP_FACILITATOR_CARDS,
  type WorkshopCardId,
} from "@repo/contracts/project-brain-packs";
import type { BrainActorContext, PickedCoCreationNote } from "@/lib/live-project-brain";
import { downloadA1LandscapePdf } from "./a1-pdf-exporter";
import { A1StickyNoteCard } from "./a1-sticky-note-card";
import { BRAIN_THEME } from "./brain-theme";

export interface A1CanvasStageProps {
  readonly snapshot: ProjectBrainReadModel;
  readonly asOfSeq: number;
  readonly isEn: boolean;
  readonly actor: BrainActorContext;
  readonly pickedNotes: readonly PickedCoCreationNote[];
  readonly workshopCardId: "NONE" | WorkshopCardId;
  readonly forceListView?: boolean;
  readonly onWorkshopCardChange: (next: "NONE" | WorkshopCardId) => void;
  readonly onFocusBrainQa: () => void;
  readonly onCreateNote: (input: {
    kind: BoardNoteKind;
    visibility: BoardNoteVisibility;
    title: string;
    body: string;
    x: number;
    y: number;
  }) => void;
  readonly onUpdateNoteText: (noteId: string, expectedRev: number, title: string, body: string) => void;
  readonly onMoveNote: (noteId: string, expectedRev: number, x: number, y: number) => void;
  readonly onVoteToggle: (noteId: string) => void;
  readonly onPickToggle: (note: BoardNote) => void;
  readonly onCreateEdge: (kind: BoardEdgeKind, fromNoteId: string, toNoteId: string) => void;
  readonly onRaiseObjection: (note: BoardNote, reason: string) => void;
  readonly onRespondObjection: (objectionId: string, response: string) => void;
  readonly onResolveObjection: (objectionId: string, summary: string) => void;
  readonly onQuoteHistoricalNote: (note: BoardNote) => void;
  readonly onPdfExported?: (bytes: Uint8Array) => void;
}

export function A1CanvasStage({
  snapshot,
  asOfSeq,
  isEn,
  actor,
  pickedNotes,
  workshopCardId,
  forceListView,
  onWorkshopCardChange,
  onFocusBrainQa,
  onCreateNote,
  onUpdateNoteText,
  onMoveNote,
  onVoteToggle,
  onPickToggle,
  onCreateEdge,
  onRaiseObjection,
  onRespondObjection,
  onResolveObjection,
  onQuoteHistoricalNote,
  onPdfExported,
}: A1CanvasStageProps) {
  const readOnly = asOfSeq < snapshot.latestSeq;

  const [viewportSize, setViewportSize] = React.useState<{ width: number; height: number }>({
    width: 1120,
    height: 760,
  });
  const [narrowViewport, setNarrowViewport] = React.useState(false);
  const [manualListMode, setManualListMode] = React.useState(false);
  const [zoom, setZoom] = React.useState(0.92);
  const [pan, setPan] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [motionPaused, setMotionPaused] = React.useState(false);

  const [newKind, setNewKind] = React.useState<BoardNoteKind>("fact");
  const [newVisibility, setNewVisibility] = React.useState<BoardNoteVisibility>("joint_room");
  const [newTitle, setNewTitle] = React.useState("");
  const [edgeKind, setEdgeKind] = React.useState<BoardEdgeKind>("conflict");
  const [linkingFromNoteId, setLinkingFromNoteId] = React.useState<string | null>(null);
  const [newNoteComposing, setNewNoteComposing] = React.useState(false);
  const [pdfExportedNotice, setPdfExportedNotice] = React.useState(false);

  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const panDragRef = React.useRef<{ startX: number; startY: number; originPanX: number; originPanY: number } | null>(
    null,
  );

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    if (mq?.matches) {
      setMotionPaused(true);
    }
    const checkWidth = () => {
      setNarrowViewport(window.innerWidth < 960);
      if (stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        if (rect.width > 100 && rect.height > 100) {
          setViewportSize({ width: rect.width, height: rect.height });
        }
      }
    };
    checkWidth();
    window.addEventListener("resize", checkWidth);
    return () => window.removeEventListener("resize", checkWidth);
  }, []);

  const isListMode = Boolean(forceListView || manualListMode || narrowViewport);

  const visibleNotes = React.useMemo(
    () => snapshot.notes.filter((n) => n.archivedAt === null),
    [snapshot.notes],
  );

  const noteById = React.useMemo(() => {
    const map = new Map<string, BoardNote>();
    for (const n of visibleNotes) map.set(n.id, n);
    return map;
  }, [visibleNotes]);

  const pickedIdSet = React.useMemo(
    () => new Set(pickedNotes.map((p) => p.noteId)),
    [pickedNotes],
  );

  const votedNoteIds = React.useMemo(() => {
    const set = new Set<string>();
    for (const v of snapshot.votes) {
      if (v.userId === actor.userId) set.add(v.noteId);
    }
    return set;
  }, [snapshot.votes, actor.userId]);

  const activeObjections = React.useMemo(
    () => snapshot.blockingObjections.filter((o) => o.status !== "resolved"),
    [snapshot.blockingObjections],
  );

  const baseScale = computeA1BaseScale(viewportSize.width, viewportSize.height);
  const effectiveScale = baseScale * zoom;
  const topLeftScreen = paperToScreen(
    { x: 0, y: 0 },
    {
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      zoom,
      panX: pan.x,
      panY: pan.y,
    },
  );

  const activeWorkshopCard =
    workshopCardId !== "NONE" && workshopCardId in WORKSHOP_CARDS_BY_ID
      ? WORKSHOP_CARDS_BY_ID[workshopCardId]
      : null;

  const isHighDensity = visibleNotes.length > 120;

  function handleQuickAddNote() {
    if (readOnly) return;
    const spec = BOARD_NOTE_TYPE_SPECS[newKind];
    const title =
      newTitle.trim() ||
      (isEn
        ? `New ${spec.label.en} Note #${visibleNotes.length + 1}`
        : `新建${spec.label.zh}便签 #${visibleNotes.length + 1}`);
    const centerPaper = screenToPaper(
      { x: viewportSize.width / 2, y: viewportSize.height / 2 },
      { viewportWidth: viewportSize.width, viewportHeight: viewportSize.height, zoom, panX: pan.x, panY: pan.y },
    );
    const offset = (visibleNotes.length % 6) * 28;
    const x = Math.max(40, Math.min(A1_PAPER_UNITS_WIDTH - A1_NOTE_DEFAULT_WIDTH - 40, Math.round(centerPaper.x - 140 + offset)));
    const y = Math.max(40, Math.min(A1_PAPER_UNITS_HEIGHT - A1_NOTE_DEFAULT_HEIGHT - 40, Math.round(centerPaper.y - 110 + offset)));
    onCreateNote({
      kind: newKind,
      visibility: newVisibility,
      title,
      body: title,
      x,
      y,
    });
    setNewTitle("");
  }

  function handleSelectNoteForEdge(targetNoteId: string) {
    if (readOnly) return;
    if (!linkingFromNoteId) {
      setLinkingFromNoteId(targetNoteId);
      return;
    }
    if (linkingFromNoteId === targetNoteId) {
      setLinkingFromNoteId(null);
      return;
    }
    onCreateEdge(edgeKind, linkingFromNoteId, targetNoteId);
    setLinkingFromNoteId(null);
  }

  function handleExportPdf() {
    const bytes = downloadA1LandscapePdf(snapshot, {
      locale: isEn ? "en" : "zh-CN",
      workshopCardId,
    });
    setPdfExportedNotice(true);
    window.setTimeout(() => setPdfExportedNotice(false), 2400);
    onPdfExported?.(bytes);
  }

  function handleStageWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (isListMode) return;
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setZoom((z) => Number(clampA1Zoom(z * factor).toFixed(2)));
  }

  function handleBackdropPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originPanX: pan.x,
      originPanY: pan.y,
    };
  }

  function handleBackdropPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!panDragRef.current) return;
    setPan({
      x: panDragRef.current.originPanX + (e.clientX - panDragRef.current.startX),
      y: panDragRef.current.originPanY + (e.clientY - panDragRef.current.startY),
    });
  }

  function handleBackdropPointerUp() {
    panDragRef.current = null;
  }

  return (
    <div
      style={{ backgroundColor: BRAIN_THEME.canvasNavy, color: BRAIN_THEME.textPrimary }}
      className="flex min-h-0 flex-1 flex-col overflow-x-hidden"
      data-testid="project-brain-a1-stage-root"
    >
      {/* Canvas Control Toolbar */}
      <div
        style={{ backgroundColor: BRAIN_THEME.toolbarNavy, borderColor: "rgba(120, 241, 220, 0.18)" }}
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-11"
        data-testid="a1-canvas-toolbar"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            style={{ backgroundColor: "rgba(120, 241, 220, 0.14)", color: BRAIN_THEME.cyan }}
            className="rounded-sm px-2 py-0.5 font-mono text-10 font-semibold"
          >
            ISO A1 {A1_PAPER_WIDTH_MM}×{A1_PAPER_HEIGHT_MM}mm ({A1_PAPER_UNITS_WIDTH}×{A1_PAPER_UNITS_HEIGHT}u)
          </span>

          <select
            aria-label={isEn ? "Workshop Facilitator Card A..G" : "工作坊引导卡模板 A..G"}
            data-testid="a1-workshop-card-select"
            value={workshopCardId}
            onChange={(e) => onWorkshopCardChange(e.target.value as "NONE" | WorkshopCardId)}
            style={{ backgroundColor: "#11172A", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
            className="h-7 rounded-control border px-2 text-11"
          >
            <option value="NONE">{isEn ? "Overlay: None (Blank A1)" : "画布分区：无（空白 A1）"}</option>
            {WORKSHOP_FACILITATOR_CARDS.map((card) => (
              <option key={card.cardId} value={card.cardId}>
                Card {card.cardId} · {isEn ? card.title.en : card.title.zh} ({card.durationMinutes}m)
              </option>
            ))}
          </select>

          <select
            aria-label={isEn ? "New sticky note type" : "新建便签类型"}
            data-testid="a1-new-note-kind"
            disabled={readOnly}
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as BoardNoteKind)}
            style={{ backgroundColor: "#11172A", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
            className="h-7 rounded-control border px-2 text-11"
          >
            {BoardNoteKind.options.map((k) => (
              <option key={k} value={k}>
                {resolveBilingualText(BOARD_NOTE_TYPE_SPECS[k].label, isEn ? "en" : "zh-CN")}
              </option>
            ))}
          </select>

          <select
            aria-label={isEn ? "New sticky note boundary" : "新建便签可见边界"}
            data-testid="a1-new-note-visibility"
            disabled={readOnly}
            value={newVisibility}
            onChange={(e) => setNewVisibility(e.target.value as BoardNoteVisibility)}
            style={{ backgroundColor: "#11172A", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
            className="h-7 rounded-control border px-2 text-11"
          >
            <option value="private_draft">{isEn ? "Internal Draft" : "内部草稿 (internal_draft)"}</option>
            <option value="joint_room">{isEn ? "Project Shared" : "联合共享 (project_shared)"}</option>
            <option value="client_ops">{isEn ? "Client Deliverable" : "客户交付 (client_deliverable)"}</option>
          </select>

          <input
            type="text"
            disabled={readOnly}
            value={newTitle}
            placeholder={isEn ? "Type note & Enter..." : "输入便签内容按回车上墙..."}
            data-testid="a1-new-note-input"
            onChange={(e) => setNewTitle(e.target.value)}
            onCompositionStart={() => setNewNoteComposing(true)}
            onCompositionEnd={() => setNewNoteComposing(false)}
            onKeyDown={(e) => {
              if (newNoteComposing || (e.nativeEvent as KeyboardEvent).isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                handleQuickAddNote();
              }
            }}
            style={{ backgroundColor: "#11172A", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
            className="h-7 w-44 rounded-control border px-2 text-11"
          />

          <button
            type="button"
            disabled={readOnly}
            data-testid="a1-add-note-btn"
            onClick={handleQuickAddNote}
            style={{ backgroundColor: "#78F1DC", color: "#090D1B" }}
            className="inline-flex h-7 items-center gap-1 rounded-control px-2.5 text-11 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
          >
            <Plus aria-hidden className="h-3.5 w-3.5" />
            <span>{isEn ? "Add Sticky" : "贴上墙"}</span>
          </button>

          <select
            aria-label={isEn ? "Edge kind" : "连线类型"}
            data-testid="a1-edge-kind-select"
            disabled={readOnly}
            value={edgeKind}
            onChange={(e) => setEdgeKind(e.target.value as BoardEdgeKind)}
            style={{ backgroundColor: "#11172A", color: "#F8FAFC", borderColor: "rgba(148,163,184,0.3)" }}
            className="h-7 rounded-control border px-2 text-11"
          >
            {BoardEdgeKind.options.map((ek) => (
              <option key={ek} value={ek}>
                {resolveBilingualText(BOARD_EDGE_KIND_SPECS[ek].label, isEn ? "en" : "zh-CN")}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="a1-zoom-out-btn"
            aria-label={isEn ? "Zoom out" : "缩小"}
            onClick={() => setZoom((z) => Number(clampA1Zoom(z - 0.15).toFixed(2)))}
            style={{ backgroundColor: "#11172A", color: "#E2E8F0" }}
            className="inline-flex h-7 items-center rounded-control px-2 transition-colors"
          >
            <ZoomOut aria-hidden className="h-3.5 w-3.5" />
          </button>
          <span data-testid="a1-zoom-readout" className="min-w-12 text-center font-mono text-11">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            data-testid="a1-zoom-in-btn"
            aria-label={isEn ? "Zoom in" : "放大"}
            onClick={() => setZoom((z) => Number(clampA1Zoom(z + 0.15).toFixed(2)))}
            style={{ backgroundColor: "#11172A", color: "#E2E8F0" }}
            className="inline-flex h-7 items-center rounded-control px-2 transition-colors"
          >
            <ZoomIn aria-hidden className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="a1-fit-screen-btn"
            onClick={() => {
              setZoom(0.92);
              setPan({ x: 0, y: 0 });
            }}
            style={{ backgroundColor: "#11172A", color: "#E2E8F0" }}
            className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-11 transition-colors"
          >
            <Maximize2 aria-hidden className="h-3 w-3" />
            <span>{isEn ? "Fit A1" : "适配全纸"}</span>
          </button>

          <button
            type="button"
            data-testid="a1-motion-toggle"
            aria-pressed={motionPaused}
            onClick={() => setMotionPaused((p) => !p)}
            style={{ backgroundColor: "#11172A", color: "#E2E8F0" }}
            className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-11 transition-colors"
          >
            {motionPaused ? <Play aria-hidden className="h-3 w-3" /> : <Pause aria-hidden className="h-3 w-3" />}
            <span>{motionPaused ? (isEn ? "Motion Off" : "动效已停") : isEn ? "Pause Pulse" : "暂停呼吸"}</span>
          </button>

          <button
            type="button"
            data-testid="a1-toggle-list-view"
            aria-pressed={isListMode}
            onClick={() => setManualListMode((m) => !m)}
            style={{ backgroundColor: isListMode ? "#78F1DC" : "#11172A", color: isListMode ? "#090D1B" : "#E2E8F0" }}
            className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-11 font-medium transition-colors"
          >
            {isListMode ? <LayoutGrid aria-hidden className="h-3 w-3" /> : <List aria-hidden className="h-3 w-3" />}
            <span>{isListMode ? (isEn ? "A1 Canvas" : "A1 画布") : isEn ? "List View" : "列表视图"}</span>
          </button>

          <button
            type="button"
            data-testid="a1-export-pdf-btn"
            onClick={handleExportPdf}
            style={{ backgroundColor: "rgba(120, 241, 220, 0.16)", color: "#78F1DC", borderColor: "#78F1DC" }}
            className="inline-flex h-7 items-center gap-1 rounded-control border px-2.5 text-11 font-semibold transition-colors"
          >
            <Download aria-hidden className="h-3.5 w-3.5" />
            <span>
              {pdfExportedNotice
                ? (isEn ? "Exported A1 PDF" : "已导出 A1 PDF")
                : (isEn ? "Export A1 Landscape PDF" : "导出 A1 横版 PDF (841×594mm)")}
            </span>
          </button>
        </div>
      </div>

      {/* Active Facilitator Card Guide Strip */}
      {activeWorkshopCard && (
        <div
          data-testid="a1-workshop-card-banner"
          style={{ backgroundColor: "rgba(17, 23, 42, 0.92)", borderColor: "rgba(196, 180, 255, 0.25)" }}
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-11"
        >
          <div className="flex items-center gap-2">
            <span
              style={{ backgroundColor: "rgba(196, 180, 255, 0.2)", color: BRAIN_THEME.purple }}
              className="rounded-sm px-1.5 py-0.5 font-semibold"
            >
              Card {activeWorkshopCard.cardId} · {isEn ? activeWorkshopCard.title.en : activeWorkshopCard.title.zh}
            </span>
            <span style={{ color: BRAIN_THEME.textBody }}>
              {isEn ? activeWorkshopCard.facilitatorScript[0]?.en : activeWorkshopCard.facilitatorScript[0]?.zh}
            </span>
          </div>
          <span style={{ color: BRAIN_THEME.coral }} className="inline-flex items-center gap-1 text-10">
            <AlertTriangle aria-hidden className="h-3 w-3" />
            {isEn ? activeWorkshopCard.redFlags[0]?.en : activeWorkshopCard.redFlags[0]?.zh}
          </span>
        </div>
      )}

      {/* Non-Self-Dismissible Blocking Objections Banner */}
      {activeObjections.length > 0 && (
        <div
          data-testid="a1-blocking-objections-banner"
          style={{ backgroundColor: "rgba(127, 29, 29, 0.35)", borderColor: "#FF7A90" }}
          className="flex flex-col gap-1.5 border-b px-3 py-2 text-11"
        >
          {activeObjections.map((obj: BlockingObjection) => {
            const check = canResolveBlockingObjection({
              objection: obj,
              actorUserId: actor.userId,
              actorRole: actor.role,
            });
            const isOwner = actor.userId === obj.ownerUserId;
            return (
              <div key={obj.id} className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-sm px-1.5 py-0.5 font-semibold"
                    style={{ backgroundColor: "#FF7A90", color: "#0F172A" }}
                  >
                    {isEn ? "BLOCKING OBJECTION" : "阻塞异议"} ({obj.status})
                  </span>
                  <span>
                    [{obj.targetId}] {obj.reason}
                  </span>
                  {obj.ownerResponse && (
                    <span style={{ color: "#A0F3E2" }}>
                      {isEn ? `Owner response: ${obj.ownerResponse}` : `主责回应：${obj.ownerResponse}`}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {obj.status === "open" && !readOnly && (
                    <button
                      type="button"
                      data-testid={`a1-respond-objection-${obj.id}`}
                      onClick={() =>
                        onRespondObjection(
                          obj.id,
                          isEn
                            ? "Added dual-citation P7+R3 guardrail and deputy +2 callback SLA."
                            : "已补齐 P7+R3 双证据校验与值班副手 +2 回拨兜底方案。",
                        )
                      }
                      style={{ backgroundColor: "#FFE58D", color: "#0F172A" }}
                      className="rounded-sm px-2 py-0.5 text-10 font-semibold transition-colors"
                    >
                      {isEn ? "Record Owner Response" : "登记主责人回应"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!check.allowed || readOnly}
                    data-testid={`a1-resolve-objection-${obj.id}`}
                    title={
                      !check.allowed
                        ? isOwner
                          ? isEn
                            ? "Owner cannot self-dismiss their own blocking objection (AT-06)"
                            : "主责人严禁自撤本人名下的阻塞异议，须由提出人或后备审批人确认解除 (AT-06)"
                          : check.reason
                        : undefined
                    }
                    onClick={() =>
                      onResolveObjection(
                        obj.id,
                        isEn ? "Independently verified by objection raiser." : "经异议提出人独立核验确认解除。",
                      )
                    }
                    style={
                      check.allowed && !readOnly
                        ? { backgroundColor: "#78F1DC", color: "#090D1B" }
                        : undefined
                    }
                    className="rounded-sm px-2 py-0.5 text-10 font-semibold transition-colors disabled:bg-disabled disabled:text-disabled-foreground"
                  >
                    {isOwner
                      ? isEn
                        ? "Self-Dismiss Blocked"
                        : "禁止主责自撤"
                      : isEn
                        ? "Resolve Objection"
                        : "确认解除异议"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Responsive Structured List Fallback (< 960px or List Toggle) */}
      {isListMode ? (
        <div
          data-testid="a1-structured-list-view"
          style={{ backgroundColor: BRAIN_THEME.canvasNavy }}
          className="flex-1 overflow-y-auto overflow-x-hidden p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 style={{ color: BRAIN_THEME.cyan }} className="text-14 font-semibold">
                {isEn
                  ? "Structured A1 Keyboard & Mobile List View (Zero Horizontal Scroll)"
                  : "结构化 A1 列表视图（窄屏零横向滚动 + 全键盘无障碍操作）"}
              </h3>
              <p style={{ color: BRAIN_THEME.textMuted }} className="text-11">
                {isEn
                  ? `${visibleNotes.length} notes grouped across 6 typed categories`
                  : `当前共 ${visibleNotes.length} 张可见便签，按六类语义卡片分组`}
              </p>
            </div>
            <button
              type="button"
              data-testid="a1-list-open-qa-btn"
              onClick={onFocusBrainQa}
              style={{ backgroundColor: "rgba(120,241,220,0.16)", color: "#78F1DC" }}
              className="inline-flex items-center gap-1 rounded-control px-3 py-1.5 text-11 font-semibold transition-colors"
            >
              <Sparkles aria-hidden className="h-3.5 w-3.5" />
              <span>{isEn ? "Open Project Brain Q&A" : "聚焦项目大脑问答"}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visibleNotes.map((note) => (
              <A1StickyNoteCard
                key={note.id}
                note={note}
                isEn={isEn}
                readOnly={readOnly}
                listMode
                effectiveScale={1}
                isPicked={pickedIdSet.has(note.id)}
                hasVoted={votedNoteIds.has(note.id)}
                isLinkingSource={linkingFromNoteId === note.id}
                onVoteToggle={onVoteToggle}
                onPickToggle={onPickToggle}
                onUpdateText={onUpdateNoteText}
                onSelectForEdge={handleSelectNoteForEdge}
                onRaiseObjection={(target) =>
                  onRaiseObjection(
                    target,
                    isEn ? "Missing dual source citation check." : "缺少双证据出处交叉核验。",
                  )
                }
                onQuoteHistorical={onQuoteHistoricalNote}
              />
            ))}
          </div>
        </div>
      ) : (
        /* Physical A1 1682x1188 Starfield Canvas Stage */
        <div
          ref={stageRef}
          data-testid="project-brain-a1-viewport"
          onWheel={handleStageWheel}
          onPointerDown={handleBackdropPointerDown}
          onPointerMove={handleBackdropPointerMove}
          onPointerUp={handleBackdropPointerUp}
          className="relative min-h-0 flex-1 overflow-hidden select-none"
          style={{
            minHeight: "560px",
            backgroundColor: "#090D1B",
            backgroundImage:
              "radial-gradient(circle at 20% 25%, rgba(120, 241, 220, 0.08) 0%, transparent 45%), radial-gradient(circle at 80% 70%, rgba(196, 180, 255, 0.09) 0%, transparent 45%), radial-gradient(rgba(226, 232, 240, 0.16) 1px, transparent 1px)",
            backgroundSize: "100% 100%, 100% 100%, 28px 28px",
          }}
        >
          <div
            data-testid="project-brain-a1-sheet"
            data-paper-width={A1_PAPER_UNITS_WIDTH}
            data-paper-height={A1_PAPER_UNITS_HEIGHT}
            style={{
              position: "absolute",
              left: `${topLeftScreen.x}px`,
              top: `${topLeftScreen.y}px`,
              width: `${A1_PAPER_UNITS_WIDTH}px`,
              height: `${A1_PAPER_UNITS_HEIGHT}px`,
              transform: `scale(${effectiveScale})`,
              transformOrigin: "0 0",
              backgroundColor: "rgba(13, 19, 38, 0.88)",
              border: "2px solid rgba(120, 241, 220, 0.36)",
              boxShadow: "0 24px 80px rgba(0, 0, 0, 0.65)",
            }}
            className="rounded-container"
          >
            {/* Appendix A (A..G) 6-Zone Workshop Facilitator Template Overlay */}
            {activeWorkshopCard && (
              <div
                data-testid="a1-workshop-zones-overlay"
                data-card-id={activeWorkshopCard.cardId}
                className="pointer-events-none absolute inset-0"
              >
                {activeWorkshopCard.zones.map((zone) => (
                  <div
                    key={zone.zoneId}
                    data-testid={`a1-workshop-zone-${zone.zoneId.toLowerCase()}`}
                    style={{
                      position: "absolute",
                      left: `${zone.x}px`,
                      top: `${zone.y}px`,
                      width: `${zone.width}px`,
                      height: `${zone.height}px`,
                      border: "1.5px dashed rgba(154, 206, 255, 0.28)",
                      backgroundColor: "rgba(17, 23, 42, 0.34)",
                    }}
                    className="rounded-card p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span style={{ color: BRAIN_THEME.cyan }} className="font-mono text-12 font-bold">
                        {zone.zoneId} · {isEn ? zone.title.en : zone.title.zh}
                      </span>
                      <span style={{ color: BRAIN_THEME.textMuted }} className="text-10">
                        {zone.recommendedNoteKinds.join(" / ")}
                      </span>
                    </div>
                    <p className="mt-1 text-11" style={{ color: "rgba(226,232,240,0.7)" }}>
                      {isEn ? zone.prompt.en : zone.prompt.zh}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* 3 Typed SVG Edges Layer */}
            <svg
              data-testid="a1-edges-svg"
              width={A1_PAPER_UNITS_WIDTH}
              height={A1_PAPER_UNITS_HEIGHT}
              viewBox={`0 0 ${A1_PAPER_UNITS_WIDTH} ${A1_PAPER_UNITS_HEIGHT}`}
              className="pointer-events-none absolute inset-0"
            >
              <defs>
                <marker
                  id="a1-arrow-reference"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#9ACEFF" />
                </marker>
              </defs>
              {snapshot.edges.map((edge: BoardEdge) => {
                const from = noteById.get(edge.fromNoteId);
                const to = noteById.get(edge.toNoteId);
                if (!from || !to) return null;
                const x1 = from.x + from.width / 2;
                const y1 = from.y + from.height / 2;
                const x2 = to.x + to.width / 2;
                const y2 = to.y + to.height / 2;
                const stroke =
                  edge.kind === "conflict"
                    ? "#FF7A90"
                    : edge.kind === "reference"
                      ? "#9ACEFF"
                      : "#78F1DC";
                return (
                  <g key={edge.id} data-testid="a1-board-edge" data-edge-kind={edge.kind}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={stroke}
                      strokeWidth={2.4}
                      strokeDasharray={edge.kind === "conflict" ? "9 6" : undefined}
                      markerEnd={edge.kind === "reference" ? "url(#a1-arrow-reference)" : undefined}
                    />
                    {!isHighDensity && edge.label && (
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 6}
                        fill={stroke}
                        fontSize="12"
                        textAnchor="middle"
                      >
                        {edge.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Central Interactive Cyan-Purple Geodesic Wireframe Project Brain Sphere */}
            <button
              type="button"
              data-testid="project-brain-sphere"
              data-motion-paused={motionPaused ? "true" : "false"}
              onClick={onFocusBrainQa}
              style={{
                position: "absolute",
                left: `${A1_PAPER_CENTER_X - 110}px`,
                top: `${A1_PAPER_CENTER_Y - 110}px`,
                width: "220px",
                height: "220px",
                background:
                  "radial-gradient(circle, rgba(120,241,220,0.18) 0%, rgba(196,180,255,0.12) 48%, rgba(9,13,27,0.72) 78%)",
                borderColor: "rgba(120, 241, 220, 0.52)",
              }}
              className={`flex flex-col items-center justify-center rounded-full border p-3 text-center transition-transform motion-reduce:animate-none ${
                motionPaused ? "" : "animate-pulse"
              }`}
            >
              <svg width="118" height="118" viewBox="0 0 120 120" aria-hidden>
                <circle cx="60" cy="60" r="50" fill="none" stroke="#78F1DC" strokeWidth="1.4" />
                <ellipse cx="60" cy="60" rx="50" ry="22" fill="none" stroke="#C4B4FF" strokeWidth="1.1" />
                <ellipse cx="60" cy="60" rx="22" ry="50" fill="none" stroke="#78F1DC" strokeWidth="1.1" />
                <ellipse
                  cx="60"
                  cy="60"
                  rx="44"
                  ry="16"
                  transform="rotate(35 60 60)"
                  fill="none"
                  stroke="#9ACEFF"
                  strokeWidth="0.9"
                />
                <ellipse
                  cx="60"
                  cy="60"
                  rx="44"
                  ry="16"
                  transform="rotate(-35 60 60)"
                  fill="none"
                  stroke="#C4B4FF"
                  strokeWidth="0.9"
                />
                <circle cx="60" cy="60" r="6" fill="#78F1DC" />
              </svg>
              <span style={{ color: BRAIN_THEME.cyan }} className="mt-1 text-12 font-bold">
                {isEn ? "Project Brain Core" : "项目大脑核心"}
              </span>
              <span style={{ color: BRAIN_THEME.textSecondary }} className="font-mono text-10" data-testid="project-brain-sphere-badge">
                {visibleNotes.length}N · {snapshot.edges.length}E · {activeObjections.length}B · seq#{asOfSeq}
              </span>
            </button>

            {/* Sticky Notes Layer */}
            {visibleNotes.map((note) => (
              <A1StickyNoteCard
                key={note.id}
                note={note}
                isEn={isEn}
                readOnly={readOnly}
                compact={isHighDensity}
                effectiveScale={effectiveScale}
                isPicked={pickedIdSet.has(note.id)}
                hasVoted={votedNoteIds.has(note.id)}
                isLinkingSource={linkingFromNoteId === note.id}
                onVoteToggle={onVoteToggle}
                onPickToggle={onPickToggle}
                onUpdateText={onUpdateNoteText}
                onMoveNote={onMoveNote}
                onSelectForEdge={handleSelectNoteForEdge}
                onRaiseObjection={(target) =>
                  onRaiseObjection(
                    target,
                    isEn ? "Requires dual P7+R3 policy citation verification." : "需补齐 P7+R3 双条款原文核验后方可采纳。",
                  )
                }
                onQuoteHistorical={onQuoteHistoricalNote}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
