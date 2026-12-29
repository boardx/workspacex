"use client";

import type { WhiteboardCommand } from "@repo/contracts/whiteboard-document";
import { createBoard } from "./live-whiteboard";
import { executeBoardOperation, readBoardHead } from "./whiteboard-operation-client";
import {
  createGuestWhiteboard,
  saveGuestWhiteboard,
  type GuestConnectorEdge,
  type GuestStickyNode,
} from "./guest-whiteboard-persistence";
import { linkProjectResource } from "./live-project-resources";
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

function sanitizeBoardObjectId(raw: string, index: number): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return cleaned.length > 0 ? `rec_${cleaned}_${index}` : `rec_node_${index}`;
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
    const map: Record<string, LinkedTranscriptBoard[]> = raw ? (JSON.parse(raw) as Record<string, LinkedTranscriptBoard[]>) : {};
    const prev = Array.isArray(map[sessionId]) ? map[sessionId]! : [];
    map[sessionId] = [entry, ...prev.filter((item) => item.boardId !== entry.boardId)].slice(0, 8);
    window.localStorage.setItem(LINKED_BOARDS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
}

/**
 * Materializes a transcript's structured canvas layout into a real, editable WorkspaceX Whiteboard
 * (`/studio/board/:boardId`), writing sticky notes with original `[MM:SS]` anchors and connectors.
 * Falls back cleanly to offline Guest Whiteboard storage when unauthenticated or offline.
 */
export async function materializeTranscriptToWhiteboard(params: {
  readonly sessionId: string;
  readonly canvas: GeneratedTranscriptCanvas;
  readonly orgId?: string | null;
  readonly userId?: string | null;
  readonly projectId?: string | null;
  readonly forceGuest?: boolean;
}): Promise<LinkedTranscriptBoard> {
  const boardTitle = `${params.canvas.title} · ${params.canvas.templateId}`.slice(0, 96);
  const idMap = new Map<string, string>();
  params.canvas.nodes.forEach((node, idx) => {
    idMap.set(node.id, sanitizeBoardObjectId(node.id, idx));
  });

  if (!params.forceGuest && params.orgId && params.userId) {
    try {
      const created = await createBoard({
        requestId: crypto.randomUUID(),
        name: boardTitle,
      });
      const head = await readBoardHead(created.id);

      const commands: WhiteboardCommand[] = [];
      params.canvas.nodes.forEach((node, idx) => {
        const objectId = idMap.get(node.id)!;
        const tsPrefix =
          node.timestampMs !== undefined ? `${formatTranscriptTimestamp(node.timestampMs)} ` : "";
        commands.push({
          type: "create",
          object: {
            id: objectId,
            schemaVersion: 1,
            kind: "sticky",
            geometry: {
              x: 160 + node.x,
              y: 160 + node.y,
              width: 240,
              height: 100,
              rotation: 0,
            },
            text: `${tsPrefix}${node.label}`.slice(0, 1000),
            style: {
              fill: groupFillColor(node.group),
              color: "#111827",
              fontSize: 14,
            },
            parentId: null,
            orderKey: `n${String(idx + 1).padStart(4, "0")}`,
          },
        });
      });

      params.canvas.edges.forEach((edge, idx) => {
        const fromId = idMap.get(edge.from);
        const toId = idMap.get(edge.to);
        if (!fromId || !toId || commands.length >= 195) return;
        commands.push({
          type: "create",
          object: {
            id: `rec_edge_${idx + 1}`,
            schemaVersion: 1,
            kind: "connector",
            geometry: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
            text: edge.label ?? "",
            style: { stroke: "#64748B" },
            parentId: null,
            orderKey: `e${String(idx + 1).padStart(4, "0")}`,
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
        templateId: params.canvas.templateId,
        url: `/studio/board/${encodeURIComponent(created.id)}`,
        nodeCount: params.canvas.nodes.length,
        isGuest: false,
        createdAt: new Date().toISOString(),
      };
      recordLinkedTranscriptBoard(params.sessionId, linked);
      return linked;
    } catch {
      // Fall back to local guest whiteboard persistence when offline or unauthenticated
    }
  }

  const storage = window.localStorage;
  const guest = createGuestWhiteboard(storage, boardTitle);
  const stickies: GuestStickyNode[] = params.canvas.nodes.map((node) => {
    const tsPrefix =
      node.timestampMs !== undefined ? `${formatTranscriptTimestamp(node.timestampMs)} ` : "";
    return {
      id: idMap.get(node.id)!,
      text: `${tsPrefix}${node.label}`.slice(0, 1000),
      x: 160 + node.x,
      y: 160 + node.y,
      color: groupFillColor(node.group),
    };
  });
  const connectors: GuestConnectorEdge[] = params.canvas.edges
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
    templateId: params.canvas.templateId,
    url: `/studio/board/${encodeURIComponent(guest.id)}?guest=1`,
    nodeCount: stickies.length,
    isGuest: true,
    createdAt: new Date().toISOString(),
  };
  recordLinkedTranscriptBoard(params.sessionId, linked);
  return linked;
}
