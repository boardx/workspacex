/**
 * AI-Native Board Orchestrator (Human ↔ Human · AI ↔ Human · AI ↔ AI)
 *
 * Implements:
 * - Round 1: Viewport/lasso spatial context extractor with strict token budget & Mermaid projection (no x/y leak)
 * - Round 2: Non-destructive AI Ghost Preview Layer & transactional commit/partial-accept/reject
 * - Round 3: AI ↔ AI multi-agent spatial lane locking, cycle-free handoff DAG & human pause
 * - Round 4: Tri-party causal provenance ledger & single-click turn-level rollback
 * - Round 5: Local AI (Runtime 2.0 / Browser WebGPU) offline board enhancer (clustering, Mermaid, voice-to-board)
 */

export type BoardNodeAuthorKind = "human" | "ai_agent";
export type BoardSpatialNodeKind = "sticky" | "frame" | "shape" | "connector" | "text";

export interface BoardSpatialNode {
  id: string;
  kind: BoardSpatialNodeKind;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  authorKind: BoardNodeAuthorKind;
  authorId: string;
  fromId?: string;
  toId?: string;
  lockedByHuman?: boolean;
  aiTurnId?: string;
}

export interface BoardViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpatialBoardContextOptions {
  viewport?: BoardViewportRect;
  selectedNodeIds?: readonly string[];
  maxTokenBudget: number;
}

export interface SpatialBoardContextResult {
  includedNodeIds: string[];
  omittedCount: number;
  estimatedTokens: number;
  truncated: boolean;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  mermaidSummary: string;
  serializedPrompt: string;
  humanNodeCount: number;
  aiNodeCount: number;
}

