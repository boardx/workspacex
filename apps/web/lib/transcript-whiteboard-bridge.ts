"use client";

import type { WhiteboardCommand, WhiteboardGeometry } from "@repo/contracts/whiteboard-document";
import { insertionPlacement } from "./board-insertion-placement";
import { createBoard } from "./live-whiteboard";
import {
  executeBoardOperation,
  readBoardHead,
  readBoardPlacementPreview,
} from "./whiteboard-operation-client";
import {
  createGuestWhiteboard,
  saveGuestWhiteboard,
  type GuestConnectorEdge,
  type GuestStickyNode,
} from "./guest-whiteboard-persistence";
import { linkProjectResource } from "./live-project-resources";
import { extractCanvasFromFabricMarkdown } from "./transcript-fabric-markdown";
import {
  formatTranscriptTimestamp,
  type GeneratedTranscriptCanvas,
  type TranscriptCanvasTemplateId,
} from "./transcript-local-synthesis";

export interface LinkedTranscriptBoard {
  readonly boardId: string;
  readonly title: string;
  readonly templateId: TranscriptCanvasTemplateId;
  readonly url: string;
  readonly nodeCount: number;
  readonly isGuest: boolean;
  readonly createdAt: string;
}

const LINKED_BOARDS_KEY = "workspacex:rec-linked-boards:v1";

function groupFillColor(group: string): string {
  switch (group) {
    case "root":
    case "kanban":
    case "swot":
      return "#DBEAFE";
    case "decisions":
    case "q_s":
      return "#DCFCE7";
    case "actions":
    case "q_o":
      return "#FEF3C7";
    case "risks":
    case "q_w":
    case "q_t":
    case "threats":
      return "#FEE2E2";
    case "hmw":
    case "opportunities":
      return "#EDE9FE";
    default:
      return "#F3F4F6";
  }
}

function sanitizeBoardObjectId(prefix: string, raw: string, index: number): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return cleaned.length > 0 ? `${prefix}_${cleaned}_${index}` : `${prefix}_node_${index}`;
}

