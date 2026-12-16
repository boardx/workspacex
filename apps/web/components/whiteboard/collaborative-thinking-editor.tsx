"use client";

import { ordinaryMindmapCommandRejection, ordinaryMindmapSpatialRejection } from "./board-mindmap-ordinary-guard";
import { mindmapReparentTarget, type MindmapAction } from "./board-mindmap-planner";
import { BoardMindmapControls } from "./board-mindmap-controls";
import { isMindmapTopicKey, mindmapTopicIntent } from "./board-mindmap-keyboard";
import { useBoardMindmap, type PendingMindmapTitle } from "./use-board-mindmap";
import { mindmapHiddenIds, readMindmapMetadata, readMindmapTree } from "@repo/whiteboard-core";
import { boardWidgetContinuation } from "./board-widget-continuation";
import { boardSelectAllIds } from './board-select-all';
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type PointerEvent } from "react";
import {useBoardFrame,boardFrameCenter,followBoardFrame} from "./use-board-frame";
import { Undo2, Redo2, Copy, Trash2, MoreHorizontal, Grid2X2, ListOrdered, LayoutGrid, Download, Ungroup, X, Group, Layers, ArrowUp, ArrowDown, ArrowUpToLine, ArrowDownToLine, Lock, LockOpen, Unlink2, SlidersHorizontal, MessageCircle, MoveHorizontal, MoveVertical, RotateCcw } from "lucide-react";
import { BoardFilePreviewDialog } from "./board-file-preview-dialog";
import { boardFilePreviewFormat } from "./board-file-preview-format";
import { boardFileMetadata, downloadBoardFile, uploadBoardFile } from './board-file-upload';
import * as Y from "yjs";
import { canonicalSceneBounds } from "@repo/whiteboard-core";
import { ContentObjectCommandPort, STICKY_COLOR_PRESETS, DEFAULT_LAYOUT_GAP, SelectionLayoutCommandPort, createContentObjectEnvelope, createLayoutPreconditions, createStickyBatchEnvelope, instantiateTemplateEnvelope, nextStickyPlacement, parseBulkStickyLines, parseThinkingPaste, readContentObject, readObjects, readStoredObject, readPanelMetadata, resolveStickyColor, rotatedAnchorPoint, scenePointFromLocal, SpatialRelationshipCommandPort, validateTextAttributes, type BoardCommandEnvelope, type CanonicalContentObject, type ConnectorAnchor, type ConnectorRelationship, type DrawingStroke, type DrawingTool, type PanelMetadata, type SpatialCommand, type StickyVariant, type TextAttributes, type TextStylePreset, type WhiteboardCommand, type WhiteboardLayoutCommand, type WhiteboardLayoutKind, type WhiteboardObject } from "@repo/whiteboard-core";
import type { WhiteboardConnectionState } from "@/lib/whiteboard-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n/provider";
import { BoardMenuPlacementContext, useBoardMenuAvoidance, useBoardMenuRef } from "./use-board-menu-avoidance";
import { projectBoardToolbarGeometry, useBoardToolbarPosition } from "./use-board-toolbar-position";
import {useBoardChromeInsets} from "./use-board-chrome-insets";
import {boardCanvasStatusLayout} from "./board-canvas-status-layout";
import { showConnectionHandles } from "./connection-handle-visibility";
import { BoardCommentIndicator } from "./board-appearance-controls";
import { fitDrawingStrokeToExtensionBudget } from "./board-drawing-budget";
export { fitDrawingStrokeToExtensionBudget } from "./board-drawing-budget";
import { BoardToolPopover } from "./board-tool-popover";
import {useBoardArtifactFocus,type BoardArtifactFocusRequest} from "./use-board-artifact-focus";
import {useBoardOrganizeFit,type BoardOrganizeFitRequest} from "./use-board-organize-fit";
import { eraserTargetStrokeIds } from "./board-drawing-eraser";
import { BoardDownloadControls } from "./board-download-controls";
import { BoardDiagramSourceExport } from "./board-diagram-source-export";
import { BoardEditorHeader } from "./board-editor-header";
import type { BoardSyncVisualState, BoardSyncPhase } from "./board-sync-indicator";
import { boardTextAttributes } from "./board-text-attributes";
import { fitBoardContent, revealBoardContent } from "./board-chrome-fit";
import { nearbyStickyPlacement } from "./board-nearby-sticky";
import { BOARD_REDO_KEYS, BOARD_TOOL_SHORTCUTS, BOARD_UNDO_KEYS, shouldHandleBoardPopoverHistory, shouldHandleBoardShortcut } from "./board-shortcuts";
import { BoardMinimap } from "./board-minimap";
import { BoardSelectionLayoutPanel } from "./board-selection-layout-panel";
import { BoardMultiSelectionQuickActions } from "./board-multi-selection-quick-actions";
import { BoardSelectionSharedStyle } from "./board-selection-shared-style";
import { stickyStyleCommands, textStyleCommands, type StickyStylePatch } from "./board-object-style-commands";
import { BOARD_MENU_SURFACE, BOARD_TOOLBAR_FOCUS } from "./board-menu-appearance";
import { boardObjectPortsVisible } from "./screen-control-visibility";
import { useBoardPersistedViewport } from "./use-board-persisted-viewport";
import { BoardViewportControls } from "./board-viewport-controls";
import { BoardBottomDock, type BoardCreationTool } from "./board-bottom-dock";
import { BoardDrawToolPanel, fabricToolForDrawChoice, type BoardDrawAppearance, type BoardDrawChoice } from "./board-draw-tool-panel";
import { BoardFrameToolPanel, type BoardFrameChoice, type BoardFrameDimensions } from "./board-frame-tool-panel";
import { BoardFabricSurface } from "./fabric/board-fabric-surface";
import { useBoardOverlayNavigation } from "./use-board-overlay-navigation";
import { useBoardPointerFrame } from "./use-board-pointer-frame";
import { clampBoardZoom, type BoardFabricGeometry, type BoardFabricTool, type BoardViewport, type BoardViewportSource } from "./fabric/board-fabric-object";
import { ThinkingInputEditor } from "./thinking-input-editor";
import { fabricStickyTextMeasure, layoutStickyText, stickyMinimumFontSize } from "./fabric/sticky-text-layout";
import { BOARD_FABRIC_VISUAL } from "./fabric/board-fabric-visual";
import { useStickyFontRevision } from "./use-sticky-font-revision";
import { BoardConnectorHandles } from "./board-connector-handles";
import { BoardConnectorToolbar } from "./board-connector-toolbar";
import { useBoardConnectorGesture } from "./use-board-connector-gesture";
import { connectorResolvedPath } from "./connector-gesture";
import { ObjectContextToolbar, type ObjectExperience } from "./object-context-toolbar";
import { BoardSelectedObjectPanel } from "./board-selected-object-panel";
import { BoardContentObjectInspector } from "./board-content-object-inspector";
import { toBoardFabricObjects } from "./whiteboard-fabric-projection";
import { textSplice, useWhiteboardDocument } from "./use-whiteboard-document";
import { dispatchBoardCommentCommand, listBoardCommentThreads, listBoardMentionableMembers, type BoardMentionMember } from "./board-comments";
import type { WhiteboardCommentCommand, WhiteboardCommentThread } from "@repo/contracts/whiteboard-collaboration";
import { BoardStructuredEditor, mergeStructuredEdits, type StructuredContent } from "./board-structured-editor";
import { boardImageFileMime, boardImageFileName, verifyBoardImageBytes, isBoardImageFile, type BoardContentData, type BoardShapeVariant, type BoardStructuredKind, type VerifiedBoardImage } from "./board-content-adapter";
import { BOARD_IMAGE_INSERT_BOUNDS, BOARD_CARD_INSERT_SIZE } from "./board-drop-placement";
import { useBoardDropUpload } from "./use-board-drop-upload";
import { BoardDropUploadStatus } from "./board-drop-upload-status";
import { BoardImageUploadDialog } from "./board-image-upload-dialog";
import { useBoardImageUpload } from "./use-board-image-upload";
import { durableBoardImageMetadata, getBoardSessionImageAsset } from "./board-session-image-assets";
import { BoardImageCropDialog, sameBoardImageCrop } from "./board-image-crop-dialog";
import { useBoardImageLoading } from "./use-board-image-loading";
import { drawingChoiceStyle, drawingToolStyle } from "./drawing-tool-style";
import { drawingPointBounds, geometryForAppendedDrawingStroke, worldStrokeToDrawingSpace } from "./drawing-coordinate-space";

import { BoardMentionPicker } from "./board-mention-picker";
import { BoardCommentThreadList } from "./board-comment-thread-list";

type Point = { x: number; y: number };
const BOARD_SELECTION_NUDGE = new Map<string, Point>([
  ["arrowleft", { x: -10, y: 0 }], ["arrowright", { x: 10, y: 0 }],
  ["arrowup", { x: 0, y: -10 }], ["arrowdown", { x: 0, y: 10 }],
]);
type EditSession = { id: string; initial: string; returnFocus?: HTMLElement; focusOnMount?: boolean };
type CommentDraft = { body: string; mentionIds: string[] };
const emptyCommentDraft: CommentDraft = { body: "", mentionIds: [] };
type PasteChoice = { text: string; point: Point } | null;
type StructuredDraft = { objectId: string; original: StructuredContent } | null;
type PendingConnector = { objectId: string; anchor: ConnectorAnchor } | null;
type SmartLayoutSuggestion = "grid" | "cards" | "cluster" | "journey" | "flow" | "timeline";
const SMART_LAYOUTS: readonly [SmartLayoutSuggestion, string][] = [["grid", "Grid"], ["cards", "Cards"], ["cluster", "Cluster"], ["journey", "Journey"], ["flow", "Flow"], ["timeline", "Timeline"]];
export interface CollaborativeThinkingEditorProps { stickyDraft?: { id: string; text: string }; artifactFocus?: BoardArtifactFocusRequest|null; organizeFitRequest?: BoardOrganizeFitRequest|null; dockExtension?: React.ReactNode; presentationControls?: React.ReactNode; boardId: string; clientId: string; doc: Y.Doc; readOnly: boolean; commentsReadOnly?:boolean; role?: "owner" | "editor" | "commenter" | "viewer"; title: string; status: string; syncState?: BoardSyncVisualState; syncPhase?: BoardSyncPhase; syncDetails?: string; onRetrySync?: () => void; serverRevision?:{epoch:number;seq:number}|null; readCommandRevision?:()=>{epoch:number;seq:number}|null; lastAckSequence?:number|null; lastAckReceipt?:WhiteboardConnectionState["lastAckReceipt"]; onTitleChange?: (title: string) => void; onBack?: () => void; backLabel?: string; onImport?: () => void; onSelectionChange?: (ids: string[]) => void; onAwareness?: (cursor: Point | null, ids: string[], editingObjectId: string | null, collaboration:{viewport:{centerX:number;centerY:number;zoom:number;revision:number};presenting:boolean;followingActorId:string|null}, pointer?:{pointerType:'mouse'|'touch'|'pen';pressure:number;tiltX:number;tiltY:number;roomIdentity:null;reconnectToken:null}) => void; peers?: WhiteboardConnectionState["peers"]; currentUserId?: string; followViewport?: {x:number;y:number;zoom:number}|null; onViewportObserved?: (viewport:{x:number;y:number;zoom:number})=>void; onManualViewportChange?:()=>void; }

const stickySize = (variant: StickyVariant) => variant === "rectangle" ? { width: 240, height: 150 } : { width: 180, height: 180 };
const FRAME_SIZE_PRESETS = [{ id: "s", label: "S", width: 640, height: 480 }, { id: "m", label: "M", width: 960, height: 640 }, { id: "l", label: "L", width: 1280, height: 800 }] as const;
const topLeft = (point: Point, width: number, height: number) => ({ x: point.x - width / 2, y: point.y - height / 2, width, height, rotation: 0 });
function fitBoardImageSize(image: { intrinsicWidth: number; intrinsicHeight: number }, bounds: { width: number; height: number }) {
  const scale = Math.min(bounds.width / image.intrinsicWidth, bounds.height / image.intrinsicHeight);
  return { width: image.intrinsicWidth * scale, height: image.intrinsicHeight * scale };
}
const isEditableTarget = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
function restoreBoardDialogOrigin(event: Event, origin?: HTMLElement | null) {
  if (!origin?.isConnected || origin.matches(":disabled")) return;
  if (document.activeElement !== document.body && document.activeElement !== origin) return;
  event.preventDefault();
  origin.focus({ preventScroll: true });
}
const TEXT_EDITABLE_OBJECT_KINDS: ReadonlySet<WhiteboardObject["kind"]> = new Set(["sticky", "text", "rectangle", "ellipse"]);
function structuredEditRestriction(object: WhiteboardObject | undefined): string | null {
  if (!object) return "对象已删除。";
  if (object.locked) return "对象已锁定，请在解锁后重试。";
  if (object.hidden) return "对象已隐藏，请在重新显示后重试。";
  return null;
}
const isTextEditableObject = (object: WhiteboardObject) => !object.locked && TEXT_EDITABLE_OBJECT_KINDS.has(object.kind);
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const FRAME_CHOICE_LABELS: Record<BoardFrameChoice,string> = {rectangle:"Rectangle",rounded:"Rounded",circle:"Circle",layout:"Layout",blank:"Blank",section:"Section",grid:"Grid",timeline:"Timeline"};

function panelForFrameChoice(choice: BoardFrameChoice, mode: PanelMetadata["mode"]): PanelMetadata {
  const shape = choice === "rounded" ? "rounded" : choice === "circle" ? "circle" : "rectangle";
  const template = (["blank","section","grid","timeline"] as const).includes(choice as "blank"|"section"|"grid"|"timeline") ? choice as "blank"|"section"|"grid"|"timeline" : choice === "layout" ? "grid" : "blank";
  return { version:1, mode, autoExpand:true, clipContent:false, padding:24, gap:24, columns:template==="section"?2:template==="grid"?2:3, flowDirection:template==="timeline"?"horizontal":"vertical", shape, template };
}

