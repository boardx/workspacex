"use client";

import React, { useMemo, useState } from "react";

export type BoardStudioViewMode = "2d_canvas" | "split_2d_3d" | "3d_wall";
export type BoardStudioMountSurface = "wall" | "easel" | "tabletop";
export type BoardStudioYjsState = "synced" | "reconnecting" | "offline";
export type BoardStudioLocalAiAction = "cluster_stickies" | "synthesize_mermaid" | "voice_to_board";

export interface BoardStudioPeer {
  id: string;
  displayName: string;
  peerKind: "human" | "ai_agent";
  in3dRoom: boolean;
}

export interface BoardStudioNode {
  id: string;
  kind: "sticky" | "frame" | "shape" | "connector" | "text";
  text: string;
  authorKind: "human" | "ai_agent";
  ghost: boolean;
}

export interface BoardStudioAgentLane {
  agentId: string;
  role: string;
  status: "active" | "paused_by_human";
  handoffTo?: string;
}

export interface BoardStudioTelemetry {
  meshHumanCount: number;
  meshEdges: number;
  observerOverflow: number;
  aiPeerCount: number;
  in3dRoomCount: number;
  ghostCount: number;
  canonicalCount: number;
}

export const MAX_BOARD_STUDIO_MESH_PEERS = 10;

export function computeBoardStudioTelemetry(
  peers: readonly BoardStudioPeer[],
  nodes: readonly BoardStudioNode[],
): BoardStudioTelemetry {
  const humanPeers = peers.filter((p) => p.peerKind === "human");
  const aiPeerCount = peers.filter((p) => p.peerKind === "ai_agent").length;
  const in3dRoomCount = peers.filter((p) => p.in3dRoom).length;

  const meshHumanCount = Math.min(MAX_BOARD_STUDIO_MESH_PEERS, humanPeers.length);
  const observerOverflow = Math.max(0, humanPeers.length - MAX_BOARD_STUDIO_MESH_PEERS);
  const meshEdges = (meshHumanCount * Math.max(0, meshHumanCount - 1)) / 2;

  const ghostCount = nodes.filter((n) => n.ghost).length;
  const canonicalCount = nodes.length - ghostCount;

  return {
    meshHumanCount,
    meshEdges,
    observerOverflow,
    aiPeerCount,
    in3dRoomCount,
    ghostCount,
    canonicalCount,
  };
}

export function filterBoardNodesByQuery(
  nodes: readonly BoardStudioNode[],
  query: string,
): BoardStudioNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...nodes];
  }
  return nodes.filter((n) => n.text.toLowerCase().includes(needle));
}

export interface AiNativeBoardStudioProps {
  boardId: string;
  clientPlatform?: "desktop" | "browser";
  yjsSyncState?: BoardStudioYjsState;
  pendingOutboxCount?: number;
  board3dLodLabel?: string;
  peers: readonly BoardStudioPeer[];
  nodes: readonly BoardStudioNode[];
  agentLanes: readonly BoardStudioAgentLane[];
  onViewModeChange?: (mode: BoardStudioViewMode) => void;
  onAcceptGhost?: () => void;
  onRejectGhost?: () => void;
  onRunLocalAi?: (action: BoardStudioLocalAiAction) => void;
  onToggleAgentPause?: (agentId: string, paused: boolean) => void;
  onUndoAiTurn?: () => void;
  onFocus3dCamera?: () => void;
  onRetryOutbox?: () => void;
}

const VIEW_TABS: ReadonlyArray<{ id: BoardStudioViewMode; label: string }> = [
  { id: "2d_canvas", label: "2D Canvas" },
  { id: "split_2d_3d", label: "Split 2D+3D" },
  { id: "3d_wall", label: "3D Meeting Wall" },
];

