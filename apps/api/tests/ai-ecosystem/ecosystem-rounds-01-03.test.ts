/**
 * Multi-Org SaaS AI Ecosystem 10-Round Test-First Suite — Rounds 1-3:
 *   R1: Unified Multi-Asset Lifecycle State Machine (11 issues)
 *   R2: 1-Click Skill & Digital Human Import & Dry-Run Validator (11 issues)
 *   R3: Multi-Org Tenant Sharing, Visibility & 4-Role RBAC Matrix (11 issues)
 */
import { describe, expect, it } from "vitest";
import {
  evaluateEcosystemAccess,
  previewAssetImport,
  resolveOrgCatalogView,
  transitionAssetLifecycle,
  type EcosystemAssetRecord,
} from "../../src/domain/ai-ecosystem/ecosystem-lifecycle";

describe("Round 1 (11 issues): Unified Multi-Asset Lifecycle State Machine", () => {
  it("R1-01: allows developer to move draft -> pending_review", () => {
    const res = transitionAssetLifecycle({ current: "draft", target: "pending_review", actorRole: "developer" });
    expect(res.ok).toBe(true);
    expect(res.nextState).toBe("pending_review");
  });

  it("R1-02: blocks end_user from publishing or changing lifecycle state", () => {
    const res = transitionAssetLifecycle({ current: "draft", target: "internal_published", actorRole: "end_user" });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("ROLE_FORBIDDEN");
  });

  it("R1-03: allows org_admin to approve pending_review -> internal_published", () => {
    const res = transitionAssetLifecycle({ current: "pending_review", target: "internal_published", actorRole: "org_admin" });
    expect(res.ok).toBe(true);
  });

  it("R1-04: blocks developer from self-approving pending_review -> platform_published", () => {
    const res = transitionAssetLifecycle({ current: "pending_review", target: "platform_published", actorRole: "developer" });
    expect(res.ok).toBe(false);
  });

  it("R1-05: requires internal_published before submitted_to_platform", () => {
    const bad = transitionAssetLifecycle({ current: "draft", target: "submitted_to_platform", actorRole: "org_admin" });
    const good = transitionAssetLifecycle({ current: "internal_published", target: "submitted_to_platform", actorRole: "org_admin" });
    expect(bad.ok).toBe(false);
    expect(good.ok).toBe(true);
  });

  it("R1-06: requires platform_operator to approve submitted_to_platform -> platform_published", () => {
    const orgDenied = transitionAssetLifecycle({ current: "submitted_to_platform", target: "platform_published", actorRole: "org_admin" });
    const platOk = transitionAssetLifecycle({ current: "submitted_to_platform", target: "platform_published", actorRole: "platform_operator" });
    expect(orgDenied.ok).toBe(false);
    expect(platOk.ok).toBe(true);
  });

  it("R1-07: allows platform_operator to reject submitted_to_platform -> internal_published with reason", () => {
    const res = transitionAssetLifecycle({ current: "submitted_to_platform", target: "internal_published", actorRole: "platform_operator", note: "Missing eval gate G5" });
    expect(res.ok).toBe(true);
    expect(res.auditNote).toBe("Missing eval gate G5");
  });

  it("R1-08: requires deprecation notice when transitioning to deprecated", () => {
    const missingNote = transitionAssetLifecycle({ current: "platform_published", target: "deprecated", actorRole: "platform_operator" });
    const withNote = transitionAssetLifecycle({ current: "platform_published", target: "deprecated", actorRole: "platform_operator", note: "Use v2.0" });
    expect(missingNote.ok).toBe(false);
    expect(missingNote.reason).toBe("DEPRECATION_NOTE_REQUIRED");
    expect(withNote.ok).toBe(true);
  });

  it("R1-09: makes archived a terminal immutable state", () => {
    const res = transitionAssetLifecycle({ current: "archived", target: "internal_published", actorRole: "platform_operator" });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("TERMINAL_STATE");
  });

  it("R1-10: allows deprecated -> archived by org_admin or platform_operator", () => {
    const res = transitionAssetLifecycle({ current: "deprecated", target: "archived", actorRole: "org_admin" });
    expect(res.ok).toBe(true);
  });

  it("R1-11: rejects no-op self transitions cleanly", () => {
    const res = transitionAssetLifecycle({ current: "draft", target: "draft", actorRole: "developer" });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("NO_OP_TRANSITION");
  });
});

