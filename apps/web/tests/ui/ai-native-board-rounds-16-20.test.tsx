import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  AiNativeBoardStudio,
  computeBoardStudioTelemetry,
  filterBoardNodesByQuery,
  type BoardStudioNode,
  type BoardStudioAgentLane,
  type BoardStudioPeer,
} from "../../components/whiteboard/ai-native-board-studio";

const samplePeers: BoardStudioPeer[] = [
  { id: "u1", displayName: "Alice", peerKind: "human", in3dRoom: true },
  { id: "u2", displayName: "Bob", peerKind: "human", in3dRoom: true },
  { id: "a1", displayName: "Architect AI", peerKind: "ai_agent", in3dRoom: true },
];

const sampleNodes: BoardStudioNode[] = [
  { id: "n1", kind: "sticky", text: "WebRTC 10人直连方案", authorKind: "human", ghost: false },
  { id: "n2", kind: "sticky", text: "Yjs 视口分块与压缩", authorKind: "human", ghost: false },
  { id: "g1", kind: "sticky", text: "AI 建议：增加 3D 白板 LOD 4K 投影", authorKind: "ai_agent", ghost: true },
];

const sampleLanes: BoardStudioAgentLane[] = [
  { agentId: "agent-researcher", role: "Researcher", status: "active", handoffTo: "agent-architect" },
  { agentId: "agent-architect", role: "Architect", status: "active", handoffTo: "agent-reviewer" },
];

