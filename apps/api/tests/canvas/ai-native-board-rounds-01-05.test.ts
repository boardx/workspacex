import { describe, expect, it } from "vitest";
import {
  extractSpatialBoardContext,
  evaluateAiGhostProposal,
  orchestrateMultiAgentSpatialLanes,
  recordBoardProvenanceTurn,
  runLocalAiBoardEnhancer,
  type BoardSpatialNode,
  type AiGhostProposal,
  type SpatialAgentLaneRequest,
  type BoardProvenanceEntry,
} from "../../src/domain/canvas/ai-native-board-orchestrator";

const sampleNodes: BoardSpatialNode[] = [
  { id: "n1", kind: "sticky", text: "WebRTC 10人直连延迟优化", x: 100, y: 100, width: 200, height: 120, authorKind: "human", authorId: "u1" },
  { id: "n2", kind: "sticky", text: "Yjs 离线同步与快照压缩", x: 340, y: 120, width: 200, height: 120, authorKind: "human", authorId: "u2" },
  { id: "n3", kind: "frame", text: "AI 架构区", x: 2000, y: 2000, width: 600, height: 400, authorKind: "ai_agent", authorId: "agent-arch" },
  { id: "n4", kind: "connector", text: "feeds", x: 300, y: 150, width: 40, height: 10, fromId: "n1", toId: "n2", authorKind: "human", authorId: "u1" },
];

describe("Round 1 (11 issues): AI-Native Board Viewport/Lasso Spatial Context Extractor", () => {
  it("R01-01: extracts only nodes intersecting active viewport bounding box", () => {
    const ctx = extractSpatialBoardContext(sampleNodes, { viewport: { x: 0, y: 0, width: 800, height: 600 }, maxTokenBudget: 1000 });
    expect(ctx.includedNodeIds).toEqual(["n1", "n2", "n4"]);
    expect(ctx.omittedCount).toBe(1);
  });

  it("R01-02: prioritizes explicitly selectedNodeIds even if outside viewport", () => {
    const ctx = extractSpatialBoardContext(sampleNodes, { selectedNodeIds: ["n3"], maxTokenBudget: 1000 });
    expect(ctx.includedNodeIds).toEqual(["n3"]);
  });

  it("R01-03: enforces strict maxTokenBudget and marks truncated=true when exceeded", () => {
    const largeNodes: BoardSpatialNode[] = Array.from({ length: 40 }, (_, i) => ({
      id: `s-${i}`,
      kind: "sticky",
      text: `Detailed architecture note number ${i} with context about spatial board`,
      x: i * 10,
      y: 0,
      width: 100,
      height: 100,
      authorKind: "human",
      authorId: "u1",
    }));
    const ctx = extractSpatialBoardContext(largeNodes, { maxTokenBudget: 120 });
    expect(ctx.estimatedTokens).toBeLessThanOrEqual(120);
    expect(ctx.truncated).toBe(true);
  });

  it("R01-04: emits clean Mermaid graph representation without leaking raw x/y coordinates", () => {
    const ctx = extractSpatialBoardContext(sampleNodes, { viewport: { x: 0, y: 0, width: 800, height: 600 }, maxTokenBudget: 1000 });
    expect(ctx.mermaidSummary).toContain("flowchart LR");
    expect(ctx.mermaidSummary).toContain("n1 --> n2");
    expect(ctx.mermaidSummary).not.toContain("x:");
  });

  it("R01-05: computes exact bounding box of extracted nodes", () => {
    const ctx = extractSpatialBoardContext(sampleNodes.slice(0, 2), { maxTokenBudget: 1000 });
    expect(ctx.bounds).toEqual({ minX: 100, minY: 100, maxX: 540, maxY: 240 });
  });

  it("R01-06: redacts inline API keys / bearer tokens from extracted text before LLM prompt", () => {
    const leaky: BoardSpatialNode[] = [
      { id: "s1", kind: "sticky", text: "Key sk-1234567890abcdef1234", x: 0, y: 0, width: 100, height: 100, authorKind: "human", authorId: "u1" },
    ];
    const ctx = extractSpatialBoardContext(leaky, { maxTokenBudget: 500 });
    expect(ctx.serializedPrompt).not.toContain("sk-1234567890");
    expect(ctx.serializedPrompt).toContain("[REDACTED]");
  });

  it("R01-07: handles empty board cleanly without throwing", () => {
    const ctx = extractSpatialBoardContext([], { maxTokenBudget: 500 });
    expect(ctx.includedNodeIds).toEqual([]);
    expect(ctx.bounds).toBeNull();
  });

  it("R01-08: preserves authorKind distinction ('human' vs 'ai_agent') in context stats", () => {
    const ctx = extractSpatialBoardContext(sampleNodes, { maxTokenBudget: 2000 });
    expect(ctx.humanNodeCount).toBe(3);
    expect(ctx.aiNodeCount).toBe(1);
  });

  it("R01-09: includes connectors only when both endpoints are present", () => {
    const ctx = extractSpatialBoardContext(sampleNodes, { selectedNodeIds: ["n1", "n4"], maxTokenBudget: 1000 });
    expect(ctx.mermaidSummary).not.toContain("n1 --> n2");
  });

  it("R01-10: clamps negative or zero maxTokenBudget safely to minimum 64 tokens", () => {
    const ctx = extractSpatialBoardContext(sampleNodes, { maxTokenBudget: -5 });
    expect(ctx.estimatedTokens).toBeLessThanOrEqual(64);
  });

  it("R01-11: never mutates caller's nodes array", () => {
    const copy = [...sampleNodes];
    extractSpatialBoardContext(copy, { maxTokenBudget: 1000 });
    expect(copy).toHaveLength(4);
  });
});