describe("Round 2 (11 issues): 1-Click Skill & Digital Human Import & Dry-Run Validator", () => {
  const validSkillMd = `---\nname: enterprise-prd-writer\ndescription: Drafts evidence-grounded PRDs with acceptance criteria.\n---\n# Enterprise PRD Writer\nFollow these steps to turn user interviews into structured PRDs with acceptance gates and clear trade-offs.`;

  it("R2-01: parses valid SKILL.md frontmatter and computes deterministic SHA-256 content digest", () => {
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: validSkillMd, existingStableNames: [] });
    expect(res.valid).toBe(true);
    expect(res.stableName).toBe("enterprise-prd-writer");
    expect(res.contentDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("R2-02: resolves duplicate stableName collisions automatically with -2 suffix", () => {
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: validSkillMd, existingStableNames: ["enterprise-prd-writer"] });
    expect(res.valid).toBe(true);
    expect(res.stableName).toBe("enterprise-prd-writer-2");
    expect(res.collisionRenamed).toBe(true);
  });

  it("R2-03: rejects SKILL.md missing YAML frontmatter", () => {
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: "# Plain markdown without frontmatter", existingStableNames: [] });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain("MISSING_FRONTMATTER");
  });

  it("R2-04: rejects SKILL.md with empty or overly short body (< 40 chars)", () => {
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: "---\nname: tiny\ndescription: desc\n---\nToo short.", existingStableNames: [] });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain("BODY_TOO_SHORT");
  });

  it("R2-05: rejects URL import pointing to private/loopback/SSRF host", () => {
    const res = previewAssetImport({ kind: "skill", sourceType: "url", sourceUrl: "http://127.0.0.1:8080/skill.md", rawContent: validSkillMd, existingStableNames: [] });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain("UNSAFE_IMPORT_URL");
  });

  it("R2-06: rejects import containing hardcoded plaintext API secret keys", () => {
    const leaky = `${validSkillMd}\nUse apiKey = sk-live-secret1234567890abcdef`;
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: leaky, existingStableNames: [] });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain("SECRET_LEAK_DETECTED");
  });

  it("R2-07: validates Digital Human JSON import (name, roleLabel, instructions, avatarKey)", () => {
    const dhJson = JSON.stringify({
      stableName: "d99-finops-advisor",
      roleLabel: "FinOps 成本顾问",
      instructions: "你是企业 FinOps 成本顾问数字人，负责云成本归因与优化建议，不替人批准采购预算。",
      avatarKey: "dh-08-finance-analyst",
      pinnedSkills: ["cost-audit"],
    });
    const res = previewAssetImport({ kind: "digital_human", sourceType: "json", rawContent: dhJson, existingStableNames: [] });
    expect(res.valid).toBe(true);
    expect(res.stableName).toBe("d99-finops-advisor");
    expect(res.declaredDependencies).toEqual(["cost-audit"]);
  });

  it("R2-08: rejects Digital Human import with malformed JSON", () => {
    const res = previewAssetImport({ kind: "digital_human", sourceType: "json", rawContent: "{bad json", existingStableNames: [] });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain("INVALID_JSON");
  });

  it("R2-09: rejects Digital Human import missing roleLabel or instructions", () => {
    const res = previewAssetImport({ kind: "digital_human", sourceType: "json", rawContent: JSON.stringify({ stableName: "empty-dh" }), existingStableNames: [] });
    expect(res.valid).toBe(false);
    expect(res.errors).toContain("MISSING_REQUIRED_FIELDS");
  });

  it("R2-10: canonicalizes non-slug skill names into clean kebab-case stableNames", () => {
    const md = `---\nname: My Cool_Skill 2026!\ndescription: Valid desc\n---\n${"A".repeat(60)}`;
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: md, existingStableNames: [] });
    expect(res.valid).toBe(true);
    expect(res.stableName).toBe("my-cool-skill-2026");
  });

  it("R2-11: sets initialTargetState='draft' for developers so imported assets are instantly testable in personal sandbox", () => {
    const res = previewAssetImport({ kind: "skill", sourceType: "markdown", rawContent: validSkillMd, existingStableNames: [] });
    expect(res.initialState).toBe("draft");
    expect(res.sandboxTestable).toBe(true);
  });
});