describe("Round 16 (11 issues): Tri-Party Board Header, 2D/Split/3D Room Switcher & 10-Peer P2P Pill", () => {
  it("R16-01: renders all 3 view modes (2D Canvas / Split 2D+3D / 3D Meeting Wall)", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByRole("tab", { name: /2D Canvas/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Split 2D\+3D/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /3D Meeting Wall/i })).toBeTruthy();
  });

  it("R16-02: defaults to Split 2D+3D view with aria-selected=true", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByRole("tab", { name: /Split 2D\+3D/i }).getAttribute("aria-selected")).toBe("true");
  });

  it("R16-03: switches to 3D Meeting Wall mode and shows direct 3D spatial projection panel", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.click(screen.getByRole("tab", { name: /3D Meeting Wall/i }));
    expect(screen.getByTestId("board-3d-projection-stage")).toBeTruthy();
  });

  it("R16-04: switches to 2D Canvas only mode and hides 3D stage", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.click(screen.getByRole("tab", { name: /2D Canvas/i }));
    expect(screen.queryByTestId("board-3d-projection-stage")).toBeNull();
  });

  it("R16-05: displays Zero-Server WebRTC P2P Mesh pill with human peer count / 10", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-p2p-pill").textContent).toContain("2/10");
  });

  it("R16-06: displays observer fallback banner when human peers exceed 10", () => {
    const twelveHumans: BoardStudioPeer[] = Array.from({ length: 12 }, (_, i) => ({
      id: `h-${i}`,
      displayName: `Human ${i}`,
      peerKind: "human",
      in3dRoom: true,
    }));
    render(<AiNativeBoardStudio boardId="b-arch" peers={twelveHumans} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-observer-banner")).toBeTruthy();
  });

  it("R16-07: displays Yjs CRDT 60fps Sync status pill", () => {
    render(<AiNativeBoardStudio boardId="b-arch" yjsSyncState="synced" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-yjs-pill").textContent).toContain("Yjs 60fps");
  });

  it("R16-08: displays Offline Outbox banner when yjsSyncState='offline' and pendingOutboxCount > 0", () => {
    render(<AiNativeBoardStudio boardId="b-arch" yjsSyncState="offline" pendingOutboxCount={5} peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-outbox-banner").textContent).toContain("5");
  });

  it("R16-09: invokes onViewModeChange callback when switching view tabs", () => {
    const onViewModeChange = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onViewModeChange={onViewModeChange} />);
    fireEvent.click(screen.getByRole("tab", { name: /3D Meeting Wall/i }));
    expect(onViewModeChange).toHaveBeenCalledWith("3d_wall");
  });

  it("R16-10: displays Local AI Runtime 2.0 badge on Desktop", () => {
    render(<AiNativeBoardStudio boardId="b-arch" clientPlatform="desktop" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-local-ai-pill").textContent).toContain("Runtime 2.0");
  });

  it("R16-11: renders cleanly with zero peers and zero nodes", () => {
    render(<AiNativeBoardStudio boardId="b-empty" peers={[]} nodes={[]} agentLanes={[]} />);
    expect(screen.getByTestId("board-p2p-pill").textContent).toContain("0/10");
  });
});

describe("Round 17 (11 issues): AI ↔ Human Non-Destructive Ghost Preview & Local AI Actions", () => {
  it("R17-01: highlights ghost preview banner when pending AI ghost nodes exist", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-ghost-banner").textContent).toContain("1");
  });

  it("R17-02: commits ghost nodes on Accept Ghost click and calls onAcceptGhost", () => {
    const onAcceptGhost = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onAcceptGhost={onAcceptGhost} />);
    fireEvent.click(screen.getByTestId("board-accept-ghost"));
    expect(onAcceptGhost).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("board-ghost-banner")).toBeNull();
  });

  it("R17-03: discards ghost nodes on Reject Ghost click and calls onRejectGhost", () => {
    const onRejectGhost = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onRejectGhost={onRejectGhost} />);
    fireEvent.click(screen.getByTestId("board-reject-ghost"));
    expect(onRejectGhost).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("board-ghost-banner")).toBeNull();
  });

  it("R17-04: triggers Local Sticky Clustering action via toolbar button", () => {
    const onRunLocalAi = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onRunLocalAi={onRunLocalAi} />);
    fireEvent.click(screen.getByTestId("board-ai-cluster"));
    expect(onRunLocalAi).toHaveBeenCalledWith("cluster_stickies");
  });

  it("R17-05: triggers Mermaid Synthesis action via toolbar button", () => {
    const onRunLocalAi = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onRunLocalAi={onRunLocalAi} />);
    fireEvent.click(screen.getByTestId("board-ai-mermaid"));
    expect(onRunLocalAi).toHaveBeenCalledWith("synthesize_mermaid");
  });

  it("R17-06: triggers Live Voice-to-Board scribing action via toolbar button", () => {
    const onRunLocalAi = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onRunLocalAi={onRunLocalAi} />);
    fireEvent.click(screen.getByTestId("board-ai-voice"));
    expect(onRunLocalAi).toHaveBeenCalledWith("voice_to_board");
  });

  it("R17-07: displays Browser WebGPU badge when clientPlatform='browser'", () => {
    render(<AiNativeBoardStudio boardId="b-arch" clientPlatform="browser" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-local-ai-pill").textContent).toContain("WebGPU");
  });

  it("R17-08: filters board nodes instantaneously with CJK search", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.change(screen.getByTestId("board-search-input"), { target: { value: "视口分块" } });
    expect(screen.getAllByTestId("board-node-card")).toHaveLength(1);
  });

  it("R17-09: filters board nodes with case-insensitive English search", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.change(screen.getByTestId("board-search-input"), { target: { value: "webrtc" } });
    expect(screen.getAllByTestId("board-node-card")).toHaveLength(1);
  });

  it("R17-10: hides ghost banner when no ghost nodes exist", () => {
    const nonGhost = sampleNodes.filter((n) => !n.ghost);
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={nonGhost} agentLanes={sampleLanes} />);
    expect(screen.queryByTestId("board-ghost-banner")).toBeNull();
  });

  it("R17-11: distinguishes AI-authored nodes visually with AI badge", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByText(/AI Proposal/i)).toBeTruthy();
  });
});