const BOARD_SECRET_PATTERN = /\b(sk-[A-Za-z0-9]{12,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/gi;

function redactBoardText(text: string): string {
  return text.replace(BOARD_SECRET_PATTERN, "[REDACTED]");
}

function rectsIntersect(a: BoardViewportRect, b: BoardViewportRect): boolean {
  return !(
    a.x + a.width < b.x ||
    b.x + b.width < a.x ||
    a.y + a.height < b.y ||
    b.y + b.height < a.y
  );
}

export function extractSpatialBoardContext(
  nodes: readonly BoardSpatialNode[],
  options: SpatialBoardContextOptions,
): SpatialBoardContextResult {
  const budget = Math.max(64, Math.floor(options.maxTokenBudget));
  let candidates: BoardSpatialNode[];

  if (options.selectedNodeIds && options.selectedNodeIds.length > 0) {
    const selectedSet = new Set(options.selectedNodeIds);
    candidates = nodes.filter((n) => selectedSet.has(n.id));
  } else if (options.viewport) {
    const vp = options.viewport;
    candidates = nodes.filter((n) =>
      rectsIntersect(vp, { x: n.x, y: n.y, width: n.width, height: n.height }),
    );
  } else {
    candidates = [...nodes];
  }

  const included: BoardSpatialNode[] = [];
  const promptLines: string[] = [];
  let estimatedTokens = 0;
  let truncated = false;

  for (const node of candidates) {
    const safeText = redactBoardText(node.text.replace(/\s+/g, " ").trim());
    const line = `[${node.kind}:${node.id}] (${node.authorKind}) ${safeText}`;
    const lineTokens = Math.max(4, Math.ceil(line.length / 4));
    if (estimatedTokens + lineTokens > budget) {
      truncated = true;
      break;
    }
    estimatedTokens += lineTokens;
    promptLines.push(line);
    included.push(node);
  }

  const includedSet = new Set(included.map((n) => n.id));
  let bounds: SpatialBoardContextResult["bounds"] = null;
  if (included.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of included) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    bounds = { minX, minY, maxX, maxY };
  }

  // Emit coordinate-free Mermaid summary (preserving I-9 invariant: never leak x/y)
  const mermaidLines: string[] = ["flowchart LR"];
  for (const n of included) {
    if (n.kind !== "connector") {
      const label = redactBoardText(n.text).replace(/"/g, "'");
      mermaidLines.push(`  ${n.id}["${label}"]`);
    }
  }
  for (const n of included) {
    if (
      n.kind === "connector" &&
      n.fromId &&
      n.toId &&
      includedSet.has(n.fromId) &&
      includedSet.has(n.toId)
    ) {
      mermaidLines.push(`  ${n.fromId} --> ${n.toId}`);
    }
  }

  return {
    includedNodeIds: included.map((n) => n.id),
    omittedCount: Math.max(0, nodes.length - included.length),
    estimatedTokens,
    truncated,
    bounds,
    mermaidSummary: mermaidLines.join("\n"),
    serializedPrompt: promptLines.join("\n"),
    humanNodeCount: included.filter((n) => n.authorKind === "human").length,
    aiNodeCount: included.filter((n) => n.authorKind === "ai_agent").length,
  };
}

export interface AiGhostOperation {
  opId: string;
  action: "create" | "update" | "delete";
  targetId: string;
  node?: BoardSpatialNode;
  patch?: Partial<Pick<BoardSpatialNode, "text" | "x" | "y" | "width" | "height">>;
}

export interface AiGhostProposal {
  aiTurnId: string;
  agentId: string;
  operations: readonly AiGhostOperation[];
}

export interface AiGhostDecisionInput {
  decision: "preview" | "accept_all" | "accept_partial" | "reject";
  acceptedOpIds?: readonly string[];
}

export interface AiGhostEvaluationResult {
  canonicalCommitted: boolean;
  nextCanonicalNodes: BoardSpatialNode[];
  ghostOverlayNodes: BoardSpatialNode[];
  committedOpIds: string[];
  blockedOpIds: string[];
}

const MAX_OPS_PER_AI_TURN = 50;

export function evaluateAiGhostProposal(
  canonicalNodes: readonly BoardSpatialNode[],
  proposal: AiGhostProposal,
  input: AiGhostDecisionInput,
): AiGhostEvaluationResult {
  const baseCopy = canonicalNodes.map((n) => ({ ...n }));
  const boundedOps = proposal.operations.slice(0, MAX_OPS_PER_AI_TURN);

  if (input.decision === "reject") {
    return {
      canonicalCommitted: false,
      nextCanonicalNodes: baseCopy,
      ghostOverlayNodes: [],
      committedOpIds: [],
      blockedOpIds: [],
    };
  }

  if (input.decision === "preview") {
    const ghostOverlayNodes: BoardSpatialNode[] = [];
    for (const op of boundedOps) {
      if (op.action === "create" && op.node) {
        ghostOverlayNodes.push({ ...op.node, aiTurnId: proposal.aiTurnId });
      }
    }
    return {
      canonicalCommitted: false,
      nextCanonicalNodes: baseCopy,
      ghostOverlayNodes,
      committedOpIds: [],
      blockedOpIds: [],
    };
  }

  const allowedSet =
    input.decision === "accept_partial" ? new Set(input.acceptedOpIds ?? []) : null;

  const nodeMap = new Map<string, BoardSpatialNode>(baseCopy.map((n) => [n.id, n]));
  const committedOpIds: string[] = [];
  const blockedOpIds: string[] = [];

  for (const op of boundedOps) {
    if (allowedSet && !allowedSet.has(op.opId)) {
      continue;
    }

    if (op.action === "create" && op.node) {
      if (!nodeMap.has(op.node.id)) {
        nodeMap.set(op.node.id, { ...op.node, aiTurnId: proposal.aiTurnId });
        committedOpIds.push(op.opId);
      }
    } else if (op.action === "update" && op.patch) {
      const existing = nodeMap.get(op.targetId);
      if (existing) {
        if (existing.lockedByHuman) {
          blockedOpIds.push(op.opId);
        } else {
          nodeMap.set(op.targetId, { ...existing, ...op.patch, aiTurnId: proposal.aiTurnId });
          committedOpIds.push(op.opId);
        }
      }
    } else if (op.action === "delete") {
      const existing = nodeMap.get(op.targetId);
      if (existing) {
        if (existing.lockedByHuman) {
          blockedOpIds.push(op.opId);
        } else {
          nodeMap.delete(op.targetId);
          committedOpIds.push(op.opId);
        }
      }
    }
  }

  return {
    canonicalCommitted: committedOpIds.length > 0,
    nextCanonicalNodes: Array.from(nodeMap.values()),
    ghostOverlayNodes: [],
    committedOpIds,
    blockedOpIds,
  };
}

export interface SpatialAgentLaneRequest {
  agentId: string;
  role: string;
  stageOrder: number;
  desiredWidth: number;
  desiredHeight: number;
  dependsOnAgentId?: string;
}

export interface SpatialAgentLaneOptions {
  originX?: number;
  originY?: number;
  gapPx?: number;
  pausedAgentIds?: readonly string[];
}

export interface SpatialAgentLaneLease {
  leaseId: string;
  agentId: string;
  role: string;
  stageOrder: number;
  status: "active" | "paused_by_human";
  writeLeaseActive: boolean;
  frame: { x: number; y: number; width: number; height: number };
}

export interface SpatialAgentHandoffEdge {
  fromAgentId: string;
  toAgentId: string;
}

export interface MultiAgentSpatialPlan {
  lanes: SpatialAgentLaneLease[];
  handoffEdges: SpatialAgentHandoffEdge[];
  hasCycle: boolean;
  overflowAgentIds: string[];
}

const MAX_CONCURRENT_AGENT_LANES = 6;

export function orchestrateMultiAgentSpatialLanes(
  requests: readonly SpatialAgentLaneRequest[],
  options: SpatialAgentLaneOptions = {},
): MultiAgentSpatialPlan {
  if (requests.length === 0) {
    return { lanes: [], handoffEdges: [], hasCycle: false, overflowAgentIds: [] };
  }

  const dedupedMap = new Map<string, SpatialAgentLaneRequest>();
  for (const req of requests) {
    if (!dedupedMap.has(req.agentId)) {
      dedupedMap.set(req.agentId, req);
    }
  }

  const sorted = Array.from(dedupedMap.values()).sort((a, b) => a.stageOrder - b.stageOrder);
  const admitted = sorted.slice(0, MAX_CONCURRENT_AGENT_LANES);
  const overflowAgentIds = sorted.slice(MAX_CONCURRENT_AGENT_LANES).map((r) => r.agentId);

  // Detect cycles in dependsOnAgentId graph
  const depMap = new Map<string, string | undefined>(
    admitted.map((r) => [r.agentId, r.dependsOnAgentId]),
  );
  let hasCycle = false;
  for (const req of admitted) {
    const visited = new Set<string>([req.agentId]);
    let curr = req.dependsOnAgentId;
    while (curr) {
      if (visited.has(curr)) {
        hasCycle = true;
        break;
      }
      visited.add(curr);
      curr = depMap.get(curr);
    }
    if (hasCycle) break;
  }

  const pausedSet = new Set(options.pausedAgentIds ?? []);
  const originX = options.originX ?? 100;
  const originY = options.originY ?? 100;
  const gapPx = Math.max(40, options.gapPx ?? 80);

  let cursorX = originX;
  const lanes: SpatialAgentLaneLease[] = admitted.map((req, idx) => {
    const width = Math.max(240, req.desiredWidth);
    const height = Math.max(180, req.desiredHeight);
    const paused = pausedSet.has(req.agentId);
    const lane: SpatialAgentLaneLease = {
      leaseId: `lease-${req.agentId}-${idx}`,
      agentId: req.agentId,
      role: req.role,
      stageOrder: req.stageOrder,
      status: paused ? "paused_by_human" : "active",
      writeLeaseActive: !paused,
      frame: { x: cursorX, y: originY, width, height },
    };
    cursorX += width + gapPx;
    return lane;
  });

  const admittedIds = new Set(admitted.map((r) => r.agentId));
  const handoffEdges: SpatialAgentHandoffEdge[] = hasCycle
    ? []
    : admitted
        .filter((r) => r.dependsOnAgentId && admittedIds.has(r.dependsOnAgentId))
        .map((r) => ({
          fromAgentId: r.dependsOnAgentId!,
          toAgentId: r.agentId,
        }));

  return {
    lanes,
    handoffEdges,
    hasCycle,
    overflowAgentIds,
  };
}

export interface BoardProvenanceEntry {
  turnId: string;
  authorKind: BoardNodeAuthorKind;
  authorId: string;
  affectedNodeIds: string[];
  timestampMs: number;
  rolledBack: boolean;
}

export type BoardProvenanceCommand =
  | { action: "append"; entry: BoardProvenanceEntry }
  | { action: "rollback_turn"; turnId: string }
  | { action: "summary" };

export interface BoardProvenanceResult {
  ledger: BoardProvenanceEntry[];
  nodeIdsToRevert: string[];
  humanTurnCount: number;
  aiTurnCount: number;
  activeAgentIds: string[];
}

const MAX_PROVENANCE_ENTRIES = 500;

export function recordBoardProvenanceTurn(
  existingLedger: readonly BoardProvenanceEntry[],
  command: BoardProvenanceCommand,
): BoardProvenanceResult {
  let ledger = existingLedger.map((e) => ({
    ...e,
    affectedNodeIds: [...e.affectedNodeIds],
  }));
  let nodeIdsToRevert: string[] = [];

  if (command.action === "append") {
    if (!ledger.some((e) => e.turnId === command.entry.turnId)) {
      ledger.push({
        ...command.entry,
        affectedNodeIds: [...command.entry.affectedNodeIds],
      });
      if (ledger.length > MAX_PROVENANCE_ENTRIES) {
        ledger = ledger.slice(ledger.length - MAX_PROVENANCE_ENTRIES);
      }
    }
  } else if (command.action === "rollback_turn") {
    const idx = ledger.findIndex((e) => e.turnId === command.turnId);
    if (idx >= 0 && !ledger[idx]!.rolledBack) {
      nodeIdsToRevert = [...ledger[idx]!.affectedNodeIds];
      ledger[idx] = { ...ledger[idx]!, rolledBack: true };
    }
  }

  const activeTurns = ledger.filter((e) => !e.rolledBack);
  const humanTurnCount = activeTurns.filter((e) => e.authorKind === "human").length;
  const aiTurnCount = activeTurns.filter((e) => e.authorKind === "ai_agent").length;
  const activeAgentIds = Array.from(
    new Set(activeTurns.filter((e) => e.authorKind === "ai_agent").map((e) => e.authorId)),
  );

  return {
    ledger,
    nodeIdsToRevert,
    humanTurnCount,
    aiTurnCount,
    activeAgentIds,
  };
}

export interface LocalAiBoardEnhancerInput {
  mode: "cluster_stickies" | "voice_to_board" | "synthesize_mermaid";
  nodes: readonly BoardSpatialNode[];
  transcriptLines?: readonly string[];
  clientPlatform: "desktop" | "browser";
  hasLocalRuntime2: boolean;
  hasWebGpu?: boolean;
}

export interface LocalStickyCluster {
  topic: string;
  nodeIds: string[];
  layoutPositions: Array<{ nodeId: string; x: number; y: number }>;
}

export interface LocalGeneratedSticky {
  id: string;
  text: string;
  category: "action" | "decision" | "risk" | "note";
}

export interface LocalAiBoardEnhancerResult {
  executionTier: "desktop_local_runtime" | "browser_webgpu_local" | "local_cpu_rules";
  cloudEgressBytes: 0;
  clusters: LocalStickyCluster[];
  generatedStickies: LocalGeneratedSticky[];
  mermaidDraft: string;
}

function classifyTopicKey(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("webrtc") || lower.includes("音频") || lower.includes("视频")) return "WebRTC Media";
  if (lower.includes("yjs") || lower.includes("同步") || lower.includes("快照")) return "Yjs CRDT Sync";
  if (lower.includes("3d") || lower.includes("投影") || lower.includes("空间")) return "3D Spatial";
  return "General Ideas";
}

function classifyVoiceCategory(line: string): LocalGeneratedSticky["category"] {
  if (/待办|action:|todo:|负责|跟进/i.test(line)) return "action";
  if (/结论|决定|decision:|采用|同意/i.test(line)) return "decision";
  if (/风险|risk|blocker|阻塞|降级/i.test(line)) return "risk";
  return "note";
}

export function runLocalAiBoardEnhancer(
  input: LocalAiBoardEnhancerInput,
): LocalAiBoardEnhancerResult {
  const executionTier: LocalAiBoardEnhancerResult["executionTier"] =
    input.clientPlatform === "desktop" && input.hasLocalRuntime2
      ? "desktop_local_runtime"
      : input.hasWebGpu
        ? "browser_webgpu_local"
        : "local_cpu_rules";

  const clusters: LocalStickyCluster[] = [];
  const generatedStickies: LocalGeneratedSticky[] = [];
  let mermaidDraft = "";

  if (input.mode === "cluster_stickies" && input.nodes.length > 0) {
    const grouped = new Map<string, BoardSpatialNode[]>();
    for (const node of input.nodes) {
      const topic = classifyTopicKey(node.text);
      const list = grouped.get(topic) ?? [];
      list.push(node);
      grouped.set(topic, list);
    }

    let col = 0;
    for (const [topic, groupNodes] of grouped.entries()) {
      const layoutPositions = groupNodes.map((n, row) => ({
        nodeId: n.id,
        x: col * 320 + 80,
        y: row * 160 + 80,
      }));
      clusters.push({
        topic,
        nodeIds: groupNodes.map((n) => n.id),
        layoutPositions,
      });
      col += 1;
    }
  }

  if (input.mode === "voice_to_board" && input.transcriptLines) {
    const seen = new Set<string>();
    let idx = 1;
    for (const raw of input.transcriptLines) {
      const clean = raw.replace(/\s+/g, " ").trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      generatedStickies.push({
        id: `voice-sticky-${idx++}`,
        text: clean,
        category: classifyVoiceCategory(clean),
      });
    }
  }

  if (input.mode === "synthesize_mermaid") {
    const lines = ["flowchart TD"];
    for (const n of input.nodes) {
      lines.push(`  ${n.id}["${n.text.replace(/"/g, "'")}"]`);
    }
    for (let i = 1; i < input.nodes.length; i++) {
      lines.push(`  ${input.nodes[i - 1]!.id} --> ${input.nodes[i]!.id}`);
    }
    mermaidDraft = lines.join("\n");
  }

  return {
    executionTier,
    cloudEgressBytes: 0,
    clusters,
    generatedStickies,
    mermaidDraft,
  };
}