describe("Round 3 (11 issues): Multi-Org Tenant Sharing, Visibility & 4-Role RBAC Matrix", () => {
  const assets: EcosystemAssetRecord[] = [
    { id: "a-plat-all", kind: "digital_human", ownerOrgId: "org-platform", creatorId: "sys", state: "platform_published", audience: "all", targetOrgIds: [], visibility: "org-wide" },
    { id: "a-plat-sel", kind: "skill", ownerOrgId: "org-platform", creatorId: "sys", state: "platform_published", audience: "organizations", targetOrgIds: ["org-alpha"], visibility: "org-wide" },
    { id: "a-alpha-int", kind: "skill", ownerOrgId: "org-alpha", creatorId: "u-dev-a", state: "internal_published", audience: "internal", targetOrgIds: [], visibility: "org-wide" },
    { id: "a-alpha-team", kind: "workflow", ownerOrgId: "org-alpha", creatorId: "u-dev-a", state: "internal_published", audience: "internal", targetOrgIds: [], visibility: "team-only", ownerTeamId: "team-eng" },
    { id: "a-alpha-draft", kind: "skill", ownerOrgId: "org-alpha", creatorId: "u-dev-a", state: "draft", audience: "internal", targetOrgIds: [], visibility: "org-wide" },
    { id: "a-beta-int", kind: "skill", ownerOrgId: "org-beta", creatorId: "u-dev-b", state: "internal_published", audience: "internal", targetOrgIds: [], visibility: "org-wide" },
  ];

  it("R3-01: Org Alpha member sees platform audience='all' assets", () => {
    const view = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-member-a", role: "end_user", teamId: "team-eng", disabledPlatformIds: [] });
    expect(view.visibleIds).toContain("a-plat-all");
  });

  it("R3-02: Org Alpha sees platform audience='organizations' targeted to org-alpha; Org Beta does NOT", () => {
    const alpha = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-member-a", role: "end_user", teamId: null, disabledPlatformIds: [] });
    const beta = resolveOrgCatalogView(assets, { orgId: "org-beta", userId: "u-member-b", role: "end_user", teamId: null, disabledPlatformIds: [] });
    expect(alpha.visibleIds).toContain("a-plat-sel");
    expect(beta.visibleIds).not.toContain("a-plat-sel");
  });

  it("R3-03: strictly isolates Org Beta internal assets from Org Alpha (zero cross-tenant leak)", () => {
    const alpha = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-admin-a", role: "org_admin", teamId: null, disabledPlatformIds: [] });
    expect(alpha.visibleIds).not.toContain("a-beta-int");
  });

  it("R3-04: enforces team-only visibility (member of team-eng sees it; member of team-sales does NOT)", () => {
    const eng = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-eng", role: "end_user", teamId: "team-eng", disabledPlatformIds: [] });
    const sales = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-sales", role: "end_user", teamId: "team-sales", disabledPlatformIds: [] });
    expect(eng.visibleIds).toContain("a-alpha-team");
    expect(sales.visibleIds).not.toContain("a-alpha-team");
  });

  it("R3-05: creator sees their own draft in personal sandbox; other org members do NOT", () => {
    const creator = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-dev-a", role: "developer", teamId: null, disabledPlatformIds: [] });
    const peer = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-peer", role: "end_user", teamId: null, disabledPlatformIds: [] });
    expect(creator.visibleIds).toContain("a-alpha-draft");
    expect(peer.visibleIds).not.toContain("a-alpha-draft");
  });

  it("R3-06: respects Org Admin disable override on platform official assets", () => {
    const view = resolveOrgCatalogView(assets, { orgId: "org-alpha", userId: "u-member-a", role: "end_user", teamId: null, disabledPlatformIds: ["a-plat-all"] });
    expect(view.visibleIds).not.toContain("a-plat-all");
    expect(view.disabledByOrgCount).toBe(1);
  });

  it("R3-07: Org Admin can enable/disable platform assets for their org", () => {
    expect(evaluateEcosystemAccess("org_admin", "toggle_org_enablement")).toBe(true);
    expect(evaluateEcosystemAccess("end_user", "toggle_org_enablement")).toBe(false);
  });

  it("R3-08: only Platform Operator can approve platform marketplace submissions", () => {
    expect(evaluateEcosystemAccess("platform_operator", "approve_platform_submission")).toBe(true);
    expect(evaluateEcosystemAccess("org_admin", "approve_platform_submission")).toBe(false);
    expect(evaluateEcosystemAccess("developer", "approve_platform_submission")).toBe(false);
  });

  it("R3-09: Developer can import and test drafts in personal sandbox", () => {
    expect(evaluateEcosystemAccess("developer", "import_asset")).toBe(true);
    expect(evaluateEcosystemAccess("developer", "run_in_sandbox")).toBe(true);
  });

  it("R3-10: End User can discover and run enabled assets, but cannot manage MCP security policies", () => {
    expect(evaluateEcosystemAccess("end_user", "run_enabled_asset")).toBe(true);
    expect(evaluateEcosystemAccess("end_user", "manage_mcp_policy")).toBe(false);
  });

  it("R3-11: hides archived assets from end users even if previously enabled", () => {
    const withArchived: EcosystemAssetRecord[] = [
      ...assets,
      { id: "a-old", kind: "skill", ownerOrgId: "org-platform", creatorId: "sys", state: "archived", audience: "all", targetOrgIds: [], visibility: "org-wide" },
    ];
    const view = resolveOrgCatalogView(withArchived, { orgId: "org-alpha", userId: "u-member-a", role: "end_user", teamId: null, disabledPlatformIds: [] });
    expect(view.visibleIds).not.toContain("a-old");
  });
});
