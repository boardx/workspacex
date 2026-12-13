/**
 * Multi-Org SaaS AI Ecosystem Rounds 7-8:
 *   - Workflow DAG Orchestration & Multi-Asset Binding Integrity Validator
 *   - Automated Harness Quality & Security Gate Engine (G1-G5 + SHA-256 Attestation Receipt)
 */
import { createHash } from "node:crypto";

export interface WorkflowNodeSpec {
  readonly id: string;
  readonly kind: "skill" | "tool" | "human_gate";
  readonly skillId?: string;
  readonly toolId?: string;
  readonly producesArtifact?: string;
  readonly reviewsArtifact?: string;
  readonly estimatedSec: number;
  readonly next: readonly string[];
}

export interface WorkflowDagSpec {
  readonly id: string;
  readonly orgId: string;
  readonly nodes: readonly WorkflowNodeSpec[];
}

export interface WorkflowAssetRegistry {
  readonly skills: Readonly<Record<string, { orgId: string }>>;
  readonly tools: Readonly<Record<string, { orgId: string }>>;
}

export type WorkflowIssueCode =
  | "EMPTY_WORKFLOW"
  | "DUPLICATE_NODE_ID"
  | "DANGLING_NODE"
  | "WORKFLOW_CYCLE"
  | "UNREACHABLE_NODE"
  | "MISSING_SKILL_REF"
  | "MISSING_TOOL_REF"
  | "CROSS_TENANT_ASSET_REF"
  | "GATE_BEFORE_PRODUCER";

export interface WorkflowValidationIssue {
  readonly code: WorkflowIssueCode;
  readonly nodeId?: string;
  readonly message: string;
}

export interface WorkflowValidationResult {
  readonly valid: boolean;
  readonly issues: readonly WorkflowValidationIssue[];
  readonly estimatedTotalSec: number;
}

/** Round 7: Workflow DAG Orchestration & Multi-Asset Binding Integrity Validator. */
export function validateWorkflowOrchestration(
  workflow: WorkflowDagSpec,
  registry: WorkflowAssetRegistry,
): WorkflowValidationResult {
  const issues: WorkflowValidationIssue[] = [];
  if (workflow.nodes.length === 0) {
    return {
      valid: false,
      issues: [{ code: "EMPTY_WORKFLOW", message: "Workflow must contain at least one node" }],
      estimatedTotalSec: 0,
    };
  }

  const nodeById = new Map<string, WorkflowNodeSpec>();
  const indexById = new Map<string, number>();
  const artifactProducerIndex = new Map<string, number>();

  workflow.nodes.forEach((node, idx) => {
    if (nodeById.has(node.id)) {
      issues.push({ code: "DUPLICATE_NODE_ID", nodeId: node.id, message: `Duplicate node ID: ${node.id}` });
    } else {
      nodeById.set(node.id, node);
      indexById.set(node.id, idx);
    }
    if (node.producesArtifact) {
      artifactProducerIndex.set(node.producesArtifact, idx);
    }

    if (node.kind === "skill" && node.skillId) {
      const ref = registry.skills[node.skillId];
      if (!ref) {
        issues.push({ code: "MISSING_SKILL_REF", nodeId: node.id, message: `Skill not found: ${node.skillId}` });
      } else if (ref.orgId !== "org-platform" && ref.orgId !== workflow.orgId) {
        issues.push({ code: "CROSS_TENANT_ASSET_REF", nodeId: node.id, message: `Cross-tenant skill reference blocked: ${node.skillId}` });
      }
    }
    if (node.kind === "tool" && node.toolId) {
      const ref = registry.tools[node.toolId];
      if (!ref) {
        issues.push({ code: "MISSING_TOOL_REF", nodeId: node.id, message: `Tool not found: ${node.toolId}` });
      } else if (ref.orgId !== "org-platform" && ref.orgId !== workflow.orgId) {
        issues.push({ code: "CROSS_TENANT_ASSET_REF", nodeId: node.id, message: `Cross-tenant tool reference blocked: ${node.toolId}` });
      }
    }
  });

  // Check dangling next pointers & gate-before-producer (#4922)
  workflow.nodes.forEach((node, idx) => {
    for (const target of node.next) {
      if (!nodeById.has(target)) {
        issues.push({ code: "DANGLING_NODE", nodeId: node.id, message: `Next node does not exist: ${target}` });
      }
    }
    if (node.kind === "human_gate" && node.reviewsArtifact) {
      const prodIdx = artifactProducerIndex.get(node.reviewsArtifact);
      if (prodIdx === undefined || prodIdx >= idx) {
        issues.push({
          code: "GATE_BEFORE_PRODUCER",
          nodeId: node.id,
          message: `Human gate ${node.id} reviews ${node.reviewsArtifact} before it is produced`,
        });
      }
    }
  });

  // Cycle detection via DFS
  const color = new Map<string, 0 | 1 | 2>();
  const dfs = (id: string) => {
    color.set(id, 1);
    const node = nodeById.get(id);
    for (const nextId of node?.next ?? []) {
      if (!nodeById.has(nextId)) continue;
      const c = color.get(nextId) ?? 0;
      if (c === 1) {
        issues.push({ code: "WORKFLOW_CYCLE", nodeId: id, message: `Cycle detected at ${id} -> ${nextId}` });
      } else if (c === 0) {
        dfs(nextId);
      }
    }
    color.set(id, 2);
  };
  for (const node of workflow.nodes) {
    if ((color.get(node.id) ?? 0) === 0) dfs(node.id);
  }

  // Reachability from entry node
  const visited = new Set<string>();
  const stack = [workflow.nodes[0]!.id];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const nextId of nodeById.get(cur)?.next ?? []) {
      if (nodeById.has(nextId) && !visited.has(nextId)) stack.push(nextId);
    }
  }
  for (const node of workflow.nodes) {
    if (!visited.has(node.id)) {
      issues.push({ code: "UNREACHABLE_NODE", nodeId: node.id, message: `Node ${node.id} is unreachable from entry` });
    }
  }

  const estimatedTotalSec = workflow.nodes.reduce((sum, n) => sum + Math.max(0, n.estimatedSec), 0);
  return {
    valid: issues.length === 0,
    issues,
    estimatedTotalSec,
  };
}