export function CollaborativeThinkingEditor({ stickyDraft, artifactFocus, organizeFitRequest, dockExtension, presentationControls, boardId, clientId, doc, readOnly, commentsReadOnly=false, role="viewer", title, status, syncState, syncPhase, syncDetails, onRetrySync, serverRevision=null, readCommandRevision, lastAckSequence=null, lastAckReceipt=null, onTitleChange, onBack, backLabel, onImport, onSelectionChange, onAwareness, peers = [], currentUserId, followViewport, onViewportObserved, onManualViewportChange }: CollaborativeThinkingEditorProps) {
  const { t } = useI18n();
  const frame=useBoardFrame();
  const centerPoint=useCallback((value:BoardViewport):Point=>boardFrameCenter(frame.size,value),[frame.size]);
  const model = useWhiteboardDocument(doc, readOnly);
  const objectsById = useMemo(() => new Map(model.objects.map(object => [object.id, object])), [model.objects]);
  const contentPort = useMemo(() => new ContentObjectCommandPort(doc), [doc]);
  const spatialPort = useMemo(() => new SpatialRelationshipCommandPort(doc), [doc]);
  const imageScope = useMemo(() => ({ boardId, doc, currentUserId }), [boardId, doc, currentUserId]);
  const [fileThumbnails, setFileThumbnails] = useState<{ scope: typeof imageScope; tiles: Map<string, HTMLCanvasElement> } | null>(null);
  const { queue: imageQueue, imageSession, imageRevision } = useBoardImageLoading(boardId, imageScope, model.objects);
  const [selected, setSelected] = useState<string[]>([]), [tool, setTool] = useState<BoardFabricTool>("select"), [creationTool, setCreationTool] = useState<BoardCreationTool>(null);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const [drawChoice,setDrawChoice]=useState<BoardDrawChoice>("pen"), [drawAppearance,setDrawAppearance]=useState<BoardDrawAppearance>(drawingToolStyle("pen"));
  const [frameChoice,setFrameChoice]=useState<BoardFrameChoice>("rectangle"), [frameDimensions,setFrameDimensions]=useState<BoardFrameDimensions>({width:960,height:640,size:"m"});
  const [stickyColor,setStickyColor]=useState<string>(STICKY_COLOR_PRESETS.yellow);
  const { viewport, setViewport, persistViewport } = useBoardPersistedViewport(boardId, currentUserId);
  useEffect(()=>{if(followViewport)setViewport(current=>({...current,panX:followViewport.x,panY:followViewport.y,zoom:followViewport.zoom}));},[followViewport,setViewport]);
  useEffect(()=>{onViewportObserved?.({x:viewport.panX,y:viewport.panY,zoom:viewport.zoom});},[onViewportObserved,viewport.panX,viewport.panY,viewport.zoom]);
  const chromeHost=frame.ref;
  const chromeInsets=useBoardChromeInsets(chromeHost,selected.length);
  useBoardArtifactFocus(artifactFocus,model.objects,chromeHost,setViewport,chromeInsets,JSON.stringify([boardId,currentUserId??null]),Boolean(currentUserId)&&frame.size.width>0&&frame.size.height>0);
  const organizeFitHost=useRef<HTMLDivElement>(null);
  const cancelOrganizeFit=useBoardOrganizeFit(organizeFitRequest,model.objects,organizeFitHost,setViewport,chromeInsets);
  const handleViewportChange=(next:BoardViewport,source:BoardViewportSource)=>{if(source==='pan'||source==='wheel'){cancelOrganizeFit();setFollowingActorId(null);onManualViewportChange?.();}setViewport(next);if(source!=="controlled")persistViewport(next);};
  const overlayNavigation = useBoardOverlayNavigation(viewport, handleViewportChange, chromeHost);
  const [presenting]=useState(false),[followingActorId,setFollowingActorId]=useState<string|null>(null);const viewportRevision=useRef(0);
  const [notice, setNotice] = useState(""), [editing, setEditing] = useState<EditSession | null>(null), [conflictedDraft, setConflictedDraft] = useState<string | null>(null);
  const [viewingStickyId, setViewingStickyId] = useState<string | null>(null);
  const fitMindmap = useCallback((treeId: string) => {
    if (!frame.size.width || !frame.size.height) return;
    const live = readObjects(doc);
    const hidden = mindmapHiddenIds(live);
    const nodes = Array.from(readMindmapTree(live, treeId).nodes.values()).filter(node => !node.hidden && !hidden.has(node.id));
    if (!nodes.length) return;
    const bounds = nodes.map(node => canonicalSceneBounds(node.geometry));
    const padding = 24;
    const area = {
      left: Math.min(...bounds.map(rect => rect.left)) - padding,
      right: Math.max(...bounds.map(rect => rect.right)) + padding,
      top: Math.min(...bounds.map(rect => rect.top)) - padding,
      bottom: Math.max(...bounds.map(rect => rect.bottom)) + padding,
    };
    const camera = fitBoardContent(frame.size.width, frame.size.height, area, chromeInsets);
    const zoom = Math.min(1.25, camera.zoom);
    const panX = camera.panX + (area.left + area.right) / 2 * (camera.zoom - zoom);
    const panY = camera.panY + (area.top + area.bottom) / 2 * (camera.zoom - zoom);
    const next = { ...viewport, zoom, panX, panY, fitMode: 'none' as const };
    setViewport(next);
    persistViewport(next);
  }, [chromeInsets, doc, frame.size, persistViewport, setViewport, viewport]);
  const revealMindmapTopic = useCallback((id: string, localObject?: WhiteboardObject) => {
    const object = localObject ?? readObjects(doc).find(candidate => candidate.id === id);
    if (!object) return;
    const next = revealBoardContent(viewport, frame.size, canonicalSceneBounds(object.geometry), chromeInsets);
    if (next !== viewport) {
      const camera = { ...next, fitMode: 'none' as const };
      setViewport(camera);
      persistViewport(camera);
    }
  }, [chromeInsets, doc, frame.size, persistViewport, setViewport, viewport]);
  const beginNewMindmapTopic = useCallback((id: string, imported: boolean, localObject?: WhiteboardObject) => {
    if (imported) { fitMindmap(id); return; }
    revealMindmapTopic(id, localObject);
    const host = chromeHost.current;
    const active = document.activeElement;
    const surface = host?.querySelector<HTMLElement>('[data-testid="board-fabric-surface"]');
    const object = localObject ?? readObjects(doc).find(candidate => candidate.id === id);
    // A delayed collaboration receipt must not take focus from another tool,
    // text field, or page. Keyboard creation remains owned by the canvas.
    if (readOnly || !object || object.locked || !surface || !(active instanceof HTMLElement)) return;
    if (active !== host && !surface.contains(active) &&
      !active.closest('[data-board-chrome="mindmap"], [data-testid="board-mindmap-topic-toolbar"], [data-board-mindmap-menu-content]')) return;
    setTool("select");
    setCreationTool(null);
    setEditing({ id, initial: object.text, returnFocus: surface, focusOnMount: true });
  }, [chromeHost, doc, fitMindmap, readOnly, revealMindmapTopic]);
  const preserveTopicDrafts = useCallback((drafts: string[]) => {
    setConflictedDraft(existing => [existing, ...drafts].filter(Boolean).join("\n"));
  }, []);
  const documentModel = useRef(model);
  documentModel.current = model;
  const commitTopicTitles = useCallback((titles: PendingMindmapTitle[]) => {
    const current = new Map(readObjects(doc).map(object => [object.id, object]));
    const commands: WhiteboardCommand[] = [];
    const rejected: string[] = [];
    for (const { id, original, text } of titles) {
      const object = current.get(id);
      if (readOnly || !object || object.locked || (object.text !== original && object.text !== text)) rejected.push(text);
      else if (object.text !== text) commands.push({ type: "text", id, ...textSplice(object.text, text) });
    }
    try {
      if (commands.length && !documentModel.current.execute({ boardId, clientId, gestureId: crypto.randomUUID(), commands })) {
        rejected.push(...titles.filter(title => commands.some(command => "id" in command && command.id === title.id)).map(title => title.text));
      }
    } catch {
      preserveTopicDrafts(titles.map(title => title.text));
      return false;
    }
    if (rejected.length) preserveTopicDrafts(rejected);
    return !rejected.length;
  }, [boardId, clientId, doc, preserveTopicDrafts, readOnly]);
  const mindmap = useBoardMindmap({ boardId, doc, readOnly, role: role ?? "viewer", revision: serverRevision, readCommandRevision,
    objects: model.objects, canQueueWhileSyncing: syncPhase === "pending", onSelection: setSelected, onNotice: setNotice, onCreatedTopic: beginNewMindmapTopic,
    onTopicTitles: commitTopicTitles, onTopicDrafts: preserveTopicDrafts });
  const projectedObjects = mindmap.projectedObjects ?? model.objects;
  const hiddenMindmapIds = useMemo(() => mindmapHiddenIds(projectedObjects), [projectedObjects]);
  const objects = useMemo(() => {
    void imageRevision;
    const projected = toBoardFabricObjects(projectedObjects.filter(object => !hiddenMindmapIds.has(object.id)), id => imageSession?.get(id)?.objectUrl);
    if (fileThumbnails?.scope !== imageScope) return projected;
    return projected.map(object => {
      if (object.boardContent?.type !== "tile" || object.boardContent.tileType !== "file") return object;
      const asset = boardFileMetadata(object.boardContent);
      const fileThumbnail = asset && fileThumbnails.tiles.get(asset.assetId);
      return fileThumbnail ? { ...object, fileThumbnail } : object;
    });
  }, [projectedObjects, hiddenMindmapIds, imageSession, imageRevision, fileThumbnails, imageScope]);
  const visibleObjectIds = useMemo(() => new Set(objects.map((object) => object.id)), [objects]);
  const visibleObjectIdKey = useMemo(() => [...visibleObjectIds].join("\u0000"), [visibleObjectIds]);
  const { run: runMindmap } = mindmap;
  const runMindmapAction = useCallback((action: MindmapAction) => {
    if (action.action === "create-root" || action.action === "add-child" || action.action === "add-sibling") {
      chromeHost.current?.querySelector<HTMLElement>('[data-testid="board-fabric-surface"]')?.focus({ preventScroll: true });
    }
    return runMindmap(action);
  }, [chromeHost, runMindmap]);
  const pendingCreatedEdits = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const awaitingAck=useRef<{kind:"撤销"|"重做";gestureId:string}|null>(null);
  const [bulk, setBulk] = useState<string | null>(null), [pasteChoice, setPasteChoice] = useState<PasteChoice>(null);
  const pasteDialogOrigin = useRef<HTMLElement | null>(null);
  const [commentObjectId, setCommentObjectId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState(() => new Map<string, CommentDraft>());
  const commentDraftKey = commentObjectId ? JSON.stringify([boardId, commentObjectId]) : null;
  const { body: commentBody, mentionIds } = (commentDraftKey && commentDrafts.get(commentDraftKey)) || emptyCommentDraft;
  const updateCommentDraft = (update: (draft: CommentDraft) => CommentDraft) => {
    if (!commentDraftKey) return;
    setCommentDrafts(current => {
      const draft = update(current.get(commentDraftKey) ?? emptyCommentDraft);
      const next = new Map(current);
      if (draft.body || draft.mentionIds.length) next.set(commentDraftKey, draft);
      else next.delete(commentDraftKey);
      return next;
    });
  };
  const [mentionMembers, setMentionMembers] = useState<BoardMentionMember[]>([]), [mentionLoading, setMentionLoading] = useState(false), [mentionError, setMentionError] = useState(false), [mentionRetry, setMentionRetry] = useState(0);
  useEffect(() => {
    setMentionMembers([]);
    if (!commentObjectId) return;
    const abort = new AbortController(); setMentionLoading(true); setMentionError(false);
    void listBoardMentionableMembers(boardId, abort.signal).then(items => { if (!abort.signal.aborted) setMentionMembers(items); }).catch(() => { if (!abort.signal.aborted) setMentionError(true); }).finally(() => { if (!abort.signal.aborted) setMentionLoading(false); });
    return () => abort.abort();
  }, [boardId, commentObjectId, mentionRetry]);
  const [commentThreads,setCommentThreads]=useState<WhiteboardCommentThread[]>([]),[commentPending,setCommentPending]=useState(false);
  const commentCountsByObject = useMemo(() => {
    const counts = new Map<string, {open: number; total: number}>();
    for (const thread of commentThreads) {
      if (!thread.objectId) continue;
      const count = counts.get(thread.objectId) ?? {open: 0, total: 0};
      count.total++;
      if (thread.status === "open") count.open++;
      counts.set(thread.objectId, count);
    }
    return counts;
  }, [commentThreads]);
  const commentMarkers = useMemo(() => {
    if (!commentCountsByObject.size) return [];
    return model.objects.flatMap(object => {
      const count = commentCountsByObject.get(object.id);
      return count && visibleObjectIds.has(object.id) ? [{object, count: count.open || count.total}] : [];
    });
  }, [commentCountsByObject, model.objects, visibleObjectIds]);
  const commentResponseGeneration = useRef(0);
  const [imageDialog, setImageDialog] = useState<{ targetId?: string; origin?: HTMLElement } | null>(null);
  const [structuredDraft, setStructuredDraft] = useState<StructuredDraft>(null);
  const [panelDropTarget, setPanelDropTarget] = useState<string | null>(null), [pendingConnector, setPendingConnector] = useState<PendingConnector>(null);
  const [transformPreview, setTransformPreview] = useState<readonly { id: string; geometry: BoardFabricGeometry }[]>([]);
  const mindmapDropTarget=transformPreview.length===1?mindmapReparentTarget(model.objects,transformPreview[0]!.id,transformPreview[0]!.geometry):null;
  const chromeObjects = useMemo(() => { const geometries = new Map(transformPreview.map(item => [item.id, item.geometry])); return objects.map(object => geometries.has(object.id) ? { ...object, geometry: geometries.get(object.id)! } : object); }, [objects, transformPreview]);
  const [hoveredObjectId, setHoveredObjectId] = useState<string | null>(null);
  const [panelDelete, setPanelDelete] = useState<string | null>(null);
  const clipboard = useRef<string[]>([]);
  const [layoutGap, setLayoutGap] = useState(DEFAULT_LAYOUT_GAP), [layoutColumns, setLayoutColumns] = useState(3);
  const [layoutPreview, setLayoutPreview] = useState<{ id: string; suggestion: SmartLayoutSuggestion; geometries: Map<string, WhiteboardObject["geometry"]> } | null>(null);
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const layoutTrigger = useRef<HTMLButtonElement>(null);
  const previewCancelButton = useRef<HTMLButtonElement>(null);
  const displayObjects = useMemo(() => layoutPreview ? objects.map((object) => { const geometry = layoutPreview.geometries.get(object.id); return geometry ? { ...object, geometry, revision: object.revision + 1 } : object; }) : objects, [layoutPreview, objects]);
  const mutationBlocked = readOnly || Boolean(layoutPreview) || mindmap.busy;
  const shownStickyDraft = useRef<string>();
  useEffect(() => {
    if (mutationBlocked || bulk !== null || !stickyDraft || shownStickyDraft.current === stickyDraft.id) return;
    shownStickyDraft.current = stickyDraft.id;
    setBulk(stickyDraft.text);
  }, [bulk, mutationBlocked, stickyDraft]);
  const imageMutationBlocked = useRef(mutationBlocked); imageMutationBlocked.current = mutationBlocked;
  const imageScopeRef = useRef(imageScope); imageScopeRef.current = imageScope;
  useEffect(() => { setImageDialog(null); }, [imageScope]);
  const layoutPort = useMemo(() => new SelectionLayoutCommandPort(doc), [doc]);

  const viewportPresence=useCallback(()=>({centerX:centerPoint(viewport).x,centerY:centerPoint(viewport).y,zoom:viewport.zoom,revision:viewportRevision.current}),[centerPoint,viewport]);
  useEffect(() => { viewportRevision.current++;onSelectionChange?.(selected); onAwareness?.(null, selected, editing?.id ?? null,{viewport:viewportPresence(),presenting,followingActorId}); }, [editing?.id, followingActorId, onAwareness, onSelectionChange, presenting, selected, viewportPresence]);
  useEffect(()=>{const waiting=awaitingAck.current;if(waiting&&lastAckReceipt?.gestureId===waiting.gestureId){awaitingAck.current=null;setNotice(`${waiting.kind}已由服务器确认 · 序列 ${lastAckReceipt.seq}`);}},[lastAckReceipt]);
  const followedPeer = peers.find(peer => peer.actorId === followingActorId);
  useEffect(() => {
    if (followingActorId && !followedPeer) setFollowingActorId(null);
  }, [followingActorId, followedPeer]);
  useEffect(() => {
    const remote = followedPeer?.viewport;
    if (!remote) return;
    // The gateway sends ordered snapshots. Viewport revisions are local to
    // each tab, so they can restart when the followed participant changes tabs.
    const next = followBoardFrame(frame.size, remote);
    setViewport(current => current.zoom === next.zoom && current.panX === next.panX && current.panY === next.panY ? current : {...current, ...next});
  }, [followedPeer, frame.size, setViewport]);
  useEffect(() => {
    const ids = new Set(visibleObjectIdKey ? visibleObjectIdKey.split("\u0000") : []);
    setSelected((current) => current.filter((id) => ids.has(id) || pendingCreatedEdits.current.has(id)));
    setEditing((current) => current && (ids.has(current.id) || pendingCreatedEdits.current.has(current.id)) ? current : null);
  }, [visibleObjectIdKey]);
  useEffect(() => () => { for (const timer of pendingCreatedEdits.current.values()) clearTimeout(timer); pendingCreatedEdits.current.clear(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      const generation = commentResponseGeneration.current;
      const started = performance.now();
      try {
        const items = await listBoardCommentThreads(boardId, controller.signal);
        if (controller.signal.aborted || generation !== commentResponseGeneration.current) return;
        const next = items.filter(item => item.status !== "object-deleted");
        setCommentThreads(current => current.length === next.length && current.every((thread, index) =>
          thread.id === next[index]?.id && thread.revision === next[index]?.revision) ? current : next);
      } catch { /* A transient read failure keeps the previous threads until the next refresh. */ }
      finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, Math.max(0, 1000 - (performance.now() - started)));
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [boardId]);
  const dispatchEnvelope = useCallback((envelope: BoardCommandEnvelope): boolean => {
    if (mutationBlocked) { setNotice(layoutPreview ? "请先应用或取消当前布局预览。" : "当前白板为只读，不能修改。"); return false; }
    const rejection=ordinaryMindmapCommandRejection(readObjects(doc),envelope.commands);if(rejection){setNotice(rejection);return false;}
    try { const accepted = model.execute(envelope); if (!accepted) { setNotice("操作未应用：命令通道尚未就绪，请重试。"); return false; } setNotice(""); return true; }
    catch (error) {
      if (!(error instanceof Error && error.message === "PENDING_LIMIT")) setNotice("操作未应用：请检查对象是否仍存在或内容是否超出限制。");
      return false;
    }
  }, [layoutPreview, model, mutationBlocked, doc]);
  const execute = useCallback((commands: WhiteboardCommand[], gestureId = crypto.randomUUID()) => dispatchEnvelope({ boardId, clientId, gestureId, commands }), [boardId, clientId, dispatchEnvelope]);
  const replaceContent = useCallback((id: string, content: CanonicalContentObject): boolean => {
    if (readOnly) return false;
    try { contentPort.dispatch({ boardId, clientId, gestureId: crypto.randomUUID(), command: { type: "replace-content", id, content } }); setNotice(""); return true; }
    catch { setNotice("对象属性未应用，内容已安全保留。请重试。"); return false; }
  }, [boardId, clientId, contentPort, readOnly]);
  const executeSpatial = useCallback((command: SpatialCommand, preconditions?: import("@repo/whiteboard-core").SpatialPrecondition[]): boolean => {
    if (readOnly) { setNotice("当前白板为只读，不能修改空间关系。"); return false; }
    const rejection=ordinaryMindmapSpatialRejection(readObjects(doc),command);if(rejection){setNotice(rejection);return false;}
    try { const accepted = spatialPort.dispatch({ boardId, clientId, gestureId: crypto.randomUUID(), command, preconditions }); if (!accepted) { setNotice("操作未应用：命令通道尚未就绪，请重试。"); return false; } setNotice(""); return true; }
    catch (error) { setNotice(error instanceof Error && error.message === "OBJECT_LOCKED" ? "对象已锁定，不能移动、调整、编辑或批量操作。" : error instanceof Error && error.message === "SPATIAL_COMMAND_REJECTED" ? "操作未应用：命令通道尚未就绪，请重试。" : "空间操作未应用：对象可能已变化，请重试。"); return false; }
  }, [boardId, clientId, readOnly, spatialPort, doc]);
  const duplicateRoots = useCallback((rootIds: string[], offset = { x: 24, y: 24 }): boolean => {
    const roots = rootIds.filter((id) => !rootIds.some((other) => model.objects.find((object) => object.id === id)?.parentId === other));
    const closure = new Set(roots); let changed = true;
    while (changed) { changed = false; for (const object of model.objects) if (object.parentId && closure.has(object.parentId) && !closure.has(object.id)) { closure.add(object.id); changed = true; } }
    for (const object of model.objects) {
      if (!object.connector) continue;
      const attachedIds = [object.connector.from, object.connector.to].filter((id): id is string => Boolean(id));
      if (attachedIds.length > 0 && attachedIds.every((id) => closure.has(id))) closure.add(object.id);
    }
    const newIds = Object.fromEntries([...closure].map((id) => [id, crypto.randomUUID()]));
    if (!executeSpatial({ type: "duplicate-subgraph", rootIds: roots, newIds, offset })) return false;
    setSelected(roots.map((id) => newIds[id]!).filter(Boolean)); return true;
  }, [executeSpatial, model.objects]);
  const selectedLayoutObjects = useMemo(() => selected.flatMap(id => { const object = objectsById.get(id); return object ? [object] : []; }), [objectsById, selected]);
  const selectionLayoutDisabled = mutationBlocked || selectedLayoutObjects.length < 2 || selectedLayoutObjects.some((object) => object.locked || object.hidden || object.kind === "connector");
  const arrangeSelection = useCallback((kind: WhiteboardLayoutKind) => {
    if (selectionLayoutDisabled) return;
    const command: WhiteboardLayoutCommand = { type: "arrange-objects", kind, objectIds: [...selected], ...(kind === "grid" || kind === "tidy-up" ? { columns: layoutColumns } : {}), ...(["grid", "row", "column", "tidy-up"].includes(kind) ? { gap: layoutGap } : {}) };
    try {
      const preconditions = createLayoutPreconditions(model.objects, command), stateVector = Y.encodeStateVector(doc);
      layoutPort.dispatch({ boardId, clientId, gestureId: crypto.randomUUID(), command, preconditions, stateVector });
      setNotice(`已整理 ${selected.length} 个对象。`);
    }
    catch (error) { const code = error instanceof Error ? error.message : "LAYOUT_FAILED"; setNotice(code === "LAYOUT_CONFLICT" ? "布局未应用：对象已被其他协作者修改。" : code === "SELECTION_PARENT_BOUNDARY" ? "布局未应用：请选择同一容器内的对象。" : code === "DISTRIBUTION_REQUIRES_THREE" ? "等距分布至少需要 3 个对象。" : "布局未应用：选择中包含锁定对象或当前排列不可用。"); }
  }, [boardId, clientId, doc, layoutColumns, layoutGap, layoutPort, model.objects, selected, selectionLayoutDisabled]);
  const previewSmartLayout = useCallback((suggestion: SmartLayoutSuggestion = "grid") => {
    if (selectionLayoutDisabled) return;
    const columns = Math.max(1, Math.ceil(Math.sqrt(selected.length)));
    const command: WhiteboardLayoutCommand = suggestion === "journey" || suggestion === "flow" || suggestion === "timeline" ? { type: "arrange-objects", kind: "row", objectIds: [...selected], gap: suggestion === "timeline" ? 80 : 48 } : suggestion === "cluster" ? { type: "arrange-objects", kind: "tidy-up", objectIds: [...selected], columns, gap: 48 } : { type: "arrange-objects", kind: "grid", objectIds: [...selected], columns: suggestion === "cards" ? Math.min(3, columns) : columns, gap: layoutGap };
    try { const preview = layoutPort.preview({ boardId, clientId, gestureId: crypto.randomUUID(), command, preconditions: createLayoutPreconditions(model.objects, command), stateVector: Y.encodeStateVector(doc) }); setLayoutPreview({ id: preview.previewId, suggestion, geometries: new Map(preview.geometries.map((value) => [value.id, value.geometry])) }); setLayoutPickerOpen(false); setNotice("智能布局预览中；应用前不会写入白板。"); }
    catch { setNotice("无法生成智能布局预览：对象已变化。"); }
  }, [boardId, clientId, doc, layoutGap, layoutPort, model.objects, selected, selectionLayoutDisabled]);
  const cancelLayoutPreview = useCallback(() => {
    if (!layoutPreview) return;
    layoutPort.cancelPreview(layoutPreview.id);
    setLayoutPreview(null);
    setNotice("已取消预览；白板未修改。");
    layoutTrigger.current?.focus({ preventScroll: true });
  }, [layoutPort, layoutPreview]);
  const beginEditing = useCallback((id: string, returnFocus?: HTMLElement) => {
    const object = readObjects(doc).find(candidate => candidate.id === id);
    if (!object) return;
    setSelected([id]);
    if (object.locked || mutationBlocked) return;
    setEditing({ id, initial: object.text, returnFocus });
  }, [doc, mutationBlocked]);
  const beginCreatedEditing = useCallback((id: string, initial: string) => {
    const previous = pendingCreatedEdits.current.get(id); if (previous) clearTimeout(previous);
    pendingCreatedEdits.current.set(id, setTimeout(() => {
      pendingCreatedEdits.current.delete(id);
      const exists = readObjects(doc).some((candidate) => candidate.id === id);
      if (!exists) { setSelected((current) => current.filter((candidate) => candidate !== id)); setEditing((current) => current?.id === id ? null : current); }
    }, 5_000));
    setSelected([id]); setEditing({ id, initial });
  }, [doc]);

  const createStickyAt = useCallback((point: Point, variant: StickyVariant = "square", text = "", color = stickyColor, inherited?: { source: WhiteboardObject; geometry: WhiteboardObject["geometry"] }) => {
    if (readOnly) { setNotice("当前白板为只读，不能创建便利贴。"); return null; }
    const id = crypto.randomUUID(), size = stickySize(variant);
    const envelope = createStickyBatchEnvelope({ boardId, clientId, gestureId: crypto.randomUUID(), variant, sizing: "fixed", color:{custom:color}, items: [{ id, text, geometry: topLeft(point, size.width, size.height) }] });
    if (inherited) {
      const { source, geometry } = inherited;
      if (source.locked || source.hidden) return null;
      envelope.commands = envelope.commands.map(command => command.type === "create" ? { ...command, object: { ...command.object, geometry: { ...geometry }, style: { ...source.style }, parentId: source.parentId, extensionData: { ...command.object.extensionData, thinkingInput: structuredClone(source.extensionData?.thinkingInput ?? command.object.extensionData?.thinkingInput) } } } : command);
    }
    if (!dispatchEnvelope(envelope)) return null; setCreationTool(null); setTool("select"); beginCreatedEditing(id, text); return id;
  }, [beginCreatedEditing, boardId, clientId, dispatchEnvelope, readOnly, stickyColor]);
  const createTextAt = useCallback((point: Point, preset: TextStylePreset = "body", text = "") => {
    if (readOnly) { setNotice("当前白板为只读，不能创建文字。"); return null; }
    const id = crypto.randomUUID(), attributes = boardTextAttributes("text", { preset });
    const object: WhiteboardObject = { id, schemaVersion: 1, kind: "text", geometry: topLeft(point, preset === "title" ? 480 : 320, preset === "caption" ? 56 : 96), text, style: { color: attributes.color, fontSize: attributes.fontSize }, parentId: null, orderKey: "", extensionData: { thinkingInput: { text: attributes } } };
    if (!execute([{ type: "create", object }])) return null; setCreationTool(null); setTool("select"); beginCreatedEditing(id, text); return id;
  }, [beginCreatedEditing, execute, readOnly]);
  const createContentAt = useCallback((point: Point, content: BoardContentData, text = "", select = true) => {
    const id = crypto.randomUUID();
    const isShape = content.type === "shape";
    const size = content.type === "image" ? fitBoardImageSize(content, BOARD_IMAGE_INSERT_BOUNDS) : isShape ? { width: 220, height: 150 } : BOARD_CARD_INSERT_SIZE;
    const geometry = content.type === "drawing" ? drawingPointBounds(content.strokes.flatMap(stroke => stroke.points)) : topLeft(point, size.width, size.height);
    const contentTitle = content.type === "tile" || content.type === "web-tile" || content.type === "table"
      ? content.title ?? ""
      : content.type === "icon" || content.type === "template"
        ? content.name
        : "";
    const title = text || contentTitle;
    const envelope = createContentObjectEnvelope({ boardId, clientId, gestureId: crypto.randomUUID(), id, geometry, text: title, style: { fill: isShape ? "#FFFFFF" : "#FAFAFA", stroke: "#27272A", color: "#18181B", fontSize: 18 }, orderKey: `${Date.now().toString(36)}-${id}`, content });
    if (!dispatchEnvelope(envelope)) return null;
    if (select) setSelected([id]);
    return id;
  }, [boardId, clientId, dispatchEnvelope]);
  const createShapeAt = useCallback((point: Point, variant: BoardShapeVariant) => { const id = createContentAt(point, { version: 1, type: "shape", variant, fill: "#FFFFFF", borderColor: "#27272A", borderWidth: 1, borderStyle: "solid", opacity: 1, radius: variant === "rounded-rectangle" ? 20 : 0, textColor: "#18181B", horizontalAlign: "center", verticalAlign: "middle" }); if(id){setCreationTool(null);setTool("select");} return id; }, [createContentAt]);
  const createStructuredAt = useCallback((point: Point, contentType: BoardStructuredKind) => {
    const defaults: Record<BoardStructuredKind, { title: string; description: string }> = {
      tile: { title: "新信息卡片", description: "双击编辑标题" }, "web-tile": { title: "网页链接", description: "粘贴 URL 后可预览" },
      table: { title: "数据表", description: "2 × 2 表格" }, icon: { title: "图标", description: "视觉标记" }, template: { title: "工作坊模板", description: "可复用的空间结构" },
    };
    const value = defaults[contentType];
    if (contentType === "template") {
      const instanceId = crypto.randomUUID();
      const tile = (title: string): Extract<CanonicalContentObject, { type: "tile" }> => ({ version: 1, type: "tile", tileType: "document", title, description: "模板实例", icon: null, coverAssetId: null, fields: [], tags: [], link: null, status: null, actions: [] });
      const content: Extract<CanonicalContentObject, { type: "template" }> = { version: 1, type: "template", templateId: "blank-workshop", name: value.title, versionId: "v1", parameters: {}, objects: ["目标", "想法", "下一步"].map((title, index) => ({ localId: `tile-${index + 1}`, geometry: { x: index * 205, y: 0, width: 180, height: 180, rotation: 0 }, text: title, content: tile(title) })) };
      const objectIds = Object.fromEntries(content.objects!.map((item) => [item.localId, `${instanceId}-${item.localId}`]));
      if (dispatchEnvelope(instantiateTemplateEnvelope({ boardId, clientId, gestureId: instanceId, instanceId, template: content, objectIds, x: point.x - 250, y: point.y - 40 }))) setSelected(Object.values(objectIds));
      return instanceId;
    }
    const content: CanonicalContentObject = contentType === "tile" ? { version: 1, type: "tile", tileType: "document", title: value.title, description: value.description, icon: null, coverAssetId: null, fields: [], tags: [], link: null, status: null, actions: [] }
      : contentType === "web-tile" ? { version: 1, type: "web-tile", url: "https://example.com/", title: value.title, description: value.description, imageUrl: null, siteName: null, fetchStatus: "pending" }
      : contentType === "table" ? { version: 1, type: "table", title: value.title, columns: [{ id: "name", name: "项目" }, { id: "status", name: "状态" }], rows: [{ id: "example", cells: { name: "示例", status: "进行中" } }] }
      : contentType === "icon" ? { version: 1, type: "icon", name: value.title, set: "lucide", color: "#18181B" }
      : { version: 1, type: "template", templateId: "blank-workshop", name: value.title, versionId: "v1", parameters: {} };
    return createContentAt(point, content, value.title);
  }, [boardId, clientId, createContentAt, dispatchEnvelope]);
  const defaultPanel = useCallback((mode: PanelMetadata["mode"], choice: BoardFrameChoice = frameChoice): PanelMetadata => panelForFrameChoice(choice,mode), [frameChoice]);
  const createPanelAt = useCallback((point: Point, mode: PanelMetadata["mode"] = "freeform") => {
    const id = crypto.randomUUID();
    if (executeSpatial({ type: "create-panel", id, text: FRAME_CHOICE_LABELS[frameChoice], geometry: topLeft(point, frameDimensions.width, frameDimensions.height), panel: defaultPanel(mode,frameChoice) })) setSelected([id]);
    return id;
  }, [defaultPanel, executeSpatial, frameChoice, frameDimensions.height, frameDimensions.width]);
  const createFromTool = useCallback((point: Point, requested = creationTool) => {
    if (mutationBlocked || !requested) return;
    let created: string | null = null;
    if (requested.kind === "sticky") created = createStickyAt(point, requested.variant, "", "color" in requested && typeof requested.color === "string" ? requested.color : stickyColor);
    else if (requested.kind === "text") created = createTextAt(point, requested.preset);
    else if (requested.kind === "shape") created = createShapeAt(point, requested.variant);
    else if (requested.kind === "content") created = createStructuredAt(point, requested.contentType);
    if (created) { setCreationTool(null); setTool("select"); }
  }, [mutationBlocked, createShapeAt, createStickyAt, createStructuredAt, createTextAt, creationTool, stickyColor]);
  const createStickyBatch = useCallback((lines: readonly string[], point: Point) => {
    const items = lines.map((text, index) => ({ id: crypto.randomUUID(), text, geometry: { x: point.x + (index % 5) * 204, y: point.y + Math.floor(index / 5) * 204, width: 180, height: 180, rotation: 0 } }));
    if (!dispatchEnvelope(createStickyBatchEnvelope({ boardId, clientId, gestureId: crypto.randomUUID(), sizing: "fixed", color:{custom:stickyColor}, items }))) return;
    setSelected(items.map((item) => item.id)); setNotice(`已用一次操作创建 ${items.length} 张便利贴。`);
  }, [boardId, clientId, dispatchEnvelope, stickyColor]);
  const { editPendingTopic } = mindmap;
  const commitEdit = useCallback((value: string, close = true): boolean => {
    if (!editing) return false;
    if (!readOnly && editPendingTopic(editing.id, value)) {
      if (close) setEditing(null); else setEditing({ ...editing, initial: value });
      return true;
    }
    const current = readObjects(doc).find((candidate) => candidate.id === editing.id);
    if (!current || current.locked || mutationBlocked) { setConflictedDraft(value); setEditing(null); setNotice("对象已删除、锁定或不可编辑。此次输入草稿已保留。"); return false; }
    if (current.text !== editing.initial && current.text !== value) { setConflictedDraft(value); setEditing(null); setNotice("输入期间对象已由其他人修改。已保留此次输入草稿，请核对后重新输入。"); return false; }
    const content = readContentObject(current);
    if (current.text !== value) {
      const rich = content?.type === "tile" || content?.type === "web-tile" || content?.type === "table" ? { ...content, title: value } : content?.type === "template" ? { ...content, name: value } : content?.type === "icon" ? { ...content, name: value } : null;
      if (rich ? !replaceContent(current.id, rich) : !execute([{ type: "text", id: current.id, ...textSplice(current.text, value) }])) return false;
    }
    if (close) setEditing(null); else setEditing({ ...editing, initial: value });
    return true;
  }, [doc, editPendingTopic, editing, execute, mutationBlocked, readOnly, replaceContent]);
  const continueSticky = useCallback((sourceId: string) => {
    const all = readObjects(doc);
    const source = all.find(candidate => candidate.id === sourceId && candidate.kind === "sticky");
    if (!source || source.locked || source.hidden || readOnly) return;
    const { geometry } = nextStickyPlacement(source.geometry, all.filter(candidate => candidate.kind === "sticky").map(candidate => candidate.geometry), 24);
    const metadata = source.extensionData?.thinkingInput as { sticky?: { variant?: StickyVariant } } | undefined;
    const center = { x: geometry.x + geometry.width / 2, y: geometry.y + geometry.height / 2 };
    const id = createStickyAt(center, metadata?.sticky?.variant ?? "square", "", source.style.fill ?? stickyColor, { source, geometry });
    if (id) {
      const next = revealBoardContent(viewport, frame.size, canonicalSceneBounds(geometry), chromeInsets);
      if (next !== viewport) setViewport(next);
    }
  }, [createStickyAt, doc, readOnly, stickyColor, viewport, frame.size, chromeInsets, setViewport]);
  const updateSticky = useCallback((id: string, patch: StickyStylePatch) => {
    const current = readObjects(doc).find(candidate => candidate.id === id && candidate.kind === "sticky");
    if (current && !current.locked && !current.hidden && !mutationBlocked) execute(stickyStyleCommands(current, patch));
  }, [doc, execute, mutationBlocked]);

  const updateTextStyle = useCallback((id: string, patch: Partial<TextAttributes>, resetPreset = false) => {
    const current = readObjects(doc).find(candidate => candidate.id === id && (candidate.kind === "text" || candidate.kind === "sticky"));
    if (!current || current.locked || current.hidden || mutationBlocked) return;
    try { execute(textStyleCommands(current, patch, resetPreset)); }
    catch { setNotice("文字样式未应用：链接仅支持 http(s)，数值需在允许范围内。"); }
  }, [doc, execute, mutationBlocked]);

  const applySharedStyle = (change: (objects: readonly WhiteboardObject[]) => WhiteboardCommand[]) => {
    if (mutationBlocked) return;
    const ids = new Set(selected);
    const current = readObjects(doc).filter(object => ids.has(object.id) && !object.hidden);
    if (current.length < 2 || current.length !== ids.size || current.some(object => object.locked)) {
      setNotice("请重新选择可编辑的对象，再应用共有样式。");
      return;
    }
    try {
      const commands = change(current);
      if (commands.length) execute(commands);
    } catch { setNotice("共有样式未应用，请检查颜色或文字格式后重试。"); }
  };

  const updateExperience = useCallback((id: string, experience: ObjectExperience) => {
    const current = readObjects(doc).find((candidate) => candidate.id === id); if (!current || readOnly) return;
    const previous = record(current.extensionData?.objectExperience);
    execute([{ type: "extension", id, key: "objectExperience", value: {
      ...previous, ...experience,
      reactions: { ...record(previous.reactions), ...experience.reactions },
      linkPreview: experience.linkPreview ? { ...record(previous.linkPreview), ...experience.linkPreview } : null,
    } }]);
  }, [doc, execute, readOnly]);

  const handleTransforms = useCallback((items: readonly { id: string; geometry: WhiteboardObject["geometry"]; parentId?: string | null }[], options?: { duplicate: boolean }): boolean => {
    if (mutationBlocked) { setNotice(layoutPreview ? "请先应用或取消当前布局预览。" : "当前白板为只读，不能修改。"); return false; }
    const current = new Map(readObjects(doc).map((candidate) => [candidate.id, candidate]));
    const movable = items.filter((item) => current.get(item.id) && !current.get(item.id)!.locked);
    if (!movable.length) { setNotice("所选对象均已锁定，没有可变换的对象。"); return false; }
    if (options?.duplicate) {
      const first = movable[0]!, before = current.get(first.id)!.geometry;
      const duplicated = duplicateRoots(movable.map((item) => item.id), { x: first.geometry.x - before.x, y: first.geometry.y - before.y });
      if (duplicated) setNotice(`已复制并移动 ${movable.length} 个对象；锁定对象保持不变。`);
      return duplicated;
    }
    if(movable.length===1){const item=movable[0]!,target=mindmapReparentTarget([...current.values()],item.id,item.geometry);if(target){void mindmap.run({action:"reparent",nodeId:item.id,newParentId:target});return true;}}
    try {
      const accepted = spatialPort.dispatch({ boardId, clientId, gestureId: crypto.randomUUID(), command: { type: "transform", items: movable.map((item) => ({ ...item, geometry: { ...item.geometry } })) }, preconditions: movable.map((item) => ({ id: item.id, geometry: current.get(item.id)!.geometry, parentId: current.get(item.id)!.parentId, locked: false })) });
      if (!accepted) { setNotice("操作未应用：命令通道尚未就绪，请重试。"); return false; }
      const skipped = items.length - movable.length;
      setNotice(skipped ? `已用一次操作更新 ${movable.length} 个对象；跳过 ${skipped} 个锁定对象。` : movable.length > 1 ? `已用一次操作更新 ${movable.length} 个对象。` : "对象位置已更新。");
      return Boolean(accepted.operationId);
    } catch (error) { setNotice(error instanceof Error && error.message === "OBJECT_LOCKED" ? "选择中有对象已锁定，整次变换未应用。" : error instanceof Error && error.message === "SPATIAL_COMMAND_REJECTED" ? "操作未应用：命令通道尚未就绪，请重试。" : "空间操作未应用：对象可能已变化，请重试。"); return false; }
  }, [boardId, clientId, doc, duplicateRoots, layoutPreview, mutationBlocked, spatialPort, mindmap]);
  const handleTransform = useCallback((id: string, geometry: WhiteboardObject["geometry"]): boolean => handleTransforms([{ id, geometry }]), [handleTransforms]);
  const deleteSelection = useCallback((connectors: "cascade" | "preserve-free" = "cascade") => {
    if (!selected.length) return;
    const object=selected.length===1?readObjects(doc).find(object=>object.id===selected[0]):undefined;
    if(object&&readMindmapMetadata(object)?.role==="node"){void mindmap.run({action:"delete-subtree",nodeId:object.id});return;}
    const active = document.activeElement;
    const host = chromeHost.current;
    const focusWasInSelection = active instanceof HTMLElement && host?.contains(active)
      && Boolean(active.closest("[data-board-selected-object-panel]"));
    if (executeSpatial({ type: "delete-objects", ids: [...selected], connectors })) {
      setSelected([]);
      if (focusWasInSelection) host?.focus({ preventScroll: true });
    }
  }, [chromeHost, executeSpatial, selected, doc, mindmap]);

  const completeConnector = useCallback((objectId: string, anchor: ConnectorAnchor, source = pendingConnector) => {
    if (!source) { setPendingConnector({ objectId, anchor }); setNotice("选择另一个对象的连接点完成连接。"); return; }
    if (source.objectId === objectId) { setPendingConnector(null); setNotice("连接线需要两个不同对象。"); return; }
    const connectorType = creationTool?.kind === "connector" ? creationTool.connectorType : "straight";
    const relationship: ConnectorRelationship = { from: source.objectId, to: objectId, fromAnchor: source.anchor, toAnchor: anchor, type: connectorType, startStyle: "none", endStyle: "arrow", lineStyle: "solid", label: "", semanticRelation: "" };
    const id = crypto.randomUUID();
    if (executeSpatial({ type: "create-connector", id, relationship })) { setSelected([id]); setNotice("已连接对象；可在关系面板补充标签和语义。"); }
    setPendingConnector(null);
  }, [creationTool, executeSpatial, pendingConnector]);

  const selectedObjects = useMemo(() => model.objects.filter(object => selectedIds.has(object.id) && !object.hidden), [model.objects, selectedIds]);
  const primary = selectedObjects[0];
  const selectedPanel = selectedObjects.length === 1 && primary?.kind === "frame" ? primary : null;
  const selectedConnector = selectedObjects.length === 1 && primary?.kind === "connector" ? primary : null;
  const panelMetadata = selectedPanel ? readPanelMetadata(selectedPanel) : null;
  const connectorRelationship = useMemo<ConnectorRelationship | null>(() => selectedConnector?.connector ? {
    ...(selectedConnector.connector.strokeWidth !== undefined ? { strokeWidth: selectedConnector.connector.strokeWidth } : {}),
    ...(selectedConnector.connector.route ? { route: selectedConnector.connector.route } : {}),
    ...(selectedConnector.connector.labelPosition ? { labelPosition: selectedConnector.connector.labelPosition } : {}),
    ...(selectedConnector.connector.fromOffset?{fromOffset:selectedConnector.connector.fromOffset}:{}),
    ...(selectedConnector.connector.toOffset?{toOffset:selectedConnector.connector.toOffset}:{}),
    ...(selectedConnector.connector.from ? { from: selectedConnector.connector.from } : { fromPoint: selectedConnector.connector.fromPoint! }),
    ...(selectedConnector.connector.to ? { to: selectedConnector.connector.to } : { toPoint: selectedConnector.connector.toPoint! }),
    fromAnchor: selectedConnector.connector.fromAnchor ?? "right", toAnchor: selectedConnector.connector.toAnchor ?? "left",
    type: selectedConnector.connector.type ?? "straight", startStyle: selectedConnector.connector.startStyle ?? "none",
    endStyle: selectedConnector.connector.endStyle ?? "arrow", lineStyle: selectedConnector.connector.lineStyle ?? "solid",
    label: selectedConnector.connector.label ?? selectedConnector.text, semanticRelation: selectedConnector.connector.semanticRelation ?? "",
  } : null, [selectedConnector]);
  const selectionLocked = selectedObjects.some((object) => object.locked);
  const allSelectionLocked = selectedObjects.length > 0 && selectedObjects.every((object) => object.locked);
  const sharedValue = <K extends keyof WhiteboardObject["geometry"]>(key: K): string => {
    const values = selectedObjects.map((object) => object.geometry[key]);
    return values.length && values.every((value) => value === values[0]) ? String(values[0]) : "混合";
  };
  const commandReason = (minimum = 1, rejectsLocked = true): string => readOnly ? "当前白板为只读" : selectedObjects.length < minimum ? `至少选择 ${minimum} 个对象` : rejectsLocked && selectionLocked ? "选择中包含锁定对象" : "";
  const updateConnector = (patch: Partial<ConnectorRelationship>) => selectedConnector && connectorRelationship ? executeSpatial({ type: "update-connector", id: selectedConnector.id, relationship: { ...connectorRelationship, ...patch } }, [{ id: selectedConnector.id, locked: false, connector: selectedConnector.connector }]) : false;
  const updatePanel = (patch: Partial<PanelMetadata>) => { if (selectedPanel && panelMetadata) executeSpatial({ type: "update-panel", id: selectedPanel.id, panel: { ...panelMetadata, ...patch } }); };

  const connectorGesture = useBoardConnectorGesture({ objects: model.objects, readLiveObjects: () => readObjects(doc), viewport, blocked: mutationBlocked, selectedId: selectedConnector?.id ?? null, host: () => chromeHost.current, execute: executeSpatial, onCreated: (id) => { setSelected([id]); setCreationTool(null); setTool("select"); setPendingConnector(null); }, onFailure: () => setNotice("连接线修改未被接受，请检查对象与访问权限。") });
  const cancelConnectorGesture = connectorGesture.cancel;
  useEffect(() => { if (creationTool?.kind !== "connector" || creationTool.connectorType !== "free") cancelConnectorGesture(); }, [creationTool, cancelConnectorGesture]);
  const selectedConnectorPath = useMemo(() => connectorRelationship ? connectorResolvedPath(connectorRelationship, model.objects) : null, [connectorRelationship, model.objects]);
  const { path: previewPath, relationship: previewRelationship, creating: creatingConnector, id: previewConnectorId, previewRevision } = connectorGesture;
  const connectorPreviewObjects = useMemo(() => {
    if (!previewPath || !previewRelationship || creatingConnector) return displayObjects;
    return displayObjects.map(object => object.id === previewConnectorId && object.connector
      ? { ...object, revision: object.revision + previewRevision, geometry: { ...previewPath.bounds, width: Math.max(1, previewPath.bounds.width), height: Math.max(1, previewPath.bounds.height), rotation: 0 }, connector: { ...previewRelationship, start: previewPath.start, end: previewPath.end } }
      : object);
  }, [creatingConnector, displayObjects, previewConnectorId, previewPath, previewRelationship, previewRevision]);

  const performUndo = useCallback(() => {
    if (mutationBlocked) return;
    if(mindmap.hasUndo()){void mindmap.undo();return;}
    const gestureId = crypto.randomUUID(), result = model.undo(gestureId);
    if (result === "undone") awaitingAck.current = { kind: "撤销", gestureId };
    setNotice(result === "undone" ? "撤销已在本地应用，正在等待服务器确认" : result === "conflict" ? "未撤销：当前画板与这次修改存在冲突，请核对后再操作。" : "没有可撤销的本地修改。");
  }, [model, mutationBlocked, mindmap]);
  const performRedo = useCallback(() => {
    if (mutationBlocked) return;
    if(mindmap.hasRedo()){void mindmap.redo();return;}
    const gestureId = crypto.randomUUID(), result = model.redo(gestureId);
    if (result) awaitingAck.current = { kind: "重做", gestureId };
    setNotice(result ? "重做已在本地应用，正在等待服务器确认" : "未重做：没有可重做的本地修改，或当前画板存在冲突。");
  }, [model, mutationBlocked, mindmap]);
  const continueSelectedWidget = useCallback(() => {
    if (mutationBlocked || selected.length !== 1) return false;
    const continuation = boardWidgetContinuation(readObjects(doc), selected[0]!, crypto.randomUUID(), crypto.randomUUID());
    if (!continuation || !execute(continuation.commands)) return false;
    setSelected([continuation.widgetId]); setCreationTool(null); setTool("select");
    setNotice("已用一次操作创建同类型对象并连接；新对象已选中。");
    return true;
  }, [doc, execute, mutationBlocked, selected]);
  const handleHistoryShortcut = useCallback((event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const isHistory = (event.metaKey || event.ctrlKey) &&
      (key === "z" || (key === "y" && event.ctrlKey && !event.metaKey && !event.shiftKey));
    if (!isHistory) return false;
    if (readOnly || layoutPreview) return true;
    event.preventDefault();
    const redo = key === "y" || event.shiftKey;
    // A receipt may arrive before the corresponding authoritative broadcast.
    if (mindmap.busy) { void (redo ? mindmap.redo() : mindmap.undo()); return true; }
    if (mutationBlocked) return true;
    connectorGesture.cancel();
    if (redo) performRedo(); else performUndo();
    return true;
  }, [readOnly, layoutPreview, mindmap, mutationBlocked, connectorGesture, performRedo, performUndo]);

  const bringToFrontDisabled = mutationBlocked || selectionLocked || selected.length === 0;
  const bringSelectionToFront = useCallback(() => {
    if (!bringToFrontDisabled) executeSpatial({ type: "layer", objectIds: selected, action: "bring-to-front" });
  }, [bringToFrontDisabled, executeSpatial, selected]);
  const ungroupSelection = useCallback(() => {
    if (mutationBlocked || selectionLocked || selected.length !== 1) return;
    const groupId = selected[0]!;
    const live = readObjects(doc);
    if (!live.some(object => object.id === groupId && object.kind === "group")) return;
    const released = live.filter(object => object.parentId === groupId && !object.hidden).map(object => object.id);
    if (!executeSpatial({ type: "ungroup", id: groupId })) return;
    setSelected(released);
    chromeHost.current?.focus({ preventScroll: true });
  }, [chromeHost, doc, executeSpatial, mutationBlocked, selected, selectionLocked]);

  const mindmapSelection = selected.length === 1 ? projectedObjects.find(object => object.id === selected[0]) : undefined;
  const mindmapSelectionMeta = mindmapSelection && readMindmapMetadata(mindmapSelection);
  const selectedMindmapTopic = mindmapSelectionMeta?.role === "node";
  const mindmapEditingMode = selectedMindmapTopic && tool === "select" && !creationTool && !layoutPreview;
  const selectedMindmapTree = mindmapEditingMode && mindmapSelectionMeta
    ? readMindmapTree(projectedObjects, mindmapSelectionMeta.treeId)
    : null;
  const canContinueMindmap = mindmap.canAddTopic && selectedMindmapTree !== null &&
    ![...selectedMindmapTree.nodes.values(), ...selectedMindmapTree.edges.values()].some(object => object.locked);
  const continueMindmap = useCallback((action: "add-child" | "add-sibling", nodeId: string) => {
    void runMindmapAction({ action, nodeId, id: crypto.randomUUID(), edgeId: crypto.randomUUID(), text: "新主题" });
  }, [runMindmapAction]);

  useEffect(() => { const keydown = (event: KeyboardEvent) => {
    if (!shouldHandleBoardShortcut(event, chromeHost.current)) return;
    if (event.target instanceof Node && chromeHost.current?.contains(event.target) && handleHistoryShortcut(event)) return;
    const key = event.key.toLowerCase();
    if (key === "escape") {
      event.preventDefault();
      if (layoutPreview) {
        cancelLayoutPreview();
        return;
      }
      if (event.target instanceof Element && event.target.closest('[data-board-chrome="draw-panel"]')) {
        chromeHost.current?.querySelector<HTMLButtonElement>('[data-testid="board-add-draw"]')?.focus({ preventScroll: true });
      }
      setCreationTool(null);
      setTool("select");
      setPendingConnector(null);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && key === "a") {
      if (event.defaultPrevented || event.isComposing || event.shiftKey || !(event.target instanceof Node) || !chromeHost.current?.contains(event.target)) return;
      event.preventDefault(); setSelected(boardSelectAllIds(model.objects, objects)); return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === "c") { if (selected.length) { event.preventDefault(); clipboard.current = [...selected]; setNotice("已复制到当前白板剪贴板"); } return; }
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === "v") { if (!readOnly && clipboard.current.length) { event.preventDefault(); duplicateRoots(clipboard.current); } return; }
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === "d") { if (!readOnly && selected.length) { event.preventDefault(); duplicateRoots(selected); } return; }
    if ((event.metaKey || event.ctrlKey) && key === "g") {
      event.preventDefault();
      if (event.shiftKey) ungroupSelection();
      else if (selected.length > 1) {
        const id = crypto.randomUUID();
        if (executeSpatial({ type: "group", id, objectIds: selected })) setSelected([id]);
      }
      return;
    }
    const target = event.target instanceof HTMLElement ? event.target : null;
    const canvasOwned = target === chromeHost.current || Boolean(target?.closest('[data-testid="board-fabric-surface"]') && (target.tagName === "CANVAS" || target.dataset.testid === "board-fabric-surface"));
    if (event.metaKey || event.ctrlKey) {
      if (canvasOwned && tool === "select" && !creationTool && !event.shiftKey && key === "arrowup" && !bringToFrontDisabled) {
        event.preventDefault();
        bringSelectionToFront();
      }
      return;
    }
    if (canvasOwned && tool === "select" && !creationTool && !mutationBlocked && !selectionLocked
      && event.shiftKey && selected.length > 1 && BOARD_SELECTION_NUDGE.has(key)) {
      event.preventDefault();
      const delta = BOARD_SELECTION_NUDGE.get(key)!;
      const selectedIds = new Set(selected);
      const items = readObjects(doc).filter(item => selectedIds.has(item.id));
      if (items.length === selected.length && items.every(item => !item.locked && !item.hidden)) {
        handleTransforms(items.map(item => ({
          id: item.id,
          geometry: { ...item.geometry, x: item.geometry.x + delta.x, y: item.geometry.y + delta.y },
        })));
      }
      return;
    }
    if (canvasOwned && mindmapEditingMode && mindmapSelection && mindmapSelectionMeta && !editing &&
      !event.shiftKey && !event.altKey && isMindmapTopicKey(event.key)) {
      const intent = mindmapTopicIntent(event.key, mindmapSelection.id, mindmapSelectionMeta.treeId, projectedObjects, hiddenMindmapIds);
      if (intent.type === "select" || intent.type === "stay") {
        event.preventDefault();
        if (intent.type === "select") { setSelected([intent.id]); revealMindmapTopic(intent.id, projectedObjects.find(object => object.id === intent.id)); }
      } else if (intent.type === "rename") {
        if (!mutationBlocked && !mindmapSelection.locked) { event.preventDefault(); beginEditing(mindmapSelection.id, target ?? undefined); }
      } else {
        event.preventDefault();
        if (canContinueMindmap && !event.repeat) continueMindmap(intent.type, mindmapSelection.id);
      }
      return;
    }
    if (canvasOwned && !event.shiftKey && key === "tab" && continueSelectedWidget()) { event.preventDefault(); return; }
    if (canvasOwned && !event.shiftKey && (key === "delete" || key === "backspace") && selected.length) { event.preventDefault(); if (!mutationBlocked) deleteSelection(); return; }
    // Topic mode owns canvas composition keys. The toolbar and explicit
    // navigation tools can still switch back to ordinary board editing.
    if (canvasOwned && mindmapEditingMode && ["n", "t", "s", "p", "l", "e"].includes(key)) return;
    if (event.shiftKey && key !== "n") return;
    if (mutationBlocked && (["sticky", "text", "shape", "pen", "connector", "eraser"] as string[]).includes(BOARD_TOOL_SHORTCUTS[key as keyof typeof BOARD_TOOL_SHORTCUTS])) { event.preventDefault(); return; }
    if (key === "v") { setTool("select"); setCreationTool(null); } else if (key === "h" || (canvasOwned && event.code === "Space")) { event.preventDefault(); setTool("hand"); setCreationTool(null); } else if (key === "n" && event.shiftKey) { event.preventDefault(); if (!readOnly) setBulk(""); } else if (key === "n") { event.preventDefault(); const requested = { kind: "sticky", variant: "square" } as const; setTool("select"); setCreationTool(requested); } else if (key === "t") { event.preventDefault(); const requested = { kind: "text", preset: "body" } as const; setTool("select"); setCreationTool(requested); } else if (key === "s") { event.preventDefault(); const requested = { kind: "shape", variant: "rounded-rectangle" } as const; setTool("select"); setCreationTool(requested); } else if (key === "p") { event.preventDefault(); setDrawChoice("pen"); setDrawAppearance(drawingChoiceStyle("pen")); setCreationTool(null); setTool("draw-pen"); } else if (key === "l") { event.preventDefault(); setTool("select"); setCreationTool({kind:"connector",connectorType:"straight"}); } else if (key === "e") { event.preventDefault(); setDrawChoice("eraser"); setDrawAppearance(drawingChoiceStyle("eraser")); setCreationTool(null); setTool("erase"); }

  }; window.addEventListener("keydown", keydown); return () => window.removeEventListener("keydown", keydown); }, [centerPoint, chromeHost, connectorGesture, continueSelectedWidget, deleteSelection, createPanelAt, createShapeAt, createStickyAt, createTextAt, duplicateRoots, executeSpatial, model.objects, objects, mutationBlocked, readOnly, selected, viewport, mindmap, doc, handleHistoryShortcut, bringSelectionToFront, bringToFrontDisabled, creationTool, tool, ungroupSelection, layoutPreview, cancelLayoutPreview, handleTransforms, selectionLocked, beginEditing, editing, hiddenMindmapIds, revealMindmapTopic, serverRevision, mindmapEditingMode, mindmapSelection, mindmapSelectionMeta, projectedObjects, canContinueMindmap, continueMindmap]);

  const editingObject = editing ? projectedObjects.find((candidate) => candidate.id === editing.id) : undefined;
  const editingMindmap = editingObject && readMindmapMetadata(editingObject)?.role === "node";
  const mindmapContinuation = editingMindmap && editing?.id === mindmapSelection?.id && canContinueMindmap && editingObject
    ? {
        Tab: () => continueMindmap("add-child", editingObject.id),
        Enter: editingObject.id === mindmapSelectionMeta?.treeId ? undefined : () => continueMindmap("add-sibling", editingObject.id),
      }
    : undefined;
  const editingFabricObject = editing ? objects.find((candidate) => candidate.id === editing.id) : undefined;
  const actorId = currentUserId ?? clientId;
  const commentReadOnly=commentsReadOnly||role==="viewer";
  const objectThreads = commentObjectId ? commentThreads.filter((thread) => thread.objectId === commentObjectId) : [];
  const mentions = () => mentionIds.map((userId) => ({ userId }));
  const commentAction = async (command: WhiteboardCommentCommand) => {
    const submittedDraft = commentBody;
    setCommentPending(true);
    setNotice("正在等待服务器确认评论…");
    try {
      const accepted = await dispatchBoardCommentCommand(boardId, command);
      commentResponseGeneration.current++;
      setCommentThreads(current => {
        const changed = new Map(accepted.threads.map(thread => [thread.id, thread]));
        return [...current.filter(thread => !changed.has(thread.id)), ...accepted.threads];
      });
      if (command.type === "create-comment" || command.type === "reply") {
        updateCommentDraft(current => current.body === submittedDraft &&
          current.mentionIds.length === command.mentions.length &&
          current.mentionIds.every((id, index) => id === command.mentions[index]?.userId)
          ? emptyCommentDraft : current);
      }
      setNotice(accepted.replayed ? "评论已由服务器确认（重复请求未重复执行）。" : "评论已由服务器持久化并确认。");
    } catch (error) {
      const conflict = error instanceof Error && (error.message === "COMMENT_CONFLICT" || error.message === "http_409");
      setNotice(conflict ? "评论已被其他成员更新，请核对后重试。" : "评论尚未得到服务器确认，请保持内容后重试。");
    } finally {
      setCommentPending(false);
    }
  };
  const commitVerifiedImage = useCallback(async (verified: VerifiedBoardImage, fileName: string, point: Point, targetId?: string, targetState?: string, signal?:AbortSignal, select = true) => {
    if (imageMutationBlocked.current || signal?.aborted || imageScopeRef.current !== imageScope) return false;
    const replacement = () => {
      const object = targetId ? readStoredObject(doc, targetId) : undefined;
      const initial = object ? readContentObject(object) : null;
      if (!object || object.locked || object.hidden || initial?.type !== "image" || JSON.stringify(object) !== targetState) {
        throw new Error("IMAGE_TARGET_UNAVAILABLE");
      }
      return { object, initial };
    };
    if (targetId) replacement();
    if (!imageSession) throw new Error("IMAGE_ASSET_UNAVAILABLE");
    const metadata = await imageSession.upload(verified.blob, fileName, signal);
    if (signal?.aborted || imageMutationBlocked.current || imageScopeRef.current !== imageScope) return false;
    const target = targetId ? replacement() : null;
    const previous = target?.initial;
    const sameAsset = previous?.assetId === metadata.assetId;
    const content: Extract<CanonicalContentObject, { type: "image" }> = {
      version: 1, type: "image", status: "ready", ...metadata, sourceUrl: null,
      crop: sameAsset && previous ? previous.crop : { x: 0, y: 0, width: 1, height: 1 },
      opacity: previous?.opacity ?? 1, borderColor: previous?.borderColor ?? "#FFFFFF",
      borderWidth: previous?.borderWidth ?? 0, cornerRadius: previous?.cornerRadius ?? 0,
      fileName, replacementOf: targetId ?? null, failureCode: null, retryCount: 0,
    };
    let accepted: boolean;
    if (target) {
      const { object, initial } = target;
      const commands: WhiteboardCommand[] = [{ type: "extension", id: object.id, key: "contentObject", value: content }];
      if (!sameAsset) {
        const size = fitBoardImageSize(content, object.geometry);
        const origin = scenePointFromLocal(object.geometry, {
          x: (object.geometry.width - size.width) / 2,
          y: (object.geometry.height - size.height) / 2,
        });
        commands.push({ type: "geometry", id: object.id, geometry: { ...origin, ...size, rotation: object.geometry.rotation } });
      }
      if (object.text === initial.fileName && object.text !== fileName) {
        commands.push({ type: "text", id: object.id, index: 0, deleteCount: object.text.length, insert: fileName });
      }
      accepted = execute(commands);
    } else accepted = Boolean(createContentAt(point, content, fileName, select));
    if (accepted) setNotice("图片已持久化，正在同步到白板。");
    return accepted;
  }, [createContentAt, doc, execute, imageSession, imageScope]);
  const imageUpload = useBoardImageUpload({ blocked: mutationBlocked, scope: imageScope, commit: (image, name, request, signal) => commitVerifiedImage(image, name, request.point, request.targetId, request.targetState, signal), onSuccess: () => { setImageDialog(null); setCreationTool(null); setTool("select"); } });
  const openImageDialog = useCallback(() => {
    if (mutationBlocked || imageUpload.busy) return;
    const active = document.activeElement;
    const origin = active instanceof HTMLElement && chromeHost.current?.contains(active) ? active : undefined;
    imageUpload.clear();
    setImageDialog({ origin });
  }, [mutationBlocked, imageUpload, chromeHost]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "i" || event.shiftKey || event.metaKey || event.ctrlKey || !shouldHandleBoardShortcut(event, chromeHost.current)) return;
      event.preventDefault();
      openImageDialog();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [chromeHost, openImageDialog]);
  const importImages = (files: readonly File[], point = centerPoint(viewport), targetId?: string) => {
    if (mutationBlocked || imageUpload.busy || !files.length) return;
    setImageDialog(current => ({ targetId, origin: current?.origin }));
    const targetState = targetId ? JSON.stringify(readObjects(doc).find(object => object.id === targetId)) : undefined;
    // Small screen-space offsets leave every uploaded image visible at any zoom.
    const gap = 24 / viewport.zoom;
    void imageUpload.uploadBatch((targetId ? files.slice(0, 1) : files).map((source, index) => ({ source, point: { x: point.x + index * gap, y: point.y + index * gap }, targetId, targetState })));
  };
  const importImage = (file: File, point = centerPoint(viewport), targetId?: string) => importImages([file], point, targetId);
  const handlePaste = (event: ClipboardEvent<HTMLElement>) => {
    if (readOnly || isEditableTarget(event.target)) return;
    const images = Array.from(event.clipboardData.files ?? []).filter(file => isBoardImageFile(file));
    if (images.length) { event.preventDefault(); importImages(images); return; }
    const text = event.clipboardData.getData("text/plain");
    if (!text.trim()) return;
    try {
      const parsed = parseThinkingPaste(text);
      event.preventDefault();
      const point = centerPoint(viewport);
      if (text.includes("\n")) {
        const active = document.activeElement;
        pasteDialogOrigin.current = active instanceof HTMLElement && event.currentTarget.contains(active) ? active : null;
        setPasteChoice({ text, point });
      } else createTextAt(point, "body", parsed.text);
    } catch { /* Preserve normal paste. */ }
  };
  const droppedUploads = useBoardDropUpload({
    scope: imageScope,
    readOnly,
    upload: async (file, point, signal) => {
      if (isBoardImageFile(file)) {
        const mime = boardImageFileMime(file);
        if (!mime) throw new Error("IMAGE_FORMAT_INVALID");
        const verified = await verifyBoardImageBytes(file, mime, undefined, signal);
        if (!await commitVerifiedImage(verified, boardImageFileName(file, mime), point, undefined, undefined, signal, false)) throw new Error("IMAGE_COMMIT_REJECTED");
        return;
      }
      const content = await uploadBoardFile(boardId, file, signal);
      if (signal.aborted || imageScopeRef.current !== imageScope) return;
      if (imageMutationBlocked.current || !createContentAt(point, content, content.title ?? file.name, false)) throw new Error("FILE_COMMIT_REJECTED");
    },
  });
  const handleFileDrop = (event: DragEvent<HTMLElement>) => {
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (event.defaultPrevented || !files.length) return;
    event.preventDefault();
    if (mutationBlocked) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const point = { x: (event.clientX - bounds.left - viewport.panX) / viewport.zoom, y: (event.clientY - bounds.top - viewport.panY) / viewport.zoom };
    const { clientX, clientY } = event;
    const space = bounds.width > 0 && bounds.height > 0 ? {
      left: (clientX - bounds.left) / viewport.zoom,
      right: (bounds.right - clientX) / viewport.zoom,
      above: (clientY - bounds.top) / viewport.zoom,
      below: (bounds.bottom - clientY) / viewport.zoom,
    } : undefined;
    droppedUploads.add(files, point, space);
  };
  const cursorFrame = useBoardPointerFrame(onAwareness ? sample => {
    const bounds = sample.surface.getBoundingClientRect();
    const cursor = {
      x: (sample.clientX - bounds.left - viewport.panX) / viewport.zoom,
      y: (sample.clientY - bounds.top - viewport.panY) / viewport.zoom,
    };
    onAwareness(cursor, selected, editing?.id ?? null, { viewport: viewportPresence(), presenting, followingActorId }, {
      pointerType: sample.pointerType, pressure: sample.pressure, tiltX: sample.tiltX, tiltY: sample.tiltY,
      roomIdentity: null, reconnectToken: null,
    });
  } : undefined);
  const selectedObject = selected.length === 1 ? model.objects.find((object) => object.id === selected[0] && !object.hidden) : undefined;
  const selectedContent = selectedObject ? readContentObject(selectedObject) : null;
  const prepareObjectAction = () => {
    if (!layoutPreview) return;
    layoutPort.cancelPreview(layoutPreview.id);
    setLayoutPreview(null);
  };
  const [imageCrop, setImageCrop] = useState<{ id: string; origin: HTMLElement; doc: typeof doc } | null>(null);
  const selectedImage = selectedContent?.type === "image" ? selectedContent : null;
  const cropSource = selectedImage ? (imageSession?.get(selectedImage.assetId) ?? getBoardSessionImageAsset(selectedImage.assetId))?.objectUrl : undefined;
  const selectedImageMetadata = durableBoardImageMetadata(selectedImage);
  const imageLoadStatus = selectedImageMetadata ? imageQueue?.status(selectedImageMetadata.assetId) : undefined;
  const cropDisabled = mutationBlocked || selectedObject?.locked === true || !cropSource;
  const openCrop = (origin: HTMLElement) => {
    if (selectedObject && !cropDisabled) setImageCrop({ id: selectedObject.id, origin, doc });
  };
  const activeCrop = imageCrop?.id === selectedObject?.id && imageCrop?.doc === doc && !cropDisabled ? imageCrop : null;
  useEffect(() => {
    if (imageCrop && !activeCrop) setImageCrop(null);
  }, [imageCrop, activeCrop]);
  const selectedFile = boardFileMetadata(selectedContent);
  const [filePreview, setFilePreview] = useState<{
    scope: typeof imageScope; id: string; content: CanonicalContentObject; metadata: NonNullable<typeof selectedFile>; origin?: HTMLElement;
  } | null>(null);
  const openFilePreview = (object: WhiteboardObject, origin?: HTMLElement) => {
    const content = readContentObject(object);
    const metadata = boardFileMetadata(content);
    if (content && metadata) setFilePreview({ scope: imageScope, id: object.id, content, metadata, origin });
  };
  const currentFilePreview = filePreview?.scope === imageScope ? filePreview : null;
  const captureFileThumbnail = useCallback((thumbnail: HTMLCanvasElement) => {
    if (!currentFilePreview || imageScopeRef.current !== currentFilePreview.scope) return;
    setFileThumbnails(previous => {
      const tiles = new Map(previous?.scope === currentFilePreview.scope ? previous.tiles : undefined);
      tiles.delete(currentFilePreview.metadata.assetId);
      tiles.set(currentFilePreview.metadata.assetId, thumbnail);
      if (tiles.size > 32) {
        const oldest = tiles.keys().next();
        if (!oldest.done) tiles.delete(oldest.value);
      }
      return { scope: currentFilePreview.scope, tiles };
    });
  }, [currentFilePreview]);
  useEffect(() => { setFileThumbnails(null); }, [imageScope]);
  useEffect(() => {
    if (!filePreview) return;
    const current = readStoredObject(doc, filePreview.id);
    if (filePreview.scope !== imageScope || !current || current.hidden || boardFileMetadata(readContentObject(current))?.assetId !== filePreview.metadata.assetId) setFilePreview(null);
  }, [doc, filePreview, imageScope, model.objects]);
  const selectedContentLabel = selectedFile ? boardFilePreviewFormat(selectedFile).label : selectedContent?.type === "shape" ? "形状" : selectedContent?.type === "image" ? "图片" : selectedContent?.type === "drawing" ? "绘图" : selectedContent?.type === "tile" ? "信息卡片" : selectedContent?.type === "web-tile" ? "网页卡片" : selectedContent?.type === "table" ? "表格" : selectedContent?.type === "icon" ? "图标" : "模板";
  const selectedContentQuickActions = selectedObject && selectedContent ? <div role="toolbar" aria-label={`${selectedContentLabel}快捷操作`} className="flex min-w-max items-center gap-1.5 px-1">
    <span className="px-1 text-11 font-medium text-muted-foreground">{selectedContentLabel}</span>
    {selectedContent.type === "shape" ? <div role="group" aria-label="形状快捷颜色" className="flex items-center gap-1">{["#F8D76E", "#F9A8D4", "#93C5FD", "#86EFAC", "#C4B5FD"].map((fill) => <button key={fill} type="button" aria-label={`填充色 ${fill}`} aria-pressed={selectedContent.fill === fill} className="h-7 w-7 shrink-0 rounded-full border border-border transition-transform hover:scale-110" style={{ background: fill }} onClick={() => replaceContent(selectedObject.id, { ...selectedContent, fill })} />)}</div> : null}
    {selectedContent.type === "image" ? <Button size="sm" variant="ghost" className="h-9 shrink-0" disabled={cropDisabled} onClick={event => openCrop(event.currentTarget)}>裁剪</Button> : null}
    {selectedContent.type === "drawing" ? <Button size="sm" variant="ghost" className="h-9 shrink-0" onClick={() => replaceContent(selectedObject.id, { ...selectedContent, strokes: selectedContent.strokes.map((stroke) => stroke.tool === "eraser" ? stroke : { ...stroke, color: stroke.color === "#18181B" ? "#2563EB" : "#18181B" }) })}>笔色</Button> : null}
    {selectedFile ? <><Button size="sm" variant="ghost" className="h-9 shrink-0" onClick={event => openFilePreview(selectedObject, event.currentTarget)}>预览</Button><Button size="sm" variant="ghost" className="h-9 shrink-0" onClick={() => void downloadBoardFile(boardId, selectedContent).catch(() => setNotice("文件暂时无法下载，请检查网络与访问权限。"))}><Download className="mr-1 h-4 w-4" />下载</Button></> : selectedContent && ["tile", "web-tile", "table", "icon", "template"].includes(selectedContent.type) ? <Button size="sm" variant="ghost" className="h-9 shrink-0" disabled={mutationBlocked || selectedObject.locked} onClick={() => beginStructuredEdit()}>编辑</Button> : null}
    <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label="评论" title="评论" onClick={() => setCommentObjectId(selectedObject.id)}>评论</Button>
    <Button size="icon" variant="ghost" className="ml-auto h-9 w-9 shrink-0" aria-label="复制对象" title="复制对象" disabled={readOnly || selectedObject.locked === true} onClick={() => { prepareObjectAction(); duplicateRoots([selectedObject.id]); }}><Copy className="h-4 w-4" /></Button>
    <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-destructive" aria-label="删除对象" title="删除对象" disabled={readOnly || selectedObject.locked === true} onClick={() => { prepareObjectAction(); deleteSelection(); }}><Trash2 className="h-4 w-4" /></Button>
  </div> : null;
  const contextObject = !selectedMindmapTopic && selected.length === 1 && !selectedContent && !selectedPanel && !selectedConnector ? model.objects.find((candidate) => candidate.id === selected[0] && !candidate.hidden && (!candidate.locked || candidate.kind === "sticky")) : undefined;
  const viewingSticky = model.objects.find(object => object.id === viewingStickyId && object.kind === "sticky");
  const stickyFontRevision = useStickyFontRevision();
  const contextStickyOverflow = useMemo(() => {
    void stickyFontRevision;
    const object = objects.find(item => item.id === selected[0] && item.kind === "sticky");
    if (!object) return false;
    return layoutStickyText({ text: object.content.text, width: object.geometry.width, height: object.geometry.height, variant: object.sticky?.variant ?? "square", padding: object.sticky?.textPadding ?? BOARD_FABRIC_VISUAL.sticky.padding, fontSize: object.style.fontSize ?? 20, minimumFontSize: stickyMinimumFontSize(), verticalAlignment: object.style.verticalAlignment }, fabricStickyTextMeasure({ fontFamily: object.style.fontFamily ?? BOARD_FABRIC_VISUAL.fontFamily, fontWeight: object.style.bold ? 700 : 400, fontStyle: object.style.italic ? "italic" : "normal", lineHeight: object.style.lineHeight ?? 1.3 })).overflow;
  }, [selected, objects, stickyFontRevision]);
  const commitDrawing = (drawingTool: DrawingTool, points: Array<{ x: number; y: number; pressure: number }>, completedAppearance?: BoardDrawAppearance, targetObjectIds?: readonly string[]) => {
    const selectedDrawingTool = drawChoice === "pencil" ? "pen" : drawChoice;
    const style = drawingTool === "eraser" ? drawingToolStyle(drawingTool) : completedAppearance ?? (selectedDrawingTool !== drawingTool ? drawingToolStyle(drawingTool) : { ...drawingToolStyle(drawingTool), ...drawAppearance });
    const draft: DrawingStroke = { id: crypto.randomUUID(), tool: drawingTool, points, ...style, ...(drawingTool === "eraser" && selectedContent?.type === "drawing" ? { erases: selectedContent.strokes.filter((item) => item.tool !== "eraser").map((item) => item.id) } : {}) };
    if(drawingTool==='eraser'){
      if(mutationBlocked)return;
      try{
        const commands:WhiteboardCommand[]=[];
        for(const object of readObjects(doc)){
          const content=readContentObject(object);if(object.kind!=='drawing'||object.hidden||object.locked||content?.type!=='drawing'||targetObjectIds&&!targetObjectIds.includes(object.id))continue;
          const erases=eraserTargetStrokeIds(object.geometry,content.strokes,draft);if(!erases.length)continue;
          const intrinsic=worldStrokeToDrawingSpace(object.geometry,content.strokes,{...draft,erases});
          const stroke=fitDrawingStrokeToExtensionBudget(content.strokes,intrinsic);
          commands.push({type:'geometry',id:object.id,geometry:geometryForAppendedDrawingStroke(object.geometry,content.strokes,stroke)},{type:'extension',id:object.id,key:'contentObject',value:{...content,strokes:[...content.strokes,stroke]}});
        }
        if(commands.length)execute(commands);else setNotice('橡皮擦只作用于命中的绘图笔迹。');
      }catch{setNotice('擦除未应用：笔迹超过协作数据预算。');}
      return;
    }
    try {
      const existing = selectedContent?.type === "drawing" ? selectedContent.strokes : [];
      const intrinsicDraft = selectedObject && selectedContent?.type === "drawing"
        ? worldStrokeToDrawingSpace(selectedObject.geometry, existing, draft)
        : draft;
      const stroke = fitDrawingStrokeToExtensionBudget(existing, intrinsicDraft);
      if (selectedObject && selectedContent?.type === "drawing") {
        const content = { ...selectedContent, strokes: [...selectedContent.strokes, stroke] };
        const geometry = geometryForAppendedDrawingStroke(selectedObject.geometry, selectedContent.strokes, stroke);
        execute([
          { type: "geometry", id: selectedObject.id, geometry },
          { type: "extension", id: selectedObject.id, key: "contentObject", value: content },
        ]);
        return;
      }
      createContentAt(stroke.points[0]!, { version: 1, type: "drawing", strokes: [stroke] });
    } catch { setNotice("这条笔迹超过协作数据预算，请缩短笔画或拆成多次绘制。"); }
  };
  const beginStructuredEdit = () => {
    if (!selectedObject || mutationBlocked) return;
    const object = readStoredObject(doc, selectedObject.id);
    const restriction = structuredEditRestriction(object);
    if (restriction) { setNotice(restriction); return; }
    const content = object ? readContentObject(object) : null;
    if (!content || boardFileMetadata(content) || !["tile", "web-tile", "table", "icon", "template"].includes(content.type)) return;
    setStructuredDraft({ objectId: selectedObject.id, original: content as StructuredContent });
  };
  const saveStructuredEdit = (updated: StructuredContent) => {
    if (!structuredDraft || mutationBlocked) return "白板当前不可编辑，草稿已保留。";
    const object = readStoredObject(doc, structuredDraft.objectId);
    const restriction = structuredEditRestriction(object);
    if (restriction) return `${restriction}草稿已保留。`;
    const latest = object ? readContentObject(object) : null;
    if (boardFileMetadata(latest)) return "对象类型已更改，请关闭并重新打开。";
    const merged = mergeStructuredEdits(structuredDraft.original, updated, latest);
    if (!merged) return "该字段已被其他人修改或对象已删除。请复制需要保留的内容，重新打开后再编辑。";
    return replaceContent(structuredDraft.objectId, merged) ? null : "保存失败，草稿已保留。请确认编辑权限后重试。";
  };
  const selectionConnectorPath = selected.length === 1 && selectedConnector ? connectorGesture.path ?? selectedConnectorPath : null;
  const selectionBounds = selected.length ? chromeObjects.filter(object => selectedIds.has(object.id)).map(object => canonicalSceneBounds(selectionConnectorPath && object.id === selectedConnector?.id ? { ...selectionConnectorPath.bounds, rotation: 0 } : object.geometry)) : [];
  const selectionGeometry = selectionBounds.length ? {
    x: Math.min(...selectionBounds.map(bounds => bounds.left)),
    y: Math.min(...selectionBounds.map(bounds => bounds.top)),
    width: Math.max(...selectionBounds.map(bounds => bounds.right)) - Math.min(...selectionBounds.map(bounds => bounds.left)),
    height: Math.max(...selectionBounds.map(bounds => bounds.bottom)) - Math.min(...selectionBounds.map(bounds => bounds.top)),
  } : undefined;
  const selectionScreenBounds = selectionGeometry && projectBoardToolbarGeometry(selectionGeometry, viewport);
  const registerBoardMenu = useBoardMenuAvoidance(chromeHost, selectionGeometry && {
    left: selectionGeometry.x, top: selectionGeometry.y,
    right: selectionGeometry.x + selectionGeometry.width, bottom: selectionGeometry.y + selectionGeometry.height,
  }, viewport, chromeInsets, setViewport);
  const connectorControlLayoutKey = selectedConnector ? JSON.stringify([viewport.panX, viewport.panY, viewport.zoom, connectorGesture.path ?? selectedConnectorPath, connectorGesture.relationship ?? connectorRelationship]) : undefined;
  const selectionToolbarPosition = useBoardToolbarPosition(selectionGeometry,viewport,connectorControlLayoutKey);
  const selectionLayoutRef = useBoardMenuRef(selectionToolbarPosition.ref as React.RefObject<HTMLDivElement>, registerBoardMenu);
  const selectedObjectBounds = selectedObject ? canonicalSceneBounds(chromeObjects.find(object => object.id === selectedObject.id)?.geometry ?? selectedObject.geometry) : undefined;
  const contentToolbarPosition = useBoardToolbarPosition(selectedObjectBounds ? {
    x: selectedObjectBounds.left, y: selectedObjectBounds.top, width: selectedObjectBounds.width, height: selectedObjectBounds.height,
  } : undefined, viewport);
  const groupSelectionDisabled = mutationBlocked || selectionLocked || selected.length < 2;
  const groupSelection = () => {
    if (groupSelectionDisabled) return;
    const id = crypto.randomUUID();
    if (executeSpatial({ type: "group", id, objectIds: selected })) setSelected([id]);
  };
  const [inspectorTab, setInspectorTab] = useState<"actions" | "properties">("actions");
  const selectionActionContent = <><div className="mb-2 flex gap-2 border-b border-border pb-2"><Button size="icon" variant="ghost" aria-label="操作" title="操作" aria-pressed={inspectorTab === "actions"} onClick={() => setInspectorTab("actions")}><Layers aria-hidden className="size-5" /></Button><Button size="icon" variant="ghost" aria-label="精确属性" title="精确属性" data-testid="board-properties-open" aria-pressed={inspectorTab === "properties"} onClick={() => setInspectorTab("properties")}><SlidersHorizontal aria-hidden className="size-5" /></Button></div><div hidden={inspectorTab !== "actions"}>
      {selected.length === 1 && !contextObject ? <Button size="icon" variant="ghost" aria-label="评论" title="评论" onClick={() => setCommentObjectId(selected[0]!)}><MessageCircle aria-hidden className="size-5" /></Button> : null}
    {selected.length ? <div data-testid="board-spatial-toolbar" aria-describedby="board-command-availability" className="grid grid-cols-5 gap-1 [&_button]:min-h-11 [&_button]:px-0">
      <Button variant="ghost" aria-label="组合" title={commandReason(2) || "组合"} disabled={groupSelectionDisabled} onClick={groupSelection}><Group aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label="取消组合" title={readOnly ? "当前白板为只读" : selectionLocked ? "选择中包含锁定对象" : primary?.kind !== "group" ? "请选择一个组合对象" : "取消组合"} disabled={mutationBlocked || selectionLocked || selected.length !== 1 || primary?.kind !== "group"} onClick={ungroupSelection}><Ungroup aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label="上移一层" title={commandReason() || "上移一层"} disabled={readOnly || selectionLocked} onClick={() => executeSpatial({ type: "layer", objectIds: selected, action: "bring-forward" })}><ArrowUp aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label="置于顶层" title={commandReason() || t("englishCleanup.boardMenuBringToFrontKeys")} aria-keyshortcuts="Control+ArrowUp Meta+ArrowUp" disabled={bringToFrontDisabled} onClick={bringSelectionToFront}><ArrowUpToLine aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label="下移一层" title={commandReason() || "下移一层"} disabled={readOnly || selectionLocked} onClick={() => executeSpatial({ type: "layer", objectIds: selected, action: "send-backward" })}><ArrowDown aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label="置于底层" title={commandReason() || "置于底层"} disabled={readOnly || selectionLocked} onClick={() => executeSpatial({ type: "layer", objectIds: selected, action: "send-to-back" })}><ArrowDownToLine aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label={allSelectionLocked ? "解锁" : "锁定"} title={readOnly ? "当前白板为只读" : allSelectionLocked ? "解锁" : "锁定"} disabled={readOnly} onClick={() => executeSpatial({ type: "set-locked", objectIds: selected, locked: !allSelectionLocked })}>{allSelectionLocked ? <LockOpen aria-hidden className="size-5" /> : <Lock aria-hidden className="size-5" />}</Button>
      {selectionLocked && !allSelectionLocked && <Button type="button" variant="ghost" aria-label={t("englishCleanup.boardMenuUnlockSelected")} title={t("englishCleanup.boardMenuUnlockSelected")} data-testid="board-selection-unlock-locked"
        disabled={mutationBlocked} onClick={() => {
          const targets = readObjects(doc).filter(object => selected.includes(object.id) && object.locked && !object.hidden);
          if (targets.length) executeSpatial({ type: "set-locked", objectIds: targets.map(object => object.id), locked: false });
        }}>
        <LockOpen aria-hidden className="size-5" />
      </Button>}
      <Button variant="ghost" aria-label="复制副本" title={commandReason() || "复制副本"} disabled={readOnly || selectionLocked} data-testid="board-spatial-duplicate" onClick={() => duplicateRoots(selected)}><Copy aria-hidden className="size-5" /></Button>
      <Button variant="ghost" aria-label="删除并保留连接" title="删除并保留连接" disabled={readOnly || selectionLocked || selectedLayoutObjects.some(object => object.kind === "connector")} data-testid="board-delete-preserve-connectors" onClick={() => deleteSelection("preserve-free")}><Unlink2 aria-hidden className="size-5" /></Button>
      <Button variant="ghost" className="text-destructive" aria-label="删除" title="删除" disabled={readOnly || selectionLocked} onClick={() => { if (selectedPanel) setPanelDelete(selectedPanel.id); else deleteSelection(); }}><Trash2 aria-hidden className="size-5" /></Button>
      <span id="board-command-availability" data-testid="board-command-availability" className="sr-only">{readOnly ? "修改命令不可用：当前白板为只读。" : selectionLocked ? "部分命令不可用：选择中包含锁定对象。" : selected.length < 2 ? "组合不可用：至少选择 2 个对象。" : "当前选择可执行批量命令。"}</span>
    </div> : null}
