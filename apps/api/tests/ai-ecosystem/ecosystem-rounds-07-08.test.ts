/**
 * Multi-Org SaaS AI Ecosystem 10-Round Test-First Suite — Rounds 7-8:
 *   R7: Workflow DAG Orchestration & Multi-Asset Binding Integrity (11 issues)
 *   R8: Automated Harness Quality & Security Gate Engine G1-G5 (11 issues)
 */
import { describe, expect, it } from "vitest";
import {
  evaluateHarnessPromotionGates,
  validateWorkflowOrchestration,
  type WorkflowDagSpec,
} from "../../src/domain/ai-ecosystem/workflow-harness-gates";

const VALID_WF: WorkflowDagSpec = {
  id: "W-PRD-V2",
  orgId: "org-alpha",
  nodes: [
    { id: "n1", kind: "skill", skillId: "skill-research", producesArtifact: "brief.md", estimatedSec: 25, next: ["n2"] },
    { id: "n2", kind: "human_gate", reviewsArtifact: "brief.md", estimatedSec: 0, next: ["n3"] },
    { id: "n3", kind: "skill", skillId: "skill-prd", producesArtifact: "prd.md", estimatedSec: 40, next: [] },
  ],
};

const AVAILABLE_ASSETS = {
  skills: {
    "skill-research": { orgId: "org-platform" },
    "skill-prd": { orgId: "org-alpha" },
    "skill-beta-secret": { orgId: "org-beta" },
  },
  tools: { "artifact.write": { orgId: "org-platform" } },
};

describe("Round 7 (11 issues): Workflow DAG Orchestration & Multi-Asset Binding Integrity", () => {
  it("R7-01: passes valid acyclic multi-step workflow with post-production human gate", () => {
    const res = validateWorkflowOrchestration(VALID_WF, AVAILABLE_ASSETS);
    expect(res.valid).toBe(true);
    expect(res.issues).toHaveLength(0);
  });

  it("R7-02: detects cycle in workflow DAG", () => {
    const res = validateWorkflowOrchestration({
      id: "W-CYC",
      orgId: "org-alpha",
      nodes: [
        { id: "n1", kind: "skill", skillId: "skill-research", estimatedSec: 10, next: ["n2"] },
        { id: "n2", kind: "skill", skillId: "skill-prd", estimatedSec: 10, next: ["n1"] },
      ],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "WORKFLOW_CYCLE")).toBe(true);
  });

  it("R7-03: detects dangling next node reference", () => {
    const res = validateWorkflowOrchestration({
      id: "W-DANG",
      orgId: "org-alpha",
      nodes: [{ id: "n1", kind: "skill", skillId: "skill-research", estimatedSec: 10, next: ["n999"] }],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "DANGLING_NODE")).toBe(true);
  });

  it("R7-04: detects missing bound skill reference", () => {
    const res = validateWorkflowOrchestration({
      id: "W-MISS",
      orgId: "org-alpha",
      nodes: [{ id: "n1", kind: "skill", skillId: "skill-nonexistent", estimatedSec: 10, next: [] }],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "MISSING_SKILL_REF")).toBe(true);
  });

  it("R7-05: blocks cross-tenant skill reference (org-alpha referencing org-beta private skill)", () => {
    const res = validateWorkflowOrchestration({
      id: "W-LEAK",
      orgId: "org-alpha",
      nodes: [{ id: "n1", kind: "skill", skillId: "skill-beta-secret", estimatedSec: 10, next: [] }],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "CROSS_TENANT_ASSET_REF")).toBe(true);
  });

  it("R7-06: rejects human_gate placed BEFORE the node that produces its reviewed artifact (#4922)", () => {
    const res = validateWorkflowOrchestration({
      id: "W-GATE",
      orgId: "org-alpha",
      nodes: [
        { id: "n1", kind: "human_gate", reviewsArtifact: "brief.md", estimatedSec: 0, next: ["n2"] },
        { id: "n2", kind: "skill", skillId: "skill-research", producesArtifact: "brief.md", estimatedSec: 20, next: [] },
      ],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "GATE_BEFORE_PRODUCER")).toBe(true);
  });

  it("R7-07: detects duplicate node IDs", () => {
    const res = validateWorkflowOrchestration({
      id: "W-DUP",
      orgId: "org-alpha",
      nodes: [
        { id: "n1", kind: "skill", skillId: "skill-research", estimatedSec: 10, next: [] },
        { id: "n1", kind: "skill", skillId: "skill-prd", estimatedSec: 10, next: [] },
      ],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "DUPLICATE_NODE_ID")).toBe(true);
  });

  it("R7-08: detects unreachable orphan node", () => {
    const res = validateWorkflowOrchestration({
      id: "W-ORPH",
      orgId: "org-alpha",
      nodes: [
        { id: "n1", kind: "skill", skillId: "skill-research", estimatedSec: 10, next: [] },
        { id: "n2", kind: "skill", skillId: "skill-prd", estimatedSec: 10, next: [] },
      ],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "UNREACHABLE_NODE" && i.nodeId === "n2")).toBe(true);
  });

  it("R7-09: detects missing bound tool reference", () => {
    const res = validateWorkflowOrchestration({
      id: "W-TOOL",
      orgId: "org-alpha",
      nodes: [{ id: "n1", kind: "tool", toolId: "tool.missing", estimatedSec: 5, next: [] }],
    }, AVAILABLE_ASSETS);
    expect(res.issues.some((i) => i.code === "MISSING_TOOL_REF")).toBe(true);
  });

  it("R7-10: computes total estimated execution seconds along workflow", () => {
    const res = validateWorkflowOrchestration(VALID_WF, AVAILABLE_ASSETS);
    expect(res.estimatedTotalSec).toBe(65);
  });

  it("R7-11: rejects empty workflow with zero nodes", () => {
    const res = validateWorkflowOrchestration({ id: "W-EMPTY", orgId: "org-alpha", nodes: [] }, AVAILABLE_ASSETS);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "EMPTY_WORKFLOW")).toBe(true);
  });
});