export function readLinkedTranscriptBoards(sessionId: string): LinkedTranscriptBoard[] {
  if (typeof window === "undefined" || !sessionId) return [];
  try {
    const raw = window.localStorage.getItem(LINKED_BOARDS_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, LinkedTranscriptBoard[]>;
    return Array.isArray(map[sessionId]) ? map[sessionId]! : [];
  } catch {
    return [];
  }
}

function recordLinkedTranscriptBoard(sessionId: string, entry: LinkedTranscriptBoard): void {
  if (typeof window === "undefined" || !sessionId) return;
  try {
    const raw = window.localStorage.getItem(LINKED_BOARDS_KEY);
    const map: Record<string, LinkedTranscriptBoard[]> = raw
      ? (JSON.parse(raw) as Record<string, LinkedTranscriptBoard[]>)
      : {};
    const prev = Array.isArray(map[sessionId]) ? map[sessionId]! : [];
    map[sessionId] = [entry, ...prev.filter((item) => item.boardId !== entry.boardId)].slice(0, 8);
    window.localStorage.setItem(LINKED_BOARDS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
}

function buildWhiteboardCommandsFromCanvas(params: {
  readonly effectiveCanvas: GeneratedTranscriptCanvas;
  readonly idPrefix: string;
  readonly offset: { readonly x: number; readonly y: number };
  readonly baseOrderIndex?: number;
}): {
  readonly commands: WhiteboardCommand[];
  readonly geometries: WhiteboardGeometry[];
} {
  const idMap = new Map<string, string>();
  params.effectiveCanvas.nodes.forEach((node, idx) => {
    idMap.set(node.id, sanitizeBoardObjectId(params.idPrefix, node.id, idx));
  });

  const baseIdx = params.baseOrderIndex ?? 0;
  const commands: WhiteboardCommand[] = [];
  const geometries: WhiteboardGeometry[] = [];

  params.effectiveCanvas.nodes.forEach((node, idx) => {
    const objectId = idMap.get(node.id)!;
    const tsPrefix =
      node.timestampMs !== undefined && !node.label.includes("[")
        ? `${formatTranscriptTimestamp(node.timestampMs)} `
        : "";
    const isHeader = node.group === "root" && node.label.startsWith("【");
    const geometry: WhiteboardGeometry = {
      x: 160 + node.x + params.offset.x,
      y: 160 + node.y + params.offset.y,
      width: isHeader ? 260 : 232,
      height: isHeader ? 64 : 112,
      rotation: 0,
    };
    geometries.push(geometry);
    commands.push({
      type: "create",
      object: {
        id: objectId,
        schemaVersion: 1,
        kind: "sticky",
        geometry,
        text: `${tsPrefix}${node.label}`.slice(0, 1000),
        style: {
          fill: groupFillColor(node.group),
          color: "#111827",
          fontSize: isHeader ? 15 : 14,
        },
        parentId: null,
        orderKey: `n${String(baseIdx + idx + 1).padStart(5, "0")}`,
      },
    });
  });

  params.effectiveCanvas.edges.forEach((edge, idx) => {
    const fromId = idMap.get(edge.from);
    const toId = idMap.get(edge.to);
    if (!fromId || !toId || commands.length >= 195) return;
    commands.push({
      type: "create",
      object: {
        id: `${params.idPrefix}_edge_${idx + 1}`,
        schemaVersion: 1,
        kind: "connector",
        geometry: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
        text: edge.label ?? "",
        style: { stroke: "#64748B" },
        parentId: null,
        orderKey: `e${String(baseIdx + idx + 1).padStart(5, "0")}`,
        connector: {
          from: fromId,
          to: toId,
          type: "straight",
          endStyle: "arrow",
          lineStyle: "solid",
          strokeWidth: 2,
        },
      },
    });
  });

  return { commands, geometries };
}

/**
 * Inserts the current (potentially user-edited) `fabric-markdown` canvas directly into an
 * existing standalone WorkspaceX Board (`/studio/board/:boardId`), computing a non-overlapping
 * placement offset via `insertionPlacement` so existing board objects are never overwritten.
 */
export async function insertTranscriptIntoExistingWhiteboard(params: {
  readonly sessionId: string;
  readonly boardId: string;
  readonly boardName: string;
  readonly canvas: GeneratedTranscriptCanvas;
  readonly fabricMarkdown?: string;
  readonly orgId: string;
  readonly userId: string;
}): Promise<LinkedTranscriptBoard> {
  const effectiveCanvas = extractCanvasFromFabricMarkdown({
    fabricMarkdown: params.fabricMarkdown,
    templateId: params.canvas.templateId,
    title: params.canvas.title,
    fallbackCanvas: params.canvas,
  });

  const [head, preview] = await Promise.all([
    readBoardHead(params.boardId),
    readBoardPlacementPreview(params.boardId),
  ]);

  if (preview.archived) {
    throw new Error("BOARD_ARCHIVED");
  }
  if (!["owner", "editor"].includes(head.role)) {
    throw new Error("BOARD_READ_ONLY");
  }

  const stamp = Date.now().toString(36).slice(-5);
  const idPrefix = `recins_${stamp}`;
  const provisional = buildWhiteboardCommandsFromCanvas({
    effectiveCanvas,
    idPrefix,
    offset: { x: 0, y: 0 },
  });

  const existingGeometries = preview.objects
    .filter((obj) => !obj.appearance?.hidden)
    .map((obj) => obj.geometry);
  const placement = insertionPlacement(existingGeometries, provisional.geometries);

  const placed = buildWhiteboardCommandsFromCanvas({
    effectiveCanvas,
    idPrefix,
    offset: placement.recommended,
    baseOrderIndex: preview.objects.length,
  });

  if (placed.commands.length > 0) {
    await executeBoardOperation({
      apiVersion: "2026-09-01",
      requestId: crypto.randomUUID(),
      boardId: params.boardId,
      expectedRevision: { epoch: head.epoch, seq: head.seq },
      actor: {
        kind: "human",
        actorId: params.userId,
        orgId: params.orgId,
        role: head.role,
        scopes: ["board:read", "board:write"],
        delegatedBy: null,
      },
      commands: placed.commands,
      provenance: {
        source: "human",
        model: null,
        skill: null,
        sourceArtifactId: params.sessionId,
        sourceRevision: null,
        layoutHash: null,
        inputObjectIds: [],
      },
    });
  }

  const linked: LinkedTranscriptBoard = {
    boardId: params.boardId,
    title: params.boardName || `${effectiveCanvas.title} · ${effectiveCanvas.templateId}`,
    templateId: effectiveCanvas.templateId,
    url: `/studio/board/${encodeURIComponent(params.boardId)}`,
    nodeCount: effectiveCanvas.nodes.length,
    isGuest: false,
    createdAt: new Date().toISOString(),
  };
  recordLinkedTranscriptBoard(params.sessionId, linked);
  return linked;
}

/**
 * Materializes a transcript's structured `fabric-markdown` canvas layout into a brand-new, editable
 * standalone WorkspaceX Whiteboard (`/studio/board/:boardId`), preserving any in-place edits made
 * inside `/rec`'s embedded `fabric-markdown` control.
 * Falls back cleanly to offline Guest Whiteboard storage when unauthenticated or offline.
 */
export async function materializeTranscriptToWhiteboard(params: {
  readonly sessionId: string;
  readonly canvas: GeneratedTranscriptCanvas;
  readonly fabricMarkdown?: string;
  readonly orgId?: string | null;
  readonly userId?: string | null;
  readonly projectId?: string | null;
  readonly forceGuest?: boolean;
}): Promise<LinkedTranscriptBoard> {
  const effectiveCanvas = extractCanvasFromFabricMarkdown({
    fabricMarkdown: params.fabricMarkdown,
    templateId: params.canvas.templateId,
    title: params.canvas.title,
    fallbackCanvas: params.canvas,
  });

  const boardTitle = `${effectiveCanvas.title} · ${effectiveCanvas.templateId}`.slice(0, 96);

  if (!params.forceGuest && params.orgId && params.userId) {
    try {
      const created = await createBoard({
        requestId: crypto.randomUUID(),
        name: boardTitle,
      });
      const head = await readBoardHead(created.id);
      const { commands } = buildWhiteboardCommandsFromCanvas({
        effectiveCanvas,
        idPrefix: "rec",
        offset: { x: 0, y: 0 },
      });

      if (commands.length > 0) {
        await executeBoardOperation({
          apiVersion: "2026-09-01",
          requestId: crypto.randomUUID(),
          boardId: created.id,
          expectedRevision: { epoch: head.epoch, seq: head.seq },
          actor: {
            kind: "human",
            actorId: params.userId,
            orgId: params.orgId,
            role: head.role,
            scopes: ["board:read", "board:write"],
            delegatedBy: null,
          },
          commands,
          provenance: {
            source: "human",
            model: null,
            skill: null,
            sourceArtifactId: params.sessionId,
            sourceRevision: null,
            layoutHash: null,
            inputObjectIds: [],
          },
        });
      }

      if (params.projectId) {
        try {
          await linkProjectResource({
            projectId: params.projectId,
            kind: "whiteboard",
            resourceId: created.id,
          });
        } catch {
          // Non-fatal if user lacks project resource link permission
        }
      }

      const linked: LinkedTranscriptBoard = {
        boardId: created.id,
        title: boardTitle,
        templateId: effectiveCanvas.templateId,
        url: `/studio/board/${encodeURIComponent(created.id)}`,
        nodeCount: effectiveCanvas.nodes.length,
        isGuest: false,
        createdAt: new Date().toISOString(),
      };
      recordLinkedTranscriptBoard(params.sessionId, linked);
      return linked;
    } catch {
      // Fall back to local guest whiteboard persistence when offline or unauthenticated
    }
  }

  const idMap = new Map<string, string>();
  effectiveCanvas.nodes.forEach((node, idx) => {
    idMap.set(node.id, sanitizeBoardObjectId("rec", node.id, idx));
  });

  const storage = window.localStorage;
  const guest = createGuestWhiteboard(storage, boardTitle);
  const stickies: GuestStickyNode[] = effectiveCanvas.nodes.map((node) => {
    const tsPrefix =
      node.timestampMs !== undefined && !node.label.includes("[")
        ? `${formatTranscriptTimestamp(node.timestampMs)} `
        : "";
    return {
      id: idMap.get(node.id)!,
      text: `${tsPrefix}${node.label}`.slice(0, 1000),
      x: 160 + node.x,
      y: 160 + node.y,
      color: groupFillColor(node.group),
    };
  });
  const connectors: GuestConnectorEdge[] = effectiveCanvas.edges
    .map((edge, idx) => {
      const fromId = idMap.get(edge.from);
      const toId = idMap.get(edge.to);
      if (!fromId || !toId) return null;
      return { id: `rec_edge_${idx + 1}`, fromId, toId };
    })
    .filter((item): item is GuestConnectorEdge => item !== null);

  saveGuestWhiteboard(storage, {
    id: guest.id,
    title: boardTitle,
    updatedAt: new Date().toISOString(),
    stickies,
    connectors,
  });

  const linked: LinkedTranscriptBoard = {
    boardId: guest.id,
    title: boardTitle,
    templateId: effectiveCanvas.templateId,
    url: `/studio/board/${encodeURIComponent(guest.id)}?guest=1`,
    nodeCount: stickies.length,
    isGuest: true,
    createdAt: new Date().toISOString(),
  };
  recordLinkedTranscriptBoard(params.sessionId, linked);
  return linked;
}