</div><div hidden={inspectorTab !== "properties"}>{selected.length ? <aside data-testid="board-shared-properties" className="space-y-3" aria-label="所选对象共有属性">
      <h2 className="sr-only">{selected.length === 1 ? "对象属性" : `${selected.length} 个对象的共有属性`}</h2>
      {selected.length > 1 && <p className="sr-only">{t("englishCleanup.boardMenuNudgeSelection")}</p>}
    <p className="sr-only">{selectionLocked ? allSelectionLocked ? "全部对象已锁定" : "包含锁定对象；批量变换会跳过锁定对象" : "对象均可编辑"}</p>
      <div className="grid grid-cols-2 gap-2">
        {(["x", "y", "width", "height", "rotation"] as const).map((key) => <label key={key} className="flex items-center gap-1 text-muted-foreground" title={key.toUpperCase()}>{key === "rotation" ? <RotateCcw aria-hidden className="size-4 shrink-0" /> : key === "x" || key === "width" ? <MoveHorizontal aria-hidden className="size-4 shrink-0" /> : <MoveVertical aria-hidden className="size-4 shrink-0" />}<Input aria-label={`共有属性 ${key.toUpperCase()}`} readOnly value={sharedValue(key)} /></label>)}
      </div>
      <label className="grid gap-1"><span className="sr-only">类型</span><Input aria-label="共有属性 类型" readOnly value={selectedObjects.every((object) => object.kind === primary?.kind) ? primary?.kind ?? "" : "混合"} /></label>
    </aside> : null}