describe("Round 18 (11 issues): AI ↔ AI Multi-Agent Spatial Lanes & Human-in-the-Loop Pause", () => {
  it("R18-01: renders all active AI agent spatial lanes", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getAllByTestId("board-agent-lane")).toHaveLength(2);
  });

  it("R18-02: displays visual handoff target for AI ↔ AI pipeline", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByText(/→ agent-architect/)).toBeTruthy();
  });

  it("R18-03: allows human to pause an AI agent lane via Pause button", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    const pauseBtn = screen.getAllByTestId("board-agent-pause-btn")[0]!;
    fireEvent.click(pauseBtn);
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R18-04: invokes onToggleAgentPause callback with agentId and paused boolean", () => {
    const onToggleAgentPause = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onToggleAgentPause={onToggleAgentPause} />);
    fireEvent.click(screen.getAllByTestId("board-agent-pause-btn")[0]!);
    expect(onToggleAgentPause).toHaveBeenCalledWith("agent-researcher", true);
  });

  it("R18-05: resumes paused agent on second click", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    const pauseBtn = screen.getAllByTestId("board-agent-pause-btn")[0]!;
    fireEvent.click(pauseBtn);
    fireEvent.click(pauseBtn);
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("R18-06: shows empty state when no AI agents are currently orchestrating", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={[]} />);
    expect(screen.getByTestId("board-agent-lanes-empty")).toBeTruthy();
  });

  it("R18-07: displays role label for each AI agent lane", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByText(/Researcher/)).toBeTruthy();
    expect(screen.getByText(/Architect/)).toBeTruthy();
  });

  it("R18-08: displays Tri-Party collaboration summary (Humans + AI Agents)", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-triparty-summary").textContent).toContain("2 Humans");
    expect(screen.getByTestId("board-triparty-summary").textContent).toContain("1 AI");
  });

  it("R18-09: supports Undo Last AI Turn button", () => {
    const onUndoAiTurn = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onUndoAiTurn={onUndoAiTurn} />);
    fireEvent.click(screen.getByTestId("board-undo-ai-turn"));
    expect(onUndoAiTurn).toHaveBeenCalledTimes(1);
  });

  it("R18-10: labels agent lane section with aria-label for screen readers", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByLabelText(/AI Agent Spatial Lanes/i)).toBeTruthy();
  });

  it("R18-11: renders cleanly with 6 concurrent AI agent lanes", () => {
    const sixLanes: BoardStudioAgentLane[] = Array.from({ length: 6 }, (_, i) => ({
      agentId: `ag-${i}`,
      role: `Agent ${i}`,
      status: "active",
    }));
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sixLanes} />);
    expect(screen.getAllByTestId("board-agent-lane")).toHaveLength(6);
  });
});

describe("Round 19 (11 issues): 3D Meeting Room Direct Board Projection Controls", () => {
  it("R19-01: renders 3D mount selector buttons (Wall / Easel / Tabletop)", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-3d-mount-wall")).toBeTruthy();
    expect(screen.getByTestId("board-3d-mount-easel")).toBeTruthy();
    expect(screen.getByTestId("board-3d-mount-tabletop")).toBeTruthy();
  });

  it("R19-02: switches 3D mount surface to Tabletop and updates status label", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.click(screen.getByTestId("board-3d-mount-tabletop"));
    expect(screen.getByTestId("board-3d-projection-stage").textContent).toContain("tabletop");
  });

  it("R19-03: toggles 3D Laser Pointer projection cleanly", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    const btn = screen.getByTestId("board-3d-laser-toggle");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R19-04: invokes onFocus3dCamera when Focus Camera on Board is clicked", () => {
    const onFocus3dCamera = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} onFocus3dCamera={onFocus3dCamera} />);
    fireEvent.click(screen.getByTestId("board-3d-focus-camera"));
    expect(onFocus3dCamera).toHaveBeenCalledTimes(1);
  });

  it("R19-05: displays live 3D LOD resolution tier badge (4K / 2K / 1K)", () => {
    render(<AiNativeBoardStudio boardId="b-arch" board3dLodLabel="4K @ 30fps" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-3d-lod-badge").textContent).toContain("4K @ 30fps");
  });

  it("R19-06: displays 3D Room participants count currently viewing the board", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-3d-projection-stage").textContent).toContain("3 in 3D Room");
  });

  it("R19-07: switches 3D mount to Easel cleanly", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.click(screen.getByTestId("board-3d-mount-easel"));
    expect(screen.getByTestId("board-3d-projection-stage").textContent).toContain("easel");
  });

  it("R19-08: displays zero-extra-server WebRTC projection indicator", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-3d-projection-stage").textContent).toContain("Zero-Server P2P");
  });

  it("R19-09: supports invoking onRetryOutbox from offline banner", () => {
    const onRetryOutbox = vi.fn();
    render(<AiNativeBoardStudio boardId="b-arch" yjsSyncState="offline" pendingOutboxCount={3} onRetryOutbox={onRetryOutbox} peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.click(screen.getByTestId("board-retry-outbox"));
    expect(onRetryOutbox).toHaveBeenCalledTimes(1);
  });

  it("R19-10: shows Reconnecting label when yjsSyncState='reconnecting'", () => {
    render(<AiNativeBoardStudio boardId="b-arch" yjsSyncState="reconnecting" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByTestId("board-yjs-pill").textContent).toContain("Reconnecting");
  });

  it("R19-11: shows no-match empty state when search finds 0 nodes", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    fireEvent.change(screen.getByTestId("board-search-input"), { target: { value: "zzzz-no-match" } });
    expect(screen.getByTestId("board-empty-nodes")).toBeTruthy();
  });
});