describe("Round 2 (11 issues): Non-Destructive AI Ghost Preview Layer & Transactional Commit", () => {
  const proposal: AiGhostProposal = {
    aiTurnId: "turn-01",
    agentId: "agent-architect",
    operations: [
      { opId: "op-1", action: "create", targetId: "g-1", node: { id: "g-1", kind: "sticky", text: "Proposed Idea A", x: 600, y: 100, width: 200, height: 120, authorKind: "ai_agent", authorId: "agent-architect" } },
      { opId: "op-2", action: "create", targetId: "g-2", node: { id: "g-2", kind: "sticky", text: "Proposed Idea B", x: 600, y: 260, width: 200, height: 120, authorKind: "ai_agent", authorId: "agent-architect" } },
    ],
  };

  it("R02-01: keeps canonical nodes completely untouched in 'preview' decision mode", () => {
    const res = evaluateAiGhostProposal(sampleNodes, proposal, { decision: "preview" });
    expect(res.canonicalCommitted).toBe(false);
    expect(res.nextCanonicalNodes).toHaveLength(sampleNodes.length);
    expect(res.ghostOverlayNodes).toHaveLength(2);
  });

  it("R02-02: commits all ghost operations atomically into canonical nodes on 'accept_all'", () => {
    const res = evaluateAiGhostProposal(sampleNodes, proposal, { decision: "accept_all" });
    expect(res.canonicalCommitted).toBe(true);
    expect(res.nextCanonicalNodes).toHaveLength(sampleNodes.length + 2);
    expect(res.ghostOverlayNodes).toEqual([]);
  });

  it("R02-03: supports partial acceptance by acceptedOpIds", () => {
    const res = evaluateAiGhostProposal(sampleNodes, proposal, { decision: "accept_partial", acceptedOpIds: ["op-1"] });
    expect(res.canonicalCommitted).toBe(true);
    expect(res.committedOpIds).toEqual(["op-1"]);
    expect(res.nextCanonicalNodes.some((n) => n.id === "g-1")).toBe(true);
    expect(res.nextCanonicalNodes.some((n) => n.id === "g-2")).toBe(false);
  });

  it("R02-04: discards all ghost operations cleanly on 'reject'", () => {
    const res = evaluateAiGhostProposal(sampleNodes, proposal, { decision: "reject" });
    expect(res.canonicalCommitted).toBe(false);
    expect(res.ghostOverlayNodes).toEqual([]);
    expect(res.nextCanonicalNodes).toHaveLength(sampleNodes.length);
  });

  it("R02-05: blocks AI delete operation targeting a human-locked node fail-closed", () => {
    const lockedNodes: BoardSpatialNode[] = [{ ...sampleNodes[0]!, lockedByHuman: true }];
    const destructive: AiGhostProposal = {
      aiTurnId: "turn-02",
      agentId: "agent-clean",
      operations: [{ opId: "op-del", action: "delete", targetId: "n1" }],
    };
    const res = evaluateAiGhostProposal(lockedNodes, destructive, { decision: "accept_all" });
    expect(res.blockedOpIds).toEqual(["op-del"]);
    expect(res.nextCanonicalNodes).toHaveLength(1);
  });

  it("R02-06: applies non-destructive update operation to unlocked node", () => {
    const upd: AiGhostProposal = {
      aiTurnId: "turn-03",
      agentId: "agent-editor",
      operations: [{ opId: "op-u1", action: "update", targetId: "n1", patch: { text: "Refined Title" } }],
    };
    const res = evaluateAiGhostProposal(sampleNodes, upd, { decision: "accept_all" });
    expect(res.nextCanonicalNodes.find((n) => n.id === "n1")!.text).toBe("Refined Title");
  });

  it("R02-07: tags every committed AI-created node with aiTurnId for single-click rollback", () => {
    const res = evaluateAiGhostProposal(sampleNodes, proposal, { decision: "accept_all" });
    const added = res.nextCanonicalNodes.find((n) => n.id === "g-1")!;
    expect(added.aiTurnId).toBe("turn-01");
  });

  it("R02-08: prevents duplicate node id creation idempotently", () => {
    const dup: AiGhostProposal = {
      aiTurnId: "turn-04",
      agentId: "agent-a",
      operations: [{ opId: "op-dup", action: "create", targetId: "n1", node: sampleNodes[0]! }],
    };
    const res = evaluateAiGhostProposal(sampleNodes, dup, { decision: "accept_all" });
    expect(res.nextCanonicalNodes.filter((n) => n.id === "n1")).toHaveLength(1);
  });

  it("R02-09: handles empty proposal operations cleanly", () => {
    const empty: AiGhostProposal = { aiTurnId: "turn-empty", agentId: "a", operations: [] };
    const res = evaluateAiGhostProposal(sampleNodes, empty, { decision: "accept_all" });
    expect(res.committedOpIds).toEqual([]);
  });

  it("R02-10: caps single AI turn operations to 50 to prevent canvas flooding", () => {
    const huge: AiGhostProposal = {
      aiTurnId: "turn-huge",
      agentId: "agent-flood",
      operations: Array.from({ length: 70 }, (_, i) => ({
        opId: `op-${i}`,
        action: "create" as const,
        targetId: `bulk-${i}`,
        node: { id: `bulk-${i}`, kind: "sticky" as const, text: `S${i}`, x: i * 10, y: 0, width: 100, height: 100, authorKind: "ai_agent" as const, authorId: "agent-flood" },
      })),
    };
    const res = evaluateAiGhostProposal(sampleNodes, huge, { decision: "accept_all" });
    expect(res.committedOpIds).toHaveLength(50);
  });

  it("R02-11: does not mutate input canonical nodes array", () => {
    const copy = sampleNodes.map((n) => ({ ...n }));
    evaluateAiGhostProposal(copy, proposal, { decision: "accept_all" });
    expect(copy).toHaveLength(4);
  });
});