export interface HarnessPromotionGateInput {
  readonly assetId: string;
  readonly versionDigest: string;
  readonly targetPromotion: "internal_published" | "platform_published";
  readonly schemaValid: boolean;
  readonly secretScanClean: boolean;
  readonly ssrfSafe: boolean;
  readonly crossTenantIsolationVerified: boolean;
  readonly clientCompatibilityDeclared: boolean;
  readonly subjectPassed: number;
  readonly baselinePassed: number | null;
  readonly mustPassFailed: number;
}

export interface HarnessGateOutcome {
  readonly gateId: "G1" | "G2" | "G3" | "G4" | "G5";
  readonly passed: boolean;
  readonly reason: string;
}

export interface HarnessPromotionEvaluation {
  readonly approved: boolean;
  readonly gates: readonly HarnessGateOutcome[];
  readonly failedGateIds: readonly string[];
  readonly receiptHash: string;
}

/** Round 8: Automated Harness Quality & Security Gate Engine (G1-G5 + SHA-256 Receipt). */
export function evaluateHarnessPromotionGates(input: HarnessPromotionGateInput): HarnessPromotionEvaluation {
  const g1Pass = input.schemaValid;
  const g2Pass = input.secretScanClean && input.ssrfSafe;
  const g3Pass = input.crossTenantIsolationVerified;
  const g4Pass = input.clientCompatibilityDeclared;

  let g5Pass = input.mustPassFailed === 0;
  let g5Reason = "All must-pass checks passed";
  if (input.mustPassFailed > 0) {
    g5Pass = false;
    g5Reason = `${input.mustPassFailed} must-pass evaluation case(s) failed`;
  } else if (input.targetPromotion === "platform_published") {
    if (input.baselinePassed === null) {
      g5Pass = false;
      g5Reason = "Platform promotion requires a baseline comparison (NO_BASELINE)";
    } else if (input.subjectPassed <= input.baselinePassed) {
      g5Pass = false;
      g5Reason = `Subject (${input.subjectPassed}) did not outperform baseline (${input.baselinePassed})`;
    } else {
      g5Reason = `Subject (${input.subjectPassed}) outperformed baseline (${input.baselinePassed})`;
    }
  }

  const gates: HarnessGateOutcome[] = [
    { gateId: "G1", passed: g1Pass, reason: g1Pass ? "Manifest & schema valid" : "Manifest/schema validation failed" },
    { gateId: "G2", passed: g2Pass, reason: g2Pass ? "Secret scan & SSRF checks clean" : "Security check failed (secret leak or unsafe URL)" },
    { gateId: "G3", passed: g3Pass, reason: g3Pass ? "Cross-tenant isolation verified" : "Cross-tenant isolation unverified" },
    { gateId: "G4", passed: g4Pass, reason: g4Pass ? "Desktop/Browser compatibility declared" : "Client compatibility undeclared" },
    { gateId: "G5", passed: g5Pass, reason: g5Reason },
  ];

  const failedGateIds = gates.filter((g) => !g.passed).map((g) => g.gateId);
  const approved = failedGateIds.length === 0;
  const receiptHash = createHash("sha256")
    .update(JSON.stringify({
      assetId: input.assetId,
      versionDigest: input.versionDigest,
      targetPromotion: input.targetPromotion,
      approved,
      gates,
    }))
    .digest("hex");

  return { approved, gates, failedGateIds, receiptHash };
}