describe("Round 20 (11 issues): Full-Scale 10-Peer Mesh, 5,000-Node Filter & 50-Org Stress Benchmarks", () => {
  it("R20-01: computes exact 10-peer P2P mesh edges (45) and 0 observer overflow", () => {
    const tenHumans: BoardStudioPeer[] = Array.from({ length: 10 }, (_, i) => ({
      id: `h-${i}`,
      displayName: `H${i}`,
      peerKind: "human",
      in3dRoom: true,
    }));
    const t = computeBoardStudioTelemetry(tenHumans, sampleNodes);
    expect(t.meshHumanCount).toBe(10);
    expect(t.meshEdges).toBe(45);
    expect(t.observerOverflow).toBe(0);
  });

  it("R20-02: caps meshHumanCount at 10 and reports exact observerOverflow for 14 humans", () => {
    const fourteen: BoardStudioPeer[] = Array.from({ length: 14 }, (_, i) => ({
      id: `h-${i}`,
      displayName: `H${i}`,
      peerKind: "human",
      in3dRoom: true,
    }));
    const t = computeBoardStudioTelemetry(fourteen, sampleNodes);
    expect(t.meshHumanCount).toBe(10);
    expect(t.observerOverflow).toBe(4);
  });

  it("R20-03: counts ghostCount and canonicalCount accurately", () => {
    const t = computeBoardStudioTelemetry(samplePeers, sampleNodes);
    expect(t.ghostCount).toBe(1);
    expect(t.canonicalCount).toBe(2);
  });

  it("R20-04: filters 5,000 board nodes in < 50ms", () => {
    const bulk: BoardStudioNode[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `n-${i}`,
      kind: "sticky",
      text: i === 4321 ? "核心架构：3D会议室直连白板" : `Sticky note #${i}`,
      authorKind: i % 3 === 0 ? "ai_agent" : "human",
      ghost: false,
    }));
    const start = performance.now();
    const hits = filterBoardNodesByQuery(bulk, "3D会议室直连白板");
    const elapsed = performance.now() - start;
    expect(hits).toHaveLength(1);
    expect(hits[0]!.id).toBe("n-4321");
    expect(elapsed).toBeLessThan(50);
  });

  it("R20-05: returns all nodes when query is blank", () => {
    expect(filterBoardNodesByQuery(sampleNodes, "   ")).toHaveLength(3);
  });

  it("R20-06: computes telemetry across 50 concurrent organizations in < 20ms", () => {
    const start = performance.now();
    for (let org = 0; org < 50; org++) {
      const peers: BoardStudioPeer[] = Array.from({ length: (org % 10) + 1 }, (_, i) => ({
        id: `org-${org}-u-${i}`,
        displayName: `U${i}`,
        peerKind: "human",
        in3dRoom: true,
      }));
      const t = computeBoardStudioTelemetry(peers, sampleNodes);
      expect(t.meshHumanCount).toBeLessThanOrEqual(10);
    }
    expect(performance.now() - start).toBeLessThan(20);
  });

  it("R20-07: renders studio with role='tablist' for keyboard accessibility", () => {
    render(<AiNativeBoardStudio boardId="b-arch" peers={samplePeers} nodes={sampleNodes} agentLanes={sampleLanes} />);
    expect(screen.getByRole("tablist")).toBeTruthy();
  });

  it("R20-08: counts aiPeerCount separately from human peers", () => {
    const t = computeBoardStudioTelemetry(samplePeers, sampleNodes);
    expect(t.aiPeerCount).toBe(1);
  });

  it("R20-09: counts in3dRoomCount accurately", () => {
    const t = computeBoardStudioTelemetry(samplePeers, sampleNodes);
    expect(t.in3dRoomCount).toBe(3);
  });

  it("R20-10: handles zero peers & zero nodes cleanly without NaN", () => {
    const t = computeBoardStudioTelemetry([], []);
    expect(t.meshEdges).toBe(0);
    expect(t.canonicalCount).toBe(0);
  });

  it("R20-11: does not mutate input peers or nodes arrays", () => {
    const pCopy = [...samplePeers];
    const nCopy = [...sampleNodes];
    computeBoardStudioTelemetry(pCopy, nCopy);
    filterBoardNodesByQuery(nCopy, "Yjs");
    expect(pCopy).toHaveLength(3);
    expect(nCopy).toHaveLength(3);
  });
});
