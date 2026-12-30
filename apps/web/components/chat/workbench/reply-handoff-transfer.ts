import { whiteboard, workspaceMessaging } from "@repo/contracts";
import type { WhiteboardOperationRequest } from "@repo/contracts/whiteboard-operation";
import { createStickyBatchEnvelope, parseBulkStickyLines, WHITEBOARD_LIMITS } from "@repo/whiteboard-core";
import { getStoredSessionToken } from "@/lib/api-client";
import { linkProjectResource } from "@/lib/live-project-resources";
import { createBoard } from "@/lib/live-whiteboard";
import { executeBoardOperation, readBoardHead } from "@/lib/whiteboard-operation-client";
import { listChannels, listDirectRooms, sendRoomMessage } from "@/lib/workspace-messaging/api";
import { writableProjectOptions } from "@/lib/writable-project-options";

export type Scope = { orgId: string; userId: string; bearer: string };
export type Destination = "board" | "project" | "team";
export type Target = {
  value: string;
  label: string;
  audience?: "public_channel" | "private_channel" | "direct";
  peerId?: string;
};

function distinguishNames(targets: Target[]) {
  const counts = new Map<string, number>();
  for (const { label } of targets) counts.set(label, (counts.get(label) ?? 0) + 1);
  return targets.map((target) =>
    counts.get(target.label) === 1
      ? target
      : { ...target, label: target.label + " · " + (target.peerId ?? target.value) },
  );
}

export async function loadTargets(
  scope: Scope,
  destination: Destination,
  zh: boolean,
  signal?: AbortSignal,
): Promise<Target[]> {
  if (getStoredSessionToken() !== scope.bearer) throw new Error("Session changed");
  if (destination === "project") return distinguishNames(await writableProjectOptions(scope.orgId, scope.userId));
  if (destination !== "team") return [];
  const [channels, direct] = await Promise.all([
    listChannels(scope.bearer, undefined, signal),
    listDirectRooms(scope.bearer, signal),
  ]);
  const targets: Target[] = [];
  for (const room of channels.items) {
    if (!room.isMember || room.archived) continue;
    const visibility = room.kind === "private_channel" ? (zh ? "私密" : "Private") : zh ? "公开" : "Public";
    targets.push({
      value: room.roomId,
      audience: room.kind,
      label: `${visibility} · ${room.name} (#${room.slug}) · ${room.memberCount}${zh ? " 人" : " members"}`,
    });
  }
  for (const { roomId, peer } of direct.items) {
    if (peer.userId !== scope.userId && peer.displayName.trim()) {
      targets.push({
        value: roomId,
        peerId: peer.userId,
        audience: "direct",
        label: `${zh ? "私聊" : "Direct"} · ${peer.displayName}`,
      });
    }
  }
  return distinguishNames(targets);
}

export function boardDraft(title: string, text: string) {
  if (!whiteboard.Board.shape.name.safeParse(title).success) return { error: "title" } as const;
  try {
    const lines = parseBulkStickyLines(text);
    if (lines.some((line) => line.length > WHITEBOARD_LIMITS.text)) return { error: "length" } as const;
    return { lines } as const;
  } catch {
    return { error: "lines" } as const;
  }
}

export function validTeamText(text: string) {
  return workspaceMessaging.operations.sendMessage.in.shape.text.safeParse(text).success;
}

type Action =
  | { destination: "team"; target: Target; text: string }
  | { destination: "board" | "project"; target: Target | null; lines: string[]; title: string };

type Stage = "create" | "write" | "link" | "send" | "audience";

/** A reviewed edit is a single import. Retain the exact request and revision on uncertain responses. */
export function prepareTransfer(scope: Scope, action: Action) {
  const requestId = crypto.randomUUID();
  let stage: Stage = action.destination === "team" ? "send" : "create";
  let boardId: string | null = null;
  let operation: WhiteboardOperationRequest | null = null;
  let written = false;
  return {
    get stage() {
      return stage;
    },
    get boardId() {
      return boardId;
    },
    async run(isCurrent: () => boolean) {
      const check = () => {
        if (!isCurrent() || scope.bearer !== getStoredSessionToken()) throw new Error("Session changed");
      };
      check();
      if (action.destination === "team") {
        // A private channel can become public while the review is open.
        if (action.target.audience !== "direct") {
          stage = "audience";
          const channels = await listChannels(scope.bearer);
          const current = channels.items.find((room) => room.roomId === action.target.value);
          if (!current?.isMember || current.archived || current.kind !== action.target.audience)
            throw new Error("Channel audience changed");
          check();
        }
        stage = "send";
        const sent = await sendRoomMessage(scope.bearer, action.target.value, {
          clientMessageId: requestId,
          text: action.text,
        });
        if (sent.authorUserId !== scope.userId || sent.roomId !== action.target.value || sent.text !== action.text)
          throw new Error("Message receipt mismatch");
        return;
      }
      if (!boardId) {
        const board = await createBoard({ name: action.title, requestId });
        if (board.ownerId !== scope.userId || board.role !== "owner" || board.archived)
          throw new Error("Board is not writable");
        boardId = board.id;
      }
      if (!written) {
        stage = "write";
        check();
        if (!operation) {
          const head = await readBoardHead(boardId);
          if (head.role !== "owner") throw new Error("Board ownership changed");
          const gestureId = crypto.randomUUID();
          const envelope = createStickyBatchEnvelope({
            boardId,
            clientId: crypto.randomUUID(),
            gestureId,
            variant: "rectangle",
            sizing: "fixed",
            items: action.lines.map((text, index) => ({
              id: crypto.randomUUID(),
              text,
              geometry: {
                x: 80 + (index % 3) * 304,
                y: 80 + Math.floor(index / 3) * 220,
                width: 280,
                height: 196,
                rotation: 0,
              },
            })),
          });
          operation = {
            apiVersion: "2026-09-01",
            boardId,
            requestId: gestureId,
            expectedRevision: { epoch: head.epoch, seq: head.seq },
            actor: {
              kind: "human",
              actorId: scope.userId,
              orgId: scope.orgId,
              role: head.role,
              scopes: ["board:read", "board:write"],
              delegatedBy: null,
            },
            commands: [...envelope.commands],
            provenance: {
              source: "import",
              model: null,
              skill: null,
              sourceArtifactId: null,
              sourceRevision: null,
              layoutHash: null,
              inputObjectIds: [],
            },
          };
        }
        check();
        const receipt = await executeBoardOperation(operation);
        if (receipt.boardId !== boardId || receipt.requestId !== operation.requestId)
          throw new Error("Board receipt mismatch");
        written = true;
      }
      if (action.destination === "project") {
        stage = "link";
        check();
        const projects = distinguishNames(await writableProjectOptions(scope.orgId, scope.userId));
        const project = projects.find((p) => p.value === action.target?.value && p.label === action.target?.label);
        if (!project) throw new Error("Project no longer available");
        check();
        const link = await linkProjectResource({ projectId: project.value, kind: "whiteboard", resourceId: boardId });
        if (link.projectId !== project.value || link.resourceId !== boardId || link.kind !== "whiteboard")
          throw new Error("Project link receipt mismatch");
      }
    },
  };
}