export function AiNativeBoardStudio({
  boardId,
  clientPlatform = "desktop",
  yjsSyncState = "synced",
  pendingOutboxCount = 0,
  board3dLodLabel = "4K @ 30fps",
  peers,
  nodes,
  agentLanes,
  onViewModeChange,
  onAcceptGhost,
  onRejectGhost,
  onRunLocalAi,
  onToggleAgentPause,
  onUndoAiTurn,
  onFocus3dCamera,
  onRetryOutbox,
}: AiNativeBoardStudioProps) {
  const [viewMode, setViewMode] = useState<BoardStudioViewMode>("split_2d_3d");
  const [mountSurface, setMountSurface] = useState<BoardStudioMountSurface>("wall");
  const [laserOn, setLaserOn] = useState(false);
  const [ghostResolved, setGhostResolved] = useState<"none" | "accepted" | "rejected">("none");
  const [pausedAgents, setPausedAgents] = useState<ReadonlySet<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");

  const effectiveNodes = useMemo(() => {
    if (ghostResolved === "accepted") {
      return nodes.map((n) => ({ ...n, ghost: false }));
    }
    if (ghostResolved === "rejected") {
      return nodes.filter((n) => !n.ghost);
    }
    return nodes;
  }, [nodes, ghostResolved]);

  const telemetry = useMemo(
    () => computeBoardStudioTelemetry(peers, effectiveNodes),
    [peers, effectiveNodes],
  );
  const visibleNodes = useMemo(
    () => filterBoardNodesByQuery(effectiveNodes, searchQuery),
    [effectiveNodes, searchQuery],
  );

  const localAiLabel =
    clientPlatform === "desktop" ? "Local AI · Runtime 2.0" : "Local AI · Browser WebGPU";

  const yjsLabel =
    yjsSyncState === "synced"
      ? "Yjs 60fps Synced"
      : yjsSyncState === "reconnecting"
        ? "Yjs Reconnecting"
        : "Yjs Offline";

  const handleViewChange = (next: BoardStudioViewMode) => {
    setViewMode(next);
    onViewModeChange?.(next);
  };

  const handleAcceptGhost = () => {
    setGhostResolved("accepted");
    onAcceptGhost?.();
  };

  const handleRejectGhost = () => {
    setGhostResolved("rejected");
    onRejectGhost?.();
  };

  const handleTogglePause = (agentId: string) => {
    const nextPaused = !pausedAgents.has(agentId);
    setPausedAgents((prev) => {
      const next = new Set(prev);
      if (nextPaused) {
        next.add(agentId);
      } else {
        next.delete(agentId);
      }
      return next;
    });
    onToggleAgentPause?.(agentId, nextPaused);
  };

  return (
    <section
      aria-label={`AI-Native Board Studio ${boardId}`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-foreground"
    >
      {/* Header: Board Title, 2D/Split/3D Switcher & Live Telemetry Pills */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-foreground">Board · {boardId}</h2>
          <div
            role="tablist"
            aria-label="Board Spatial View Mode"
            className="flex items-center gap-1 rounded-md bg-muted p-1"
          >
            {VIEW_TABS.map((tab) => {
              const selected = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleViewChange(tab.id)}
                  className={
                    selected
                      ? "rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors"
                      : "rounded px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-card hover:text-foreground transition-colors"
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            data-testid="board-triparty-summary"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-foreground"
          >
            {telemetry.meshHumanCount} Humans · {telemetry.aiPeerCount} AI
          </span>
          <span
            data-testid="board-p2p-pill"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-foreground"
          >
            P2P Mesh {telemetry.meshHumanCount}/{MAX_BOARD_STUDIO_MESH_PEERS}
          </span>
          <span
            data-testid="board-yjs-pill"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-foreground"
          >
            {yjsLabel}
          </span>
          <span
            data-testid="board-local-ai-pill"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-foreground"
          >
            {localAiLabel}
          </span>
        </div>
      </header>

      {/* Observer Capacity Banner (>10 human peers) */}
      {telemetry.observerOverflow > 0 && (
        <div
          data-testid="board-observer-banner"
          className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-warning"
        >
          Zero-Server WebRTC P2P Mesh capped at {MAX_BOARD_STUDIO_MESH_PEERS} interactive editors.{" "}
          {telemetry.observerOverflow} additional participants are in read-only observer mode.
        </div>
      )}

      {/* Yjs Offline Outbox Queue Banner */}
      {yjsSyncState !== "synced" && pendingOutboxCount > 0 && (
        <div
          data-testid="board-outbox-banner"
          className="flex items-center justify-between rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground"
        >
          <span>{pendingOutboxCount} offline board edits queued in Yjs outbox.</span>
          <button
            type="button"
            data-testid="board-retry-outbox"
            onClick={() => onRetryOutbox?.()}
            className="rounded bg-primary px-2.5 py-1 text-xs text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Sync Now
          </button>
        </div>
      )}

      {/* Non-Destructive AI Ghost Preview Banner */}
      {telemetry.ghostCount > 0 && (
        <div
          data-testid="board-ghost-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs"
        >
          <span className="font-medium text-foreground">
            AI Ghost Preview: {telemetry.ghostCount} non-destructive proposal(s) awaiting review
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="board-accept-ghost"
              onClick={handleAcceptGhost}
              className="rounded bg-primary px-2.5 py-1 text-xs text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Accept Ghost
            </button>
            <button
              type="button"
              data-testid="board-reject-ghost"
              onClick={handleRejectGhost}
              className="rounded border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-muted transition-colors"
            >
              Reject Ghost
            </button>
          </div>
        </div>
      )}

      {/* Local AI Action Toolbar & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="board-ai-cluster"
            onClick={() => onRunLocalAi?.("cluster_stickies")}
            className="rounded border border-border bg-card px-2.5 py-1 text-foreground hover:bg-muted transition-colors"
          >
            Cluster Stickies (Local)
          </button>
          <button
            type="button"
            data-testid="board-ai-mermaid"
            onClick={() => onRunLocalAi?.("synthesize_mermaid")}
            className="rounded border border-border bg-card px-2.5 py-1 text-foreground hover:bg-muted transition-colors"
          >
            Generate Mermaid
          </button>
          <button
            type="button"
            data-testid="board-ai-voice"
            onClick={() => onRunLocalAi?.("voice_to_board")}
            className="rounded border border-border bg-card px-2.5 py-1 text-foreground hover:bg-muted transition-colors"
          >
            Voice to Board
          </button>
          <button
            type="button"
            data-testid="board-undo-ai-turn"
            onClick={() => onUndoAiTurn?.()}
            className="rounded border border-border bg-card px-2.5 py-1 text-foreground hover:bg-muted transition-colors"
          >
            Undo Last AI Turn
          </button>
        </div>

        <input
          type="search"
          data-testid="board-search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search board nodes (CJK / EN)..."
          className="rounded border border-border bg-card px-2.5 py-1 text-xs text-foreground placeholder:text-muted-foreground"
        />
      </div>

      {/* 3D Meeting Room Direct Spatial Board Projection Stage */}
      {viewMode !== "2d_canvas" && (
        <div
          data-testid="board-3d-projection-stage"
          className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              3D Meeting Room Spatial Board ({mountSurface} · {telemetry.in3dRoomCount} in 3D Room · Zero-Server P2P)
            </span>
            <span
              data-testid="board-3d-lod-badge"
              className="rounded border border-border bg-card px-2 py-0.5 text-muted-foreground"
            >
              LOD: {board3dLodLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="board-3d-mount-wall"
              aria-pressed={mountSurface === "wall"}
              onClick={() => setMountSurface("wall")}
              className="rounded border border-border bg-card px-2 py-0.5 text-foreground hover:bg-muted transition-colors"
            >
              Wall
            </button>
            <button
              type="button"
              data-testid="board-3d-mount-easel"
              aria-pressed={mountSurface === "easel"}
              onClick={() => setMountSurface("easel")}
              className="rounded border border-border bg-card px-2 py-0.5 text-foreground hover:bg-muted transition-colors"
            >
              Easel
            </button>
            <button
              type="button"
              data-testid="board-3d-mount-tabletop"
              aria-pressed={mountSurface === "tabletop"}
              onClick={() => setMountSurface("tabletop")}
              className="rounded border border-border bg-card px-2 py-0.5 text-foreground hover:bg-muted transition-colors"
            >
              Tabletop
            </button>
            <button
              type="button"
              data-testid="board-3d-laser-toggle"
              aria-pressed={laserOn}
              onClick={() => setLaserOn((prev) => !prev)}
              className="rounded border border-border bg-card px-2 py-0.5 text-foreground hover:bg-muted transition-colors"
            >
              {laserOn ? "3D Laser On" : "3D Laser Off"}
            </button>
            <button
              type="button"
              data-testid="board-3d-focus-camera"
              onClick={() => onFocus3dCamera?.()}
              className="rounded bg-primary px-2.5 py-0.5 text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Focus Camera
            </button>
          </div>
        </div>
      )}

      {/* AI ↔ AI Multi-Agent Spatial Lanes */}
      <div
        aria-label="AI Agent Spatial Lanes"
        className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3 text-xs"
      >
        <span className="font-medium text-foreground">AI ↔ AI Multi-Agent Spatial Lanes</span>
        {agentLanes.length === 0 ? (
          <p data-testid="board-agent-lanes-empty" className="text-muted-foreground">
            No active AI agent spatial lanes.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {agentLanes.map((lane) => {
              const isPaused = pausedAgents.has(lane.agentId) || lane.status === "paused_by_human";
              return (
                <li
                  key={lane.agentId}
                  data-testid="board-agent-lane"
                  className="flex items-center justify-between rounded border border-border bg-card px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">{lane.role}</span>
                    <span className="text-muted-foreground">({lane.agentId})</span>
                    {lane.handoffTo && (
                      <span className="text-muted-foreground">→ {lane.handoffTo}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="board-agent-pause-btn"
                    aria-pressed={isPaused}
                    onClick={() => handleTogglePause(lane.agentId)}
                    className="rounded border border-border bg-muted px-2 py-0.5 text-foreground hover:bg-card transition-colors"
                  >
                    {isPaused ? "Paused" : "Pause"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 2D Canonical & Ghost Nodes List */}
      <div className="flex flex-col gap-2">
        {visibleNodes.length === 0 ? (
          <div
            data-testid="board-empty-nodes"
            className="rounded-md border border-border bg-muted px-3 py-4 text-center text-xs text-muted-foreground"
          >
            No matching board nodes.
          </div>
        ) : (
          visibleNodes.map((node) => (
            <article
              key={node.id}
              data-testid="board-node-card"
              className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-sm"
            >
              <span className="text-foreground">{node.text}</span>
              <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {node.ghost ? "AI Proposal" : node.authorKind === "ai_agent" ? "AI" : "Human"}
              </span>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