describe("Round 3 (11 issues): AI ↔ AI Multi-Agent Spatial Lane Locking & Visual Handoff DAG", () => {
  const requests: SpatialAgentLaneRequest[] = [
    { agentId: "agent-researcher", role: "Researcher", stageOrder: 1, desiredWidth: 400, desiredHeight: 300 },
    { agentId: "agent-architect", role: "Architect", stageOrder: 2, desiredWidth: 400, desiredHeight: 300, dependsOnAgentId: "agent-researcher" },
    { agentId: "agent-reviewer", role: "Reviewer", stageOrder: 3, desiredWidth: 400, desiredHeight: 300, dependsOnAgentId: "agent-architect" },
  ];

  it("R03-01: assigns strictly non-overlapping spatial frame leases to concurrent AI agents", () => {
    const plan = orchestrateMultiAgentSpatialLanes(requests, { originX: 100, originY: 100, gapPx: 80 });
    expect(plan.lanes).toHaveLength(3);
    for (let i = 1; i < plan.lanes.length; i++) {
      const prev = plan.lanes[i - 1]!;
      const curr = plan.lanes[i]!;
      expect(curr.frame.x).toBeGreaterThanOrEqual(prev.frame.x + prev.frame.width + 80);
    }
  });

  it("R03-02: generates visual handoff connector edges matching dependsOnAgentId", () => {
    const plan = orchestrateMultiAgentSpatialLanes(requests);
    expect(plan.handoffEdges).toHaveLength(2);
    expect(plan.handoffEdges[0]).toMatchObject({ fromAgentId: "agent-researcher", toAgentId: "agent-architect" });
  });

  it("R03-03: detects and rejects cyclic AI↔AI handoff dependencies fail-closed", () => {
    const cyclic: SpatialAgentLaneRequest[] = [
      { agentId: "a", role: "A", stageOrder: 1, desiredWidth: 300, desiredHeight: 200, dependsOnAgentId: "b" },
      { agentId: "b", role: "B", stageOrder: 2, desiredWidth: 300, desiredHeight: 200, dependsOnAgentId: "a" },
    ];
    const plan = orchestrateMultiAgentSpatialLanes(cyclic);
    expect(plan.hasCycle).toBe(true);
    expect(plan.handoffEdges).toEqual([]);
  });

  it("R03-04: respects human-paused agents by setting status='paused_by_human' and releasing write lease", () => {
    const plan = orchestrateMultiAgentSpatialLanes(requests, { pausedAgentIds: ["agent-architect"] });
    const arch = plan.lanes.find((l) => l.agentId === "agent-architect")!;
    expect(arch.status).toBe("paused_by_human");
    expect(arch.writeLeaseActive).toBe(false);
  });

  it("R03-05: deduplicates duplicate agentId requests cleanly", () => {
    const dup = [...requests, requests[0]!];
    const plan = orchestrateMultiAgentSpatialLanes(dup);
    expect(plan.lanes).toHaveLength(3);
  });

  it("R03-06: orders lanes deterministically by stageOrder ascending", () => {
    const shuffled = [requests[2]!, requests[0]!, requests[1]!];
    const plan = orchestrateMultiAgentSpatialLanes(shuffled);
    expect(plan.lanes.map((l) => l.agentId)).toEqual(["agent-researcher", "agent-architect", "agent-reviewer"]);
  });

  it("R03-07: enforces minimum frame size (240x180) even if caller passes smaller values", () => {
    const tiny: SpatialAgentLaneRequest[] = [{ agentId: "a1", role: "Tiny", stageOrder: 1, desiredWidth: 20, desiredHeight: 10 }];
    const plan = orchestrateMultiAgentSpatialLanes(tiny);
    expect(plan.lanes[0]!.frame.width).toBeGreaterThanOrEqual(240);
    expect(plan.lanes[0]!.frame.height).toBeGreaterThanOrEqual(180);
  });

  it("R03-08: assigns unique spatial leaseId per agent lane", () => {
    const plan = orchestrateMultiAgentSpatialLanes(requests);
    const ids = new Set(plan.lanes.map((l) => l.leaseId));
    expect(ids.size).toBe(3);
  });

  it("R03-09: caps concurrent active AI agent lanes to 6 per board", () => {
    const many: SpatialAgentLaneRequest[] = Array.from({ length: 10 }, (_, i) => ({
      agentId: `ag-${i}`,
      role: `R${i}`,
      stageOrder: i,
      desiredWidth: 300,
      desiredHeight: 200,
    }));
    const plan = orchestrateMultiAgentSpatialLanes(many);
    expect(plan.lanes).toHaveLength(6);
    expect(plan.overflowAgentIds).toHaveLength(4);
  });

  it("R03-10: handles empty requests cleanly", () => {
    const plan = orchestrateMultiAgentSpatialLanes([]);
    expect(plan.lanes).toEqual([]);
    expect(plan.hasCycle).toBe(false);
  });

  it("R03-11: does not mutate input requests array", () => {
    const copy = [...requests];
    orchestrateMultiAgentSpatialLanes(copy);
    expect(copy).toHaveLength(3);
  });
});