describe("Round 8 (11 issues): Automated Harness Quality & Security Gate Engine (G1-G5)", () => {
  const passingInput = {
    assetId: "skill-prd-v2",
    versionDigest: "sha256:abcdef123456",
    targetPromotion: "platform_published" as const,
    schemaValid: true,
    secretScanClean: true,
    ssrfSafe: true,
    crossTenantIsolationVerified: true,
    clientCompatibilityDeclared: true,
    subjectPassed: 9,
    baselinePassed: 7,
    mustPassFailed: 0,
  };

  it("R8-01: approves promotion when all G1-G5 gates pass and emits deterministic SHA-256 attestation receipt", () => {
    const res = evaluateHarnessPromotionGates(passingInput);
    expect(res.approved).toBe(true);
    expect(res.receiptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.gates.every((g) => g.passed)).toBe(true);
  });

  it("R8-02: fails G1 when schema/manifest validation fails", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, schemaValid: false });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G1");
  });

  it("R8-03: fails G2 when secret scan detects leaked credentials", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, secretScanClean: false });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G2");
  });

  it("R8-04: fails G2 when SSRF safety check fails", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, ssrfSafe: false });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G2");
  });

  it("R8-05: fails G3 when cross-tenant isolation is unverified", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, crossTenantIsolationVerified: false });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G3");
  });

  it("R8-06: fails G4 when Desktop/Browser client compatibility is undeclared", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, clientCompatibilityDeclared: false });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G4");
  });

  it("R8-07: fails G5 for platform_published when subject does not outperform baseline (tie = fail)", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, subjectPassed: 7, baselinePassed: 7 });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G5");
  });

  it("R8-08: fails G5 immediately when any must-pass test failed (even if subject > baseline)", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, subjectPassed: 10, baselinePassed: 5, mustPassFailed: 1 });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G5");
  });

  it("R8-09: fails G5 for platform_published when baseline is null (no baseline)", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, baselinePassed: null });
    expect(res.approved).toBe(false);
    expect(res.failedGateIds).toContain("G5");
  });

  it("R8-10: allows internal_published without baseline as long as mustPassFailed === 0 and G1-G4 pass", () => {
    const res = evaluateHarnessPromotionGates({ ...passingInput, targetPromotion: "internal_published", baselinePassed: null });
    expect(res.approved).toBe(true);
  });

  it("R8-11: produces identical SHA-256 receipt hash on identical inputs and changes on digest change", () => {
    const a = evaluateHarnessPromotionGates(passingInput);
    const b = evaluateHarnessPromotionGates(passingInput);
    const c = evaluateHarnessPromotionGates({ ...passingInput, versionDigest: "sha256:different" });
    expect(a.receiptHash).toBe(b.receiptHash);
    expect(a.receiptHash).not.toBe(c.receiptHash);
  });
});