</div></>;
  const selectionActions = <BoardToolPopover key={selected.join(":")} label="更多操作" icon={MoreHorizontal} trigger={<Button variant="ghost" data-testid="board-inspector-actions" aria-label="更多操作" title="更多操作" className="min-h-11 min-w-11"><MoreHorizontal className="h-4 w-4"/></Button>}>{selectionActionContent}</BoardToolPopover>;
  const groupQuickAction = <Button type="button" variant="ghost" size="icon" className="h-11 w-11"
    data-testid="board-quick-ungroup" aria-label={t("englishCleanup.boardMenuUngroupAndSelect")} title={t("englishCleanup.boardMenuUngroupAndSelect")}
    disabled={mutationBlocked || selectionLocked} onClick={ungroupSelection}>
    <Ungroup aria-hidden className="h-4 w-4" />
  </Button>;
  const [contextMenu, setContextMenu] = useState<{ ids: string[]; x: number; y: number; source: HTMLElement } | null>(null);
  const openContext = (id: string | null, point: Point, source: HTMLElement) => {
    if (editing || layoutPreview || mindmap.busy) return;
    setCreationTool(null);
    setTool("select");
    connectorGesture.cancel();
    if (!id) {
      setSelected([]);
      setContextMenu(null);
      const globalActions = chromeHost.current?.querySelector<HTMLButtonElement>("[data-board-global-actions]");
      globalActions?.focus();
      if (globalActions?.getAttribute("aria-expanded") !== "true") globalActions?.click();
      return;
    }
    if (!model.objects.some(object => object.id === id && !object.hidden)) return;
    const ids = selected.includes(id) ? selected : [id];
    setSelected(ids);
    setInspectorTab("actions");
    setContextMenu({ ids, ...point, source });
  };
  const activeContext = contextMenu && contextMenu.ids.length === selected.length &&
    contextMenu.ids.every(id => selected.includes(id) && model.objects.some(object => object.id === id && !object.hidden)) ? contextMenu : null;
  useEffect(() => { if (contextMenu && !activeContext) setContextMenu(null); }, [activeContext, contextMenu]);
  const historyControls = <><Button variant="ghost" aria-label={t("englishCleanup.boardShortcutUndo")} aria-keyshortcuts={BOARD_UNDO_KEYS} title={`${t("englishCleanup.boardShortcutUndo")} (⌘ / Ctrl + Z)`} disabled={mutationBlocked} onClick={performUndo}><Undo2 aria-hidden="true" className="h-4 w-4" /></Button><Button variant="ghost" aria-label={t("englishCleanup.boardShortcutRedo")} aria-keyshortcuts={BOARD_REDO_KEYS} title={`${t("englishCleanup.boardShortcutRedo")} (⌘ / Ctrl + Shift + Z)`} disabled={mutationBlocked} onClick={performRedo}><Redo2 aria-hidden="true" className="h-4 w-4" /></Button></>;
  const placementCreationActive = creationTool?.kind === "sticky" || creationTool?.kind === "text" || creationTool?.kind === "shape";
  const creationOverlayActive=placementCreationActive||tool.startsWith("draw-")||tool==="erase"||(creationTool?.kind==="panel"||creationTool?.kind==="connector");
  useEffect(() => {
    if (selected.length < 2 || creationOverlayActive) setLayoutPickerOpen(false);
  }, [creationOverlayActive, selected.length]);
  const cancelPlacementForHeaderCommand = (target: EventTarget) => {
    if (placementCreationActive && target instanceof Element && target.closest('[data-board-chrome="header"] button:enabled')) setCreationTool(null);
  };
  return <BoardMenuPlacementContext.Provider value={registerBoardMenu}><section ref={chromeHost} tabIndex={-1} data-testid="collaborative-editor" data-board-editing-mode={mindmapEditingMode ? "mindmap" : "board"} className="relative h-full min-h-0 w-full overflow-clip bg-background text-foreground" onPaste={handlePaste} onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = mutationBlocked ? "none" : "copy"; } }} onDrop={handleFileDrop}
    onPointerMoveCapture={overlayNavigation.events.onPointerMoveCapture}
    onPointerUpCapture={overlayNavigation.events.onPointerUpCapture}
    onPointerCancelCapture={overlayNavigation.events.onPointerCancelCapture}
    onContextMenuCapture={overlayNavigation.events.onContextMenuCapture}
    onKeyDown={event => {
      // Non-modal popovers render outside the board DOM but keep their React owner.
      if (event.currentTarget.contains(event.target as Node) || !(event.target instanceof HTMLElement)) return;
      const popover = event.target.closest<HTMLElement>('[data-board-popover-placement]');
      if (popover && shouldHandleBoardPopoverHistory(event.nativeEvent, popover)) handleHistoryShortcut(event.nativeEvent);
    }}
    onKeyDownCapture={event => {
      if ((event.key === "ContextMenu" || event.key === "F10" && event.shiftKey) && !event.nativeEvent.isComposing && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && event.target instanceof HTMLElement) {
        const source = event.target;
        const objectId = source.closest<HTMLElement>('[data-testid="board-a11y-mirror"] li[data-object-id]')?.dataset.objectId;
        if (objectId || source === chromeHost.current || source.dataset.testid === "board-fabric-surface") {
          event.preventDefault();
          const bounds = source.getBoundingClientRect();
          openContext(objectId ?? selected[0] ?? null, {x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2}, source);
          return;
        }
      }
      if (event.key === "Enter" || event.key === " ") cancelPlacementForHeaderCommand(event.target);
    }}
    onPointerDownCapture={(event) => {
      if (event.button === 0) cancelPlacementForHeaderCommand(event.target);
      if (overlayNavigation.events.onPointerDownCapture(event)) return;
      if (event.button !== 0 || mutationBlocked || tool !== "select") return;
      const handle = (event.target as Element).closest<HTMLElement>("[data-testid^='connector-handle-']");
      const match = handle?.dataset.testid?.match(/^connector-handle-(.+)-(top|right|bottom|left)$/);
      if (creationTool?.kind === "connector" && (creationTool.connectorType === "free" && match || !match && (event.target as Element).closest("[data-testid='board-fabric-surface']"))) { connectorGesture.beginFreeCreation(creationTool.connectorType, event); return; }
      if (!match) return;
      const source = model.objects.find(object => object.id === match[1]);
      if (!source || source.locked || source.hidden) return;
      const anchor = match[2] as ConnectorAnchor, point = rotatedAnchorPoint(source, anchor);
      connectorGesture.beginCreation({ from: source.id, toPoint: point, fromAnchor: anchor, toAnchor: "left", type: creationTool?.kind === "connector" ? creationTool.connectorType : "straight", startStyle: "none", endStyle: "arrow", lineStyle: "solid", label: "", semanticRelation: "" }, event);
    }}
    onDoubleClickCapture={(event) => { if (creationTool?.kind === "connector" && creationTool.connectorType === "free" && (event.target as Element).closest("[data-testid=board-fabric-surface],[data-testid^=connector-handle-]")) { event.preventDefault(); event.stopPropagation(); connectorGesture.finishFree(); } }}
    onPointerMove={connectorGesture.onPointerMove}
    onPointerUp={connectorGesture.onPointerUp}
    onPointerCancel={connectorGesture.active ? connectorGesture.onPointerCancel : undefined}
    onLostPointerCapture={(event) => { overlayNavigation.events.onLostPointerCapture(event); connectorGesture.onLostPointerCapture(event); }}
    onClickCapture={(event) => { if (event.detail === 0) cancelPlacementForHeaderCommand(event.target); if ((event.target as Element).closest("[data-testid^='connector-handle-']")) { event.preventDefault(); event.stopPropagation(); } }}>
    {selectionScreenBounds && <div aria-hidden="true" data-board-selection-bounds className="pointer-events-none absolute"
      style={{ left: selectionScreenBounds.x, top: selectionScreenBounds.y, width: selectionScreenBounds.width, height: selectionScreenBounds.height }} />}
    <BoardDropUploadStatus upload={droppedUploads} blocked={mutationBlocked} />
    {(connectorGesture.active || (!creationTool && selectedConnectorPath)) && <BoardConnectorHandles viewport={viewport} path={connectorGesture.path ?? selectedConnectorPath} relationship={connectorGesture.relationship ?? connectorRelationship} color={selectedConnector?.style.stroke ?? "#29261E"} canEdit={!mutationBlocked && !selectedConnector?.locked && !(selectedConnector && readMindmapMetadata(selectedConnector)?.role === "edge")} active={connectorGesture.active && connectorGesture.creating} snapCandidate={connectorGesture.snapCandidate} onPointerDown={connectorGesture.onPointerDown} onPointerMove={connectorGesture.onPointerMove} onPointerUp={connectorGesture.onPointerUp} onPointerCancel={connectorGesture.onPointerCancel} onLostPointerCapture={connectorGesture.onLostPointerCapture} />}
    <div ref={organizeFitHost} data-testid="board-live-surface" className="absolute inset-0" onPointerMove={cursorFrame.move} onPointerLeave={() => {
      cursorFrame.cancel();
      onAwareness?.(null, selected, editing?.id ?? null, { viewport: viewportPresence(), presenting, followingActorId });
    }}>
      <BoardFabricSurface onCanvasContextCommand={openContext} creationMode={placementCreationActive} onTransformPreview={setTransformPreview} fitInsets={chromeInsets} objects={connectorPreviewObjects} selectedObjectIds={selected} readOnly={mutationBlocked} tool={tool} drawingAppearance={drawAppearance} editingObjectId={editing?.id ?? null} viewport={viewport} onSelectionChange={(ids, source) => { setSelected([...ids]); if (source === "outline" && ids[0] && !readOnly) { const object = model.objects.find((candidate) => candidate.id === ids[0]); if (object && isTextEditableObject(object)) {
        const origin = document.activeElement;
        beginEditing(ids[0], origin instanceof HTMLElement && origin.closest('[data-testid="board-a11y-mirror"]') ? origin : undefined);
      } } }} onObjectTransform={handleTransform} onObjectsTransform={handleTransforms} onObjectReparent={(id, panelId) => executeSpatial({ type: "reparent", id, parentId: panelId })} onPanelHoverChange={setPanelDropTarget} onObjectHoverChange={setHoveredObjectId} onViewportChange={handleViewportChange} onCanvasClick={createFromTool} onCanvasDoubleClick={(point) => { if (!mutationBlocked && !creationTool && tool === "select") { const nearby = nearbyStickyPlacement(point, readObjects(doc), viewport.zoom); if (nearby) { const thinking = record(nearby.source.extensionData?.thinkingInput), sticky = record(thinking.sticky); createStickyAt(point, (["square", "rectangle", "circle"].includes(String(sticky.variant)) ? sticky.variant : "square") as StickyVariant, "", nearby.source.style.fill ?? stickyColor, nearby); } else createStickyAt(point); } }} onObjectDoubleClick={(id) => { const object = model.objects.find((candidate) => candidate.id === id); if (object && boardFileMetadata(readContentObject(object))) openFilePreview(object, chromeHost.current ?? undefined); else if (object && isTextEditableObject(object)) beginEditing(id); }} onToolDrop={(point, payload) => { try { const requested = JSON.parse(payload) as BoardCreationTool; createFromTool(point, requested); } catch { setNotice("无法识别拖入的白板工具。"); } }} onDrawingComplete={({ tool: drawingTool, points, appearance, targetObjectIds }) => commitDrawing(drawingTool, points, appearance, targetObjectIds)} className="absolute inset-0 overflow-hidden bg-panel-alt" />
      <div className="pointer-events-none absolute inset-0 origin-top-left" style={{ transform: `translate(${viewport.panX}px,${viewport.panY}px) scale(${viewport.zoom})` }}>{peers.filter((peer) => peer.actorId !== currentUserId).map((peer) => <div key={peer.actorId}>{peer.selected.map((id) => { const item = objectsById.get(id); if (!item || !visibleObjectIds.has(id)) return null; const g = item.geometry; const editingHere = peer.editingObjectId === id; return <div key={id} role="status" aria-label={`${peer.displayName}${editingHere ? "正在编辑" : "已选择"}${item.text || "对象"}`} data-testid={`peer-selection-${peer.actorId}-${id}`} className="absolute rounded-control border-2 border-dashed" style={{ left: g.x, top: g.y, width: g.width, height: g.height, transform: `rotate(${g.rotation}deg)`, borderColor: peer.contributorColor, boxShadow: editingHere ? `0 0 0 3px ${peer.contributorColor}55` : undefined }} />; })}{peer.cursor ? <div role="status" aria-label={`${peer.displayName}的光标`} data-testid={`peer-cursor-${peer.actorId}`} className="absolute" style={{ left: peer.cursor.x, top: peer.cursor.y, color: peer.contributorColor }}><span aria-hidden="true">↖</span><span className="rounded-control px-1 text-11 text-white" style={{ backgroundColor: peer.contributorColor }}>{peer.displayName}</span></div> : null}</div>)}</div>
      <div className="pointer-events-none absolute inset-0 origin-top-left" style={{ transform: `translate(${viewport.panX}px,${viewport.panY}px) scale(${viewport.zoom})` }}>{commentMarkers.map(({object, count}) =>
        <BoardCommentIndicator key={object.id} objectId={object.id} label={object.text || "对象"} count={count} style={{ left: object.geometry.x + object.geometry.width - 8, top: object.geometry.y - 8 }} onClick={() => setCommentObjectId(object.id)} />)}</div>
      <div className="pointer-events-none absolute inset-0 origin-top-left" style={{ transform: `translate(${viewport.panX}px,${viewport.panY}px) scale(${viewport.zoom})` }}>
        {objects.filter((object) => object.kind === "panel").map((panel) => panel.id === panelDropTarget ? <div key={panel.id} data-testid={`panel-drop-highlight-${panel.id}`} className="absolute rounded-2xl border-4 border-primary bg-primary/10" style={{ left: panel.geometry.x, top: panel.geometry.y, width: panel.geometry.width, height: panel.geometry.height }} /> : null)}
        {!placementCreationActive && !readOnly && tool === "select" ? chromeObjects.filter((object) => boardObjectPortsVisible(object.geometry, viewport.zoom) && showConnectionHandles({id:object.id,kind:object.kind,locked:object.locked,selected,hovered:hoveredObjectId,connecting:creationTool?.kind === "connector",sourceId:pendingConnector?.objectId ?? null,readOnly:mutationBlocked,selectTool:tool === "select"})).map((object) => {
          const handles: Array<[ConnectorAnchor, number, number]> = (["top", "right", "bottom", "left"] as const).map((anchor) => { const point = rotatedAnchorPoint(object, anchor); return [anchor, point.x, point.y]; });
          return handles.map(([anchor, x, y]) => (
            <button
              key={`${object.id}-${anchor}`}
              type="button"
              data-testid={`connector-handle-${object.id}-${anchor}`}
              data-connector-object-id={object.id}
              data-connector-anchor={anchor}
              aria-label={`从${anchor}连接`}
              className="pointer-events-auto absolute touch-none grid h-[45px] w-[45px] origin-center place-items-center rounded-full bg-transparent transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring after:h-2 after:w-2 after:rounded-full after:border after:border-background after:bg-primary after:shadow-sm"
              style={{ left: x, top: y, transform: `translate(-50%, -50%) scale(${1 / viewport.zoom})` }}
              onPointerEnter={() => setHoveredObjectId(object.id)}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.stopPropagation();
                setHoveredObjectId(object.id);
                const origin = { objectId: object.id, anchor };
                setPendingConnector(origin);
                const startX = event.clientX;
                const startY = event.clientY;
                const onMove = (moveEvent: globalThis.PointerEvent) => {
                  const hostRect = chromeHost.current?.getBoundingClientRect();
                  if (!hostRect) return;
                  const sx = (moveEvent.clientX - hostRect.left - viewport.panX) / viewport.zoom;
                  const sy = (moveEvent.clientY - hostRect.top - viewport.panY) / viewport.zoom;
                  const hit = chromeObjects.find((candidate) =>
                    candidate.id !== object.id &&
                    !candidate.locked &&
                    !["connector", "group", "panel", "placeholder"].includes(candidate.kind) &&
                    sx >= candidate.geometry.x &&
                    sx <= candidate.geometry.x + candidate.geometry.width &&
                    sy >= candidate.geometry.y &&
                    sy <= candidate.geometry.y + candidate.geometry.height,
                  );
                  if (hit) setHoveredObjectId(hit.id);
                };
                const onUp = (upEvent: globalThis.PointerEvent) => {
                  window.removeEventListener("pointermove", onMove);
                  window.removeEventListener("pointerup", onUp);
                  const moved = Math.hypot(upEvent.clientX - startX, upEvent.clientY - startY) >= 6;
                  if (!moved) return;
                  const under = document.elementFromPoint(upEvent.clientX, upEvent.clientY)?.closest<HTMLElement>("[data-connector-object-id]");
                  const handleTargetId = under?.dataset.connectorObjectId;
                  const handleTargetAnchor = under?.dataset.connectorAnchor as ConnectorAnchor | undefined;
                  if (handleTargetId && handleTargetAnchor && handleTargetId !== object.id) {
                    completeConnector(handleTargetId, handleTargetAnchor, origin);
                    return;
                  }
                  const hostRect = chromeHost.current?.getBoundingClientRect();
                  if (!hostRect) return;
                  const sx = (upEvent.clientX - hostRect.left - viewport.panX) / viewport.zoom;
                  const sy = (upEvent.clientY - hostRect.top - viewport.panY) / viewport.zoom;
                  const hit = chromeObjects.find((candidate) =>
                    candidate.id !== object.id &&
                    !candidate.locked &&
                    !["connector", "group", "panel", "placeholder"].includes(candidate.kind) &&
                    sx >= candidate.geometry.x &&
                    sx <= candidate.geometry.x + candidate.geometry.width &&
                    sy >= candidate.geometry.y &&
                    sy <= candidate.geometry.y + candidate.geometry.height,
                  );
                  if (hit) {
                    const anchors: ConnectorAnchor[] = ["top", "right", "bottom", "left"];
                    let best: ConnectorAnchor = "left";
                    let bestDist = Infinity;
                    for (const a of anchors) {
                      const pt = rotatedAnchorPoint(hit, a);
                      const d = Math.hypot(pt.x - sx, pt.y - sy);
                      if (d < bestDist) { bestDist = d; best = a; }
                    }
                    completeConnector(hit.id, best, origin);
                  }
                };
                window.addEventListener("pointermove", onMove);
                window.addEventListener("pointerup", onUp);
              }}
              onClick={() => completeConnector(object.id, anchor)}
            />
          ));
        }) : null}
      </div>
      {editingObject && editingFabricObject && editing ? <ThinkingInputEditor key={editing.id} object={editingFabricObject} initialValue={editingObject.text} viewport={viewport} mindmapTopic={editingMindmap} mindmapContinuation={mindmapContinuation} focusOnMount={editing.focusOnMount} readOnly={readOnly || Boolean(layoutPreview) || (mindmap.busy && !mindmap.isPendingTopic(editing.id)) || Boolean(editingObject.locked)} liveCommitImmediately={mindmap.isPendingTopic(editing.id)} onPreserveDraft={setConflictedDraft} onLiveCommit={(value) => commitEdit(value, false)} onCommit={(value, reason) => {
        const accepted = commitEdit(value, true);
        if (accepted && editingMindmap && (reason === "enter" || reason === "tab")) chromeHost.current?.querySelector<HTMLElement>('[data-testid="board-fabric-surface"]')?.focus({ preventScroll: true });
        return accepted;
      }} onCancel={reason => {
        setEditing(null);
        const origin = editing.returnFocus;
        if (reason === "escape" && origin) requestAnimationFrame(() => {
          if (origin.isConnected && document.activeElement === document.body) origin.focus({ preventScroll: true });
        });
      }} onContinue={() => { if (!editingMindmap) continueSticky(editing.id); }} /> : null}
      {!creationOverlayActive&&contextObject ? <ObjectContextToolbar onViewText={contextStickyOverflow ? () => setViewingStickyId(contextObject.id) : undefined} editing={Boolean(editing)} key={"toolbar:" + contextObject.id} panelRef={selectionToolbarPosition.ref} floatingStyle={selectionToolbarPosition.style} onDuplicate={() => { prepareObjectAction(); duplicateRoots([contextObject.id]); }} onDelete={() => { prepareObjectAction(); deleteSelection(); }} object={contextObject} actions={contextObject.kind === "group" ? <>{groupQuickAction}{selectionActions}</> : selectionActions} readOnly={mutationBlocked} objectActionsDisabled={readOnly} actorId={currentUserId ?? clientId} onStickyChange={(patch) => updateSticky(contextObject.id, patch)} onTextChange={(patch, reset) => updateTextStyle(contextObject.id, patch, reset)} onStyleChange={(style) => execute([{ type: "style", id: contextObject.id, style }])} onExperienceChange={(experience) => updateExperience(contextObject.id, experience)} onGeometryChange={(geometry) => handleTransform(contextObject.id, geometry)} onClose={() => setSelected([])} onFutureAction={(kind) => { if (kind === "comment") setCommentObjectId(contextObject.id); else setNotice("AI 整理将在 AI 协作迭代开放。"); }} /> : null}
    </div>
    {!creationOverlayActive&&selectedObject && selectedContent ? <BoardSelectedObjectPanel panelRef={selectionToolbarPosition.ref} floatingStyle={selectionToolbarPosition.style} object={selectedObject} title={selectedObject.text || "对象外观"} typeLabel={selectedContentLabel} readOnly={mutationBlocked || selectedObject.locked === true} onClose={() => setSelected([])} onGeometryChange={(geometry) => handleTransform(selectedObject.id, geometry)} compactActions={selectedContentQuickActions}><BoardContentObjectInspector object={selectedObject} content={selectedContent} readOnly={mutationBlocked} onChange={(content) => replaceContent(selectedObject.id, content)} onCropImage={event => openCrop(event.currentTarget)} cropDisabled={cropDisabled} imageLoadStatus={imageLoadStatus} onRetryImageLoad={selectedImageMetadata ? () => imageQueue?.retry(selectedImageMetadata.assetId) : undefined} onReplaceImage={() => { imageUpload.clear(); setImageDialog({ targetId: selectedObject.id }); }} onEditText={() => beginEditing(selectedObject.id)} onEditStructured={beginStructuredEdit} onDownloadFile={() => void downloadBoardFile(boardId, selectedContent).catch(() => setNotice("文件暂时无法下载，请检查网络与访问权限。"))} onDuplicate={() => duplicateRoots([selectedObject.id])} onDelete={deleteSelection} imageDownloadUrl={selectedContent.type === "image" ? imageSession?.get(selectedContent.assetId)?.objectUrl : undefined} actions={selectionActions} /></BoardSelectedObjectPanel> : null}
    {!creationOverlayActive&&!contextObject && (selectedPanel || selectedConnector) ? <BoardSelectedObjectPanel panelRef={selectionToolbarPosition.ref} floatingStyle={selectionToolbarPosition.style} object={selectedPanel ?? selectedConnector!} title={selectedPanel?.text || connectorRelationship?.label || "连接线"} typeLabel={selectedPanel ? "Frame / 区域" : "连接线"} readOnly={mutationBlocked || Boolean((selectedPanel ?? selectedConnector)?.locked)} onClose={() => setSelected([])} onGeometryChange={(geometry) => handleTransform((selectedPanel ?? selectedConnector)!.id, geometry)} compactActions={selectedConnector && connectorRelationship ? <BoardConnectorToolbar key={selectedConnector.id} relationship={connectorRelationship} color={selectedConnector.style.stroke ?? "#29261E"} disabled={mutationBlocked || Boolean(selectedConnector.locked)} onRelationshipChange={updateConnector} onColorChange={(stroke) => execute([{ type: "style", id: selectedConnector.id, style: { stroke } }])} /> : undefined} footerActions={selectionActions}>{selectedPanel && panelMetadata ? <section data-testid="board-panel-properties" className="space-y-3"><h3 className="text-13 font-semibold">Frame 设置</h3><div data-testid="board-frame-size-presets" className="space-y-2"><p className="text-12 text-muted-foreground">尺寸</p><div role="group" aria-label="Frame 尺寸" className="grid grid-cols-3 gap-2">{FRAME_SIZE_PRESETS.map((preset) => <Button key={preset.id} size="sm" variant={selectedPanel.geometry.width === preset.width && selectedPanel.geometry.height === preset.height ? "primary" : "ghost"} data-testid={`frame-size-${preset.id}`} aria-pressed={selectedPanel.geometry.width === preset.width && selectedPanel.geometry.height === preset.height} disabled={readOnly || selectedPanel.locked} onClick={() => handleTransform(selectedPanel.id, { ...selectedPanel.geometry, width: preset.width, height: preset.height })}>{preset.label}<span className="ml-1 text-11 text-muted-foreground">{preset.width} × {preset.height}</span></Button>)}</div></div><label className="grid gap-1 text-12">标题<Input aria-label="区域标题" value={selectedPanel.text} disabled={readOnly || selectedPanel.locked} onChange={(event) => executeSpatial({ type: "update-panel", id: selectedPanel.id, panel: panelMetadata, text: event.target.value })} /></label><label className="grid gap-1 text-12">布局<select aria-label="区域布局" className="h-10 rounded-control border border-border bg-background px-2" value={panelMetadata.mode} disabled={readOnly || selectedPanel.locked} onChange={(event) => updatePanel({ mode: event.target.value as PanelMetadata["mode"] })}><option value="freeform">自由布局</option><option value="grid">网格</option><option value="flow">流程</option></select></label><label className="flex items-center justify-between text-13">自动扩展<input aria-label="区域自动扩展" type="checkbox" checked={panelMetadata.autoExpand} disabled={readOnly || selectedPanel.locked || panelMetadata.clipContent} onChange={(event) => updatePanel({ autoExpand: event.target.checked })} /></label><label className="flex items-center justify-between text-13">裁剪内容<input aria-label="区域裁剪内容" type="checkbox" checked={panelMetadata.clipContent} disabled={readOnly || selectedPanel.locked || panelMetadata.autoExpand} onChange={(event) => updatePanel({ clipContent: event.target.checked })} /></label><Button disabled={readOnly || selectedPanel.locked || panelMetadata.mode === "freeform"} onClick={() => executeSpatial({ type: "arrange-panel", id: selectedPanel.id })}>重新排列内容</Button></section> : null}{selectedConnector && connectorRelationship ? <section data-testid="board-connector-properties" className="space-y-3"><h3 className="text-13 font-semibold">连接线关系</h3><label className="grid gap-1 text-12">语义关系<Input aria-label="语义关系" placeholder="例如 depends_on" value={connectorRelationship.semanticRelation} disabled={mutationBlocked || selectedConnector.locked} onChange={(event) => updateConnector({ semanticRelation: event.target.value })} /></label></section> : null}</BoardSelectedObjectPanel> : null}
    {activeContext && <BoardToolPopover open label="对象操作" icon={MoreHorizontal} onOpenChange={open => { if (!open) setContextMenu(null); }}
      trigger={<button type="button" data-board-context-anchor aria-hidden="true" tabIndex={-1} style={{position:"fixed",left:activeContext.x,top:activeContext.y,width:1,height:1,opacity:0,pointerEvents:"none"}}/>}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (!document.activeElement || document.activeElement === document.body || (event.target instanceof HTMLElement && event.target.contains(document.activeElement))) {
          (activeContext.source.isConnected ? activeContext.source : chromeHost.current)?.focus({preventScroll:true});
        }
      }}>{selectionActionContent}</BoardToolPopover>}
    <BoardEditorHeader boardId={boardId} shortcutScope={chromeHost} canManageSharing={role === "owner" && !readOnly} title={title} status={status} syncState={syncState} syncPhase={syncPhase} syncDetails={syncDetails} onRetrySync={onRetrySync} readOnly={readOnly} onBack={onBack} backLabel={backLabel} onImport={onImport} onTitleChange={onTitleChange} history={historyControls} following={followedPeer ? {name:followedPeer.displayName,stop:()=>setFollowingActorId(null)} : undefined} presentation={presentationControls} presence={{peers, currentActorId:currentUserId, followingActorId, onToggleFollow: id => setFollowingActorId(value => value===id ? null : id)}} more={<><BoardDownloadControls boardId={boardId} title={title} objects={model.objects}/><BoardDiagramSourceExport objects={model.objects}/></>} />
    {mindmapDropTarget?<div data-testid="board-mindmap-drop-preview" role="status" className="absolute left-1/2 top-20 z-40 rounded-lg border border-primary bg-card px-3 py-2">松手将分支移到「{model.objects.find(object=>object.id===mindmapDropTarget)?.text}」</div>:null}
    <BoardMindmapControls objects={projectedObjects} selectedId={selected.length === 1 ? selected[0]! : null}
      position={centerPoint(viewport)} disabled={mutationBlocked || !serverRevision} addTopicDisabled={!mindmap.canAddTopic || Boolean(layoutPreview)} editing={Boolean(editing)} busy={mindmap.busy}
      onAction={runMindmapAction} onRename={id => beginEditing(id, chromeHost.current?.querySelector<HTMLElement>('[data-testid="board-fabric-surface"]') ?? undefined)} onFit={fitMindmap}
      onViewText={selectedMindmapTopic && contextStickyOverflow ? () => setViewingStickyId(selected[0]!) : undefined}
      topicToolbar={selectedMindmapTopic && !creationOverlayActive && !activeContext ? selectionToolbarPosition : undefined} />
    <BoardViewportControls key={boardId} shortcutScope={chromeHost} camera={viewport} onRestoreCamera={camera=>handleViewportChange({...viewport,...camera,fitMode:"none"},"pan")} minimap={<BoardMinimap objects={chromeObjects} viewport={viewport} frame={frame.size} onViewportChange={next=>handleViewportChange(next,"pan")}/>} editing={Boolean(editing)} zoom={viewport.zoom} hasSelection={selected.length>0} onZoom={zoom=>handleViewportChange({...viewport,zoom:clampBoardZoom(zoom)},"wheel")} onFitBoard={()=>setViewport(current=>({...current,fitMode:"board",fitRequest:current.fitRequest+1}))} onFitSelection={()=>setViewport(current=>({...current,fitMode:"selection",fitRequest:current.fitRequest+1}))}/>

    {!creationOverlayActive&&selected.length >= 2 ? <div role="toolbar" aria-label="多选工具" data-testid="board-selection-layout-toolbar" data-board-selection-toolbar ref={selectionLayoutRef} style={selectionToolbarPosition.style} className={`absolute z-30 flex max-w-[calc(100vw-2rem)] flex-wrap items-center justify-center gap-1 p-1 ${BOARD_MENU_SURFACE} ${BOARD_TOOLBAR_FOCUS}`}>
      <BoardSelectionSharedStyle objects={selectedObjects} disabled={mutationBlocked || selectionLocked} onApply={applySharedStyle} />
      <BoardMultiSelectionQuickActions itemCount={selectedLayoutObjects.length} layoutDisabled={selectionLayoutDisabled}
        groupDisabled={groupSelectionDisabled} onAlignLeft={() => arrangeSelection("align-left")}
        onDistribute={() => arrangeSelection("distribute-horizontal")} onEqualSize={() => arrangeSelection("equal-size")} onGroup={groupSelection} />
      <Button variant="ghost" className="min-h-11" data-testid="board-layout-quick-grid" disabled={selectionLayoutDisabled} onClick={() => arrangeSelection("grid")} aria-label="网格排列" title="网格排列"><Grid2X2 className="h-5 w-5" /></Button><Button variant="ghost" className="min-h-11" data-testid="board-layout-quick-tidy" disabled={selectionLayoutDisabled} onClick={() => arrangeSelection("tidy-up")} aria-label="整理排列" title="整理排列"><ListOrdered className="h-5 w-5" aria-hidden /></Button><BoardToolPopover label="布局" hideTitle placement="above" open={layoutPickerOpen} onOpenChange={setLayoutPickerOpen}
        onCloseAutoFocus={event => {
          if (!previewCancelButton.current) return;
          event.preventDefault();
          previewCancelButton.current.focus({ preventScroll: true });
        }}
        trigger={<Button ref={layoutTrigger} variant="ghost" className="min-h-11 min-w-11" data-testid="board-inspector-layout" aria-label="布局" title="布局"><LayoutGrid className="h-5 w-5" /></Button>}><BoardSelectionLayoutPanel disabled={selectionLayoutDisabled} selectedCount={selected.length} gap={layoutGap} columns={layoutColumns} onGapChange={setLayoutGap} onColumnsChange={setLayoutColumns} onArrange={arrangeSelection} onPreview={previewSmartLayout} /></BoardToolPopover>{dockExtension}{selectionActions}</div> : null}
    {layoutPreview ? <div className="absolute left-1/2 top-20 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-card p-2 shadow-xl" data-testid="board-layout-preview"><span>{SMART_LAYOUTS.find(([key]) => key === layoutPreview.suggestion)?.[1]} 预览</span><Button data-testid="board-layout-preview-apply" onClick={() => { try { layoutPort.applyPreview(layoutPreview.id); setNotice("智能布局已应用。"); } catch { setNotice("应用失败：预览后对象已被其他协作者修改。"); } finally { setLayoutPreview(null); } }}>应用</Button><Button ref={previewCancelButton} aria-keyshortcuts="Escape" data-testid="board-layout-preview-cancel" onClick={cancelLayoutPreview}>取消</Button></div> : null}
    {!creationOverlayActive&&!selectedMindmapTopic&&selected.length === 1 && !contextObject && !selectedPanel && !selectedConnector && !(selectedObject && selectedContent && !readOnly) ? <div data-board-selection-toolbar className="absolute right-4 top-16 z-30 rounded-xl border border-border bg-card shadow-sm">{selectionActions}</div> : null}
    {(tool.startsWith("draw-")||tool==="erase")&&!creationTool?<BoardDrawToolPanel choice={drawChoice} appearance={drawAppearance} readOnly={mutationBlocked} onChoiceChange={(choice)=>{setDrawChoice(choice);setCreationTool(null);setTool(fabricToolForDrawChoice(choice));}} onAppearanceChange={setDrawAppearance} onSelect={()=>{setTool("select");setCreationTool(null);}} onClose={()=>{setTool("select");setCreationTool(null);}}/>:null}
    {creationTool?.kind==="panel"?<BoardFrameToolPanel choice={frameChoice} dimensions={frameDimensions} readOnly={mutationBlocked} onChoiceChange={(choice,mode)=>{setSelected([]);setFrameChoice(choice);setTool("select");setCreationTool({kind:"panel",mode});}} onDimensionsChange={setFrameDimensions} onClose={()=>setCreationTool(null)}/>:null}
    <BoardBottomDock connectorEnabled editing={Boolean(editing)} stickyColor={stickyColor} onStickyColorChange={setStickyColor} extension={selected.length<2?dockExtension:null} activeTool={tool} creationTool={creationTool} readOnly={mutationBlocked} onToolChange={(next)=>{setTool(next);if(next.startsWith("draw-")){const choice=next.slice(5) as BoardDrawChoice;setDrawChoice(choice);setDrawAppearance(drawingChoiceStyle(choice));}else if(next==="erase"){setDrawChoice("eraser");setDrawAppearance(drawingChoiceStyle("eraser"));}}} onCreationToolChange={(next)=>{if(next?.kind==="panel"){setSelected([]);setFrameChoice("rectangle");}setCreationTool(next);}} onQuickCreate={(requested) => { if (requested.kind === "sticky") createStickyAt(centerPoint(viewport), requested.variant, "写下一个想法"); else if (requested.kind === "text") createTextAt(centerPoint(viewport), requested.preset); else if (requested.kind === "shape") createShapeAt(centerPoint(viewport), requested.variant); else if (requested.kind === "content") createStructuredAt(centerPoint(viewport), requested.contentType); }} onBulkSticky={() => setBulk("")} onImageRequest={openImageDialog} />
    {conflictedDraft !== null ? <aside className="absolute right-4 top-20 z-30 w-72 rounded-xl border border-border bg-card p-3 shadow-xl"><label className="text-12">未应用的输入草稿<Textarea aria-label="未应用的输入草稿" readOnly value={conflictedDraft} /></label><Button onClick={() => setConflictedDraft(null)}>关闭草稿</Button></aside> : null}{notice ? <p role="status" style={boardCanvasStatusLayout(chromeInsets)} className={`pointer-events-none absolute z-20 min-h-5 whitespace-normal break-words rounded-lg bg-background/90 px-3 text-center text-12 ${editing ? "sr-only" : ""}`}>{notice}</p> : null}
    {commentObjectId ? <aside data-testid="board-comments-panel" aria-label="对象评论" className="absolute right-4 top-20 z-40 flex max-h-[calc(100%-7rem)] w-80 flex-col gap-3 overflow-auto rounded-2xl border border-border bg-card/95 p-4 shadow-xl backdrop-blur"><div className="flex items-center justify-between"><h2 className="text-16 font-semibold">对象评论</h2><Button onClick={() => setCommentObjectId(null)}>关闭</Button></div><BoardCommentThreadList key={commentObjectId} threads={objectThreads} renderThread={(thread) => <article key={thread.id} className="space-y-2 rounded-xl border border-border p-3" data-testid={`board-comment-thread-${thread.id}`}><div className="flex justify-between text-11 text-muted-foreground"><span>{thread.status === "resolved" ? "已解决" : "讨论中"}</span><span>#{thread.revision}</span></div>{thread.comments.filter((comment) => !comment.deletedAt).map((comment) => <p key={comment.id} className="text-13"><strong>{peers.find((peer) => peer.actorId === comment.authorId)?.displayName ?? (comment.authorId === actorId ? "我" : mentionMembers.find(member => member.userId === comment.authorId)?.displayName ?? "成员信息暂不可用")}</strong>：{comment.body}{comment.mentions.length ? <span className="ml-1 text-primary">{comment.mentions.map((item) => `@${mentionMembers.find(member => member.userId === item.userId)?.displayName ?? "成员信息暂不可用"}`).join(" ")}</span> : null}</p>)}<div className="flex gap-2"><Button disabled={commentReadOnly || commentPending || thread.status === "resolved" || !commentBody.trim()} onClick={() => void commentAction({ type: "reply", requestId: crypto.randomUUID(), commentId: crypto.randomUUID(), threadId: thread.id, body: commentBody, mentions: mentions(), expectedRevision: thread.revision })}>回复</Button><Button disabled={commentReadOnly || commentPending} onClick={() => void commentAction({ type: "resolve", requestId: crypto.randomUUID(), threadId: thread.id, resolved: thread.status !== "resolved", expectedRevision: thread.revision })}>{thread.status === "resolved" ? "重新打开" : "标记解决"}</Button></div></article>}/><Textarea aria-label="评论内容" value={commentBody} maxLength={4000} onChange={(event) => { const body = event.target.value; updateCommentDraft(draft => ({ ...draft, body })); }} placeholder="写评论或回复…"/><BoardMentionPicker members={mentionMembers} selected={mentionIds} onChange={ids => updateCommentDraft(draft => ({ ...draft, mentionIds: ids }))} disabled={commentReadOnly || commentPending} loading={mentionLoading} error={mentionError} onRetry={() => setMentionRetry(value => value + 1)}/><Button variant="primary" disabled={commentReadOnly || commentPending || !commentBody.trim()} onClick={() => void commentAction({ type: "create-comment", requestId: crypto.randomUUID(), threadId: crypto.randomUUID(), commentId: crypto.randomUUID(), objectId: commentObjectId, worldPosition: null, body: commentBody, mentions: mentions(), expectedRevision: 0 })}>发布评论</Button></aside> : null}
    <Dialog open={bulk !== null} onOpenChange={(open) => { if (!open) setBulk(null); }}><DialogContent closeTestId="board-bulk-close"><DialogTitle>{t("wb.sticky.bulkCreate")}</DialogTitle><DialogDescription>{t("wb.bulkSticky.desc")}</DialogDescription><Textarea autoFocus data-testid="board-bulk-text" aria-label={t("wb.bulkSticky.textareaAria")} rows={10} value={bulk ?? ""} onChange={(event) => setBulk(event.target.value)} /><div className="flex justify-end gap-2"><Button onClick={() => setBulk(null)}>{t("wb.library.cancel")}</Button><Button variant="primary" disabled={mutationBlocked} data-testid="board-bulk-apply" onClick={() => { try { createStickyBatch(parseBulkStickyLines(bulk ?? ""), centerPoint(viewport)); setBulk(null); } catch (error) { setNotice(error instanceof Error && error.message === "BULK_STICKY_LIMIT_EXCEEDED" ? t("wb.bulkSticky.errLimit") : t("wb.bulkSticky.errEmpty")); } }}>{t("wb.bulkSticky.submit")}</Button></div></DialogContent></Dialog>
    <Dialog open={pasteChoice !== null} onOpenChange={(open) => { if (!open) setPasteChoice(null); }}><DialogContent closeTestId="board-paste-close" onCloseAutoFocus={event => {
      const origin = pasteDialogOrigin.current;
      pasteDialogOrigin.current = null;
      restoreBoardDialogOrigin(event, origin);
    }}><DialogTitle>如何放入这些内容？</DialogTitle><DialogDescription>检测到多行文字。你可以保留为一段文字，或把每一行变成独立便利贴。</DialogDescription><div className="grid gap-2"><Button onClick={() => { if (pasteChoice) { createTextAt(pasteChoice.point, "body", parseThinkingPaste(pasteChoice.text).text); setPasteChoice(null); } }}>粘贴为文字</Button><Button variant="primary" data-testid="board-paste-stickies" onClick={() => { if (pasteChoice) { const parsed = parseThinkingPaste(pasteChoice.text); createStickyBatch(parsed.stickies, pasteChoice.point); setPasteChoice(null); } }}>创建 {pasteChoice ? parseThinkingPaste(pasteChoice.text).stickies.length : 0} 张便利贴</Button><Button onClick={() => { if (pasteChoice) { const parsed = parseThinkingPaste(pasteChoice.text); createTextAt(pasteChoice.point, "body", parsed.list.map((line) => `• ${line}`).join("\n")); setPasteChoice(null); } }}>创建列表</Button></div></DialogContent></Dialog>
    {structuredDraft && <BoardStructuredEditor key={structuredDraft.objectId} initial={structuredDraft.original} disabled={mutationBlocked} onClose={() => setStructuredDraft(null)} onSave={saveStructuredEdit}/>}
    {imageUpload.error ? <Button data-testid="board-image-retry" disabled={mutationBlocked || imageUpload.busy} className="absolute right-4 top-24 z-50" onClick={imageUpload.retry}>重试图片上传</Button> : null}
    {activeCrop && selectedImage && cropSource ? <BoardImageCropDialog key={activeCrop.id} image={selectedImage} source={cropSource}
      onClose={() => setImageCrop(null)} onCloseAutoFocus={event => restoreBoardDialogOrigin(event, activeCrop.origin)}
      onApply={(crop, expected) => {
        const latest = readStoredObject(doc, activeCrop.id);
        const content = latest ? readContentObject(latest) : null;
        if (mutationBlocked || !latest || latest.locked || latest.hidden || content?.type !== "image" ||
            content.assetId !== expected.assetId || !sameBoardImageCrop(content.crop, expected.crop)) return false;
        const scaleX = latest.geometry.width / content.crop.width;
        const scaleY = latest.geometry.height / content.crop.height;
        const origin = scenePointFromLocal(latest.geometry, {
          x: (crop.x - content.crop.x) * scaleX,
          y: (crop.y - content.crop.y) * scaleY,
        });
        const geometry = { ...origin, width: crop.width * scaleX, height: crop.height * scaleY, rotation: latest.geometry.rotation };
        return execute([
          { type: "geometry", id: latest.id, geometry },
          { type: "extension", id: latest.id, key: "contentObject", value: { ...content, crop } },
        ]);
      }} /> : null}
    {currentFilePreview ? <BoardFilePreviewDialog key={currentFilePreview.id} boardId={boardId} metadata={currentFilePreview.metadata} onThumbnail={captureFileThumbnail}
      onClose={() => setFilePreview(null)} onCloseAutoFocus={event => restoreBoardDialogOrigin(event, currentFilePreview.origin)}
      onDownload={signal => downloadBoardFile(boardId, currentFilePreview.content, signal)} /> : null}
    <BoardImageUploadDialog key={imageDialog ? `image-${imageDialog.targetId ?? "new"}` : "image-closed"} open={imageDialog !== null && !mutationBlocked} replacing={Boolean(imageDialog?.targetId)} busy={imageUpload.busy} error={imageUpload.error} items={imageUpload.items} onFiles={(files) => importImages(files, centerPoint(viewport))} onClose={() => { imageUpload.cancel(); setImageDialog(null); }} onCloseAutoFocus={event => restoreBoardDialogOrigin(event, imageDialog?.origin)} onFile={(file) => importImage(file, centerPoint(viewport), imageDialog?.targetId)} onUrl={(source) => void imageUpload.upload({ source, point: centerPoint(viewport), targetId: imageDialog?.targetId, targetState: imageDialog?.targetId ? JSON.stringify(readObjects(doc).find(object => object.id === imageDialog.targetId)) : undefined })} onRetry={imageUpload.retry} />
    {viewingSticky ? <aside aria-label="便利贴全文" className="absolute inset-x-4 bottom-28 top-16 z-50 ml-auto flex max-w-md flex-col gap-2 rounded-lg border border-border bg-card p-3 shadow-lg"><div className="flex items-center justify-between"><span className="text-13 font-semibold">便利贴全文</span><div className="flex gap-1"><Button size="icon" variant="ghost" aria-label="复制便利贴全文" title="复制便利贴全文" onClick={()=>void navigator.clipboard.writeText(viewingSticky.text).catch(()=>setNotice("复制失败，请选择全文后复制。"))}><Copy className="h-4 w-4" /></Button><Button size="icon" variant="ghost" aria-label="关闭全文" title="关闭全文" onClick={()=>setViewingStickyId(null)}><X className="h-4 w-4" /></Button></div></div><Textarea data-testid="board-sticky-full-text" aria-label="便利贴完整文字" readOnly value={viewingSticky.text} className="min-h-0 flex-1 resize-none overflow-y-auto" /></aside> : null}
    <Dialog open={panelDelete !== null} onOpenChange={(open) => { if (!open) setPanelDelete(null); }}><DialogContent closeTestId="board-panel-delete-close"><DialogTitle>删除区域</DialogTitle><DialogDescription>选择如何处理区域里的对象。保留内容会把直接子对象移回上一级；级联删除会删除所有嵌套内容和关联连接线。</DialogDescription><div className="grid gap-2"><Button data-testid="board-panel-delete-preserve" onClick={() => { if (panelDelete && executeSpatial({ type: "delete-panel", id: panelDelete, children: "preserve" })) { setSelected([]); setPanelDelete(null); } }}>删除区域，保留内容</Button><Button variant="primary" data-testid="board-panel-delete-cascade" onClick={() => { if (panelDelete && executeSpatial({ type: "delete-panel", id: panelDelete, children: "cascade" })) { setSelected([]); setPanelDelete(null); } }}>删除区域及所有内容</Button></div></DialogContent></Dialog>
  </section></BoardMenuPlacementContext.Provider>;
}