describe("Round 4 (11 issues): Tri-Party Provenance Ledger & Turn-Level Rollback", () => {
  const baseLedger: BoardProvenanceEntry[] = [
    { turnId: "t1", authorKind: "human", authorId: "u1", affectedNodeIds: ["n1"], timestampMs: 1000, rolledBack: false },
    { turnId: "t2", authorKind: "ai_agent", authorId: "agent-arch", affectedNodeIds: ["g1", "g2"], timestampMs: 2000, rolledBack: false },
  ];

  it("R04-01: appends new provenance turn cleanly", () => {
    const res = recordBoardProvenanceTurn(baseLedger, {
      action: "append",
      entry: { turnId: "t3", authorKind: "ai_agent", authorId: "agent-rev", affectedNodeIds: ["g3"], timestampMs: 3000, rolledBack: false },
    });
    expect(res.ledger).toHaveLength(3);
  });

  it("R04-02: rolls back a specific aiTurnId and returns nodeIdsToRevert", () => {
    const res = recordBoardProvenanceTurn(baseLedger, { action: "rollback_turn", turnId: "t2" });
    expect(res.nodeIdsToRevert).toEqual(["g1", "g2"]);
    expect(res.ledger.find((e) => e.turnId === "t2")!.rolledBack).toBe(true);
  });

  it("R04-03: prevents double rollback of an already rolled-back turn", () => {
    const once = recordBoardProvenanceTurn(baseLedger, { action: "rollback_turn", turnId: "t2" });
    const twice = recordBoardProvenanceTurn(once.ledger, { action: "rollback_turn", turnId: "t2" });
    expect(twice.nodeIdsToRevert).toEqual([]);
  });

  it("R04-04: computes accurate humanTurns vs aiTurns contribution ratio", () => {
    const res = recordBoardProvenanceTurn(baseLedger, { action: "summary" });
    expect(res.humanTurnCount).toBe(1);
    expect(res.aiTurnCount).toBe(1);
  });

  it("R04-05: excludes rolled-back turns from active aiTurnCount", () => {
    const rolled = recordBoardProvenanceTurn(baseLedger, { action: "rollback_turn", turnId: "t2" });
    expect(rolled.aiTurnCount).toBe(0);
  });

  it("R04-06: deduplicates duplicate turnId on append idempotently", () => {
    const res = recordBoardProvenanceTurn(baseLedger, { action: "append", entry: baseLedger[0]! });
    expect(res.ledger).toHaveLength(2);
  });

  it("R04-07: handles rollback of unknown turnId gracefully", () => {
    const res = recordBoardProvenanceTurn(baseLedger, { action: "rollback_turn", turnId: "missing" });
    expect(res.nodeIdsToRevert).toEqual([]);
  });

  it("R04-08: tracks unique contributing agentIds", () => {
    const res = recordBoardProvenanceTurn(baseLedger, { action: "summary" });
    expect(res.activeAgentIds).toEqual(["agent-arch"]);
  });

  it("R04-09: caps retained ledger history to 500 entries", () => {
    const full: BoardProvenanceEntry[] = Array.from({ length: 500 }, (_, i) => ({
      turnId: `t-${i}`,
      authorKind: "human",
      authorId: "u1",
      affectedNodeIds: [`n-${i}`],
      timestampMs: i,
      rolledBack: false,
    }));
    const res = recordBoardProvenanceTurn(full, {
      action: "append",
      entry: { turnId: "t-new", authorKind: "ai_agent", authorId: "a1", affectedNodeIds: ["x"], timestampMs: 999, rolledBack: false },
    });
    expect(res.ledger).toHaveLength(500);
    expect(res.ledger[res.ledger.length - 1]!.turnId).toBe("t-new");
  });

  it("R04-10: handles empty ledger cleanly", () => {
    const res = recordBoardProvenanceTurn([], { action: "summary" });
    expect(res.humanTurnCount).toBe(0);
    expect(res.aiTurnCount).toBe(0);
  });

  it("R04-11: does not mutate caller's ledger array", () => {
    const copy = baseLedger.map((e) => ({ ...e }));
    recordBoardProvenanceTurn(copy, { action: "rollback_turn", turnId: "t2" });
    expect(copy[1]!.rolledBack).toBe(false);
  });
});

describe("Round 5 (11 issues): Local AI (Runtime 2.0) Offline Board Enhancer (Clustering, Cleanup & Voice-to-Board)", () => {
  const stickies: BoardSpatialNode[] = [
    { id: "s1", kind: "sticky", text: "WebRTC 10人直连音频", x: 0, y: 0, width: 180, height: 100, authorKind: "human", authorId: "u1" },
    { id: "s2", kind: "sticky", text: "WebRTC 屏幕共享带宽", x: 20, y: 20, width: 180, height: 100, authorKind: "human", authorId: "u2" },
    { id: "s3", kind: "sticky", text: "Yjs 离线同步合并", x: 40, y: 40, width: 180, height: 100, authorKind: "human", authorId: "u1" },
    { id: "s4", kind: "sticky", text: "Yjs 快照压缩优化", x: 60, y: 60, width: 180, height: 100, authorKind: "human", authorId: "u3" },
  ];

  it("R05-01: clusters stickies semantically by shared keywords locally with zero cloud egress", () => {
    const res = runLocalAiBoardEnhancer({ mode: "cluster_stickies", nodes: stickies, clientPlatform: "desktop", hasLocalRuntime2: true });
    expect(res.clusters.length).toBeGreaterThanOrEqual(2);
    expect(res.cloudEgressBytes).toBe(0);
    expect(res.executionTier).toBe("desktop_local_runtime");
  });

  it("R05-02: assigns non-overlapping grid positions for clustered stickies", () => {
    const res = runLocalAiBoardEnhancer({ mode: "cluster_stickies", nodes: stickies, clientPlatform: "desktop", hasLocalRuntime2: true });
    const coords = res.clusters.flatMap((c) => c.layoutPositions.map((p) => `${p.x},${p.y}`));
    expect(new Set(coords).size).toBe(coords.length);
  });

  it("R05-03: converts live voice transcript lines into structured board stickies (voice_to_board)", () => {
    const res = runLocalAiBoardEnhancer({
      mode: "voice_to_board",
      nodes: [],
      transcriptLines: ["待办：Alice 负责 3D 会议室白板投影", "结论：采用零服务器 WebRTC 10人方案"],
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
    });
    expect(res.generatedStickies).toHaveLength(2);
    expect(res.generatedStickies[0]!.category).toBe("action");
    expect(res.generatedStickies[1]!.category).toBe("decision");
  });

  it("R05-04: selects browser_webgpu_local when running in browser with WebGPU", () => {
    const res = runLocalAiBoardEnhancer({ mode: "cluster_stickies", nodes: stickies, clientPlatform: "browser", hasLocalRuntime2: false, hasWebGpu: true });
    expect(res.executionTier).toBe("browser_webgpu_local");
    expect(res.cloudEgressBytes).toBe(0);
  });

  it("R05-05: falls back to local_cpu_rules with zero cloud egress when offline/no-WebGPU", () => {
    const res = runLocalAiBoardEnhancer({ mode: "cluster_stickies", nodes: stickies, clientPlatform: "browser", hasLocalRuntime2: false, hasWebGpu: false });
    expect(res.executionTier).toBe("local_cpu_rules");
    expect(res.cloudEgressBytes).toBe(0);
  });

  it("R05-06: deduplicates identical transcript lines in voice_to_board mode", () => {
    const res = runLocalAiBoardEnhancer({
      mode: "voice_to_board",
      nodes: [],
      transcriptLines: ["Same idea", "Same idea"],
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
    });
    expect(res.generatedStickies).toHaveLength(1);
  });

  it("R05-07: ignores empty/whitespace transcript lines", () => {
    const res = runLocalAiBoardEnhancer({
      mode: "voice_to_board",
      nodes: [],
      transcriptLines: ["   ", "Valid point"],
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
    });
    expect(res.generatedStickies).toHaveLength(1);
  });

  it("R05-08: generates Mermaid flowchart draft from clustered board nodes", () => {
    const res = runLocalAiBoardEnhancer({ mode: "synthesize_mermaid", nodes: stickies, clientPlatform: "desktop", hasLocalRuntime2: true });
    expect(res.mermaidDraft).toContain("flowchart TD");
    expect(res.mermaidDraft).toContain("s1");
  });

  it("R05-09: handles empty nodes gracefully across all enhancer modes", () => {
    const res = runLocalAiBoardEnhancer({ mode: "cluster_stickies", nodes: [], clientPlatform: "desktop", hasLocalRuntime2: true });
    expect(res.clusters).toEqual([]);
  });

  it("R05-10: labels risk items ('风险'/'risk'/'blocker') with category='risk'", () => {
    const res = runLocalAiBoardEnhancer({
      mode: "voice_to_board",
      nodes: [],
      transcriptLines: ["风险：弱网下10人视频需自动降级纯音频"],
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
    });
    expect(res.generatedStickies[0]!.category).toBe("risk");
  });

  it("R05-11: does not mutate caller's nodes or transcriptLines arrays", () => {
    const copy = [...stickies];
    runLocalAiBoardEnhancer({ mode: "cluster_stickies", nodes: copy, clientPlatform: "desktop", hasLocalRuntime2: true });
    expect(copy).toHaveLength(4);
  });
});
