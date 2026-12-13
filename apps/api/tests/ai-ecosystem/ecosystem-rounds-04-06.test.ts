/**
 * Multi-Org SaaS AI Ecosystem 10-Round Test-First Suite — Rounds 4-6:
 *   R4: MCP Server & Tool Multi-Tenant Governance (11 issues)
 *   R5: Desktop Client vs Browser Capability & Hybrid Routing (11 issues)
 *   R6: Digital Human Exact-Pin Composition & Enablement Bundles (11 issues)
 */
import { describe, expect, it } from "vitest";
import {
  evaluateMcpToolGovernance,
  resolveClientRuntimeCompatibility,
  resolveDigitalHumanComposition,
} from "../../src/domain/ai-ecosystem/mcp-runtime-governance";

describe("Round 4 (11 issues): MCP Server & Tool Multi-Tenant Governance", () => {
  it("R4-01: approves valid HTTPS remote MCP server with secret-ref credentials", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-linear",
      transport: "http_sse",
      endpointUrl: "https://mcp.linear.app/sse",
      authHeaderRef: "vault://org-alpha/linear-token",
      toolName: "linear.list_issues",
      riskLevel: "L0",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(true);
    expect(res.requiresHitlApproval).toBe(false);
  });

  it("R4-02: blocks remote HTTP/SSE MCP server pointing to private/SSRF IP", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-bad",
      transport: "http_sse",
      endpointUrl: "http://169.254.169.254/latest/meta-data",
      toolName: "meta.read",
      riskLevel: "L0",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("UNSAFE_MCP_ENDPOINT");
  });

  it("R4-03: blocks plaintext API key in MCP auth configuration (requires vault:// or env:// ref)", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-stripe",
      transport: "http_sse",
      endpointUrl: "https://mcp.stripe.com/sse",
      authHeaderRef: "sk-live-plaintext1234567890",
      toolName: "stripe.list",
      riskLevel: "L0",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("PLAINTEXT_SECRET_FORBIDDEN");
  });

  it("R4-04: requires HITL approval for L2 write/execute tools by default (fail-closed)", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-gh",
      transport: "http_sse",
      endpointUrl: "https://mcp.github.com/sse",
      toolName: "github.create_pr",
      riskLevel: "L2",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(true);
    expect(res.requiresHitlApproval).toBe(true);
  });

  it("R4-05: skips HITL for L2 tool only when explicitly listed in orgPolicy.grantedL2Tools", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-gh",
      transport: "http_sse",
      endpointUrl: "https://mcp.github.com/sse",
      toolName: "github.create_pr",
      riskLevel: "L2",
      orgPolicy: { deniedTools: [], grantedL2Tools: ["github.create_pr"] },
    });
    expect(res.allowed).toBe(true);
    expect(res.requiresHitlApproval).toBe(false);
  });

  it("R4-06: ALWAYS requires HITL approval for L3 destructive tools even if in grantedL2Tools", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-db",
      transport: "http_sse",
      endpointUrl: "https://mcp.db.example.com/sse",
      toolName: "db.drop_table",
      riskLevel: "L3",
      orgPolicy: { deniedTools: [], grantedL2Tools: ["db.drop_table"] },
    });
    expect(res.allowed).toBe(true);
    expect(res.requiresHitlApproval).toBe(true);
  });

  it("R4-07: blocks any tool explicitly listed in orgPolicy.deniedTools", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-shell",
      transport: "stdio",
      toolName: "shell.exec",
      riskLevel: "L2",
      orgPolicy: { deniedTools: ["shell.exec"], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("DENIED_BY_ORG_POLICY");
  });

  it("R4-08: blocks unhealthy circuit-broken MCP server cleanly", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-down",
      transport: "http_sse",
      endpointUrl: "https://mcp.down.example.com/sse",
      toolName: "crm.read",
      riskLevel: "L0",
      serverHealth: "circuit_open",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("MCP_CIRCUIT_OPEN");
  });

  it("R4-09: enforces org allowlist when orgPolicy.allowedServers is non-empty", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-unapproved",
      transport: "http_sse",
      endpointUrl: "https://mcp.random.example.com/sse",
      toolName: "random.ping",
      riskLevel: "L0",
      orgPolicy: { deniedTools: [], grantedL2Tools: [], allowedServers: ["mcp-linear"] },
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("SERVER_NOT_ALLOWLISTED");
  });

  it("R4-10: allows stdio MCP server without endpointUrl when healthy and not denied", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-local-git",
      transport: "stdio",
      toolName: "git.status",
      riskLevel: "L0",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(true);
  });

  it("R4-11: rejects http_sse MCP server missing endpointUrl", () => {
    const res = evaluateMcpToolGovernance({
      serverId: "mcp-missing-url",
      transport: "http_sse",
      toolName: "foo.bar",
      riskLevel: "L0",
      orgPolicy: { deniedTools: [], grantedL2Tools: [] },
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("UNSAFE_MCP_ENDPOINT");
  });
});

describe("Round 5 (11 issues): Desktop Client vs Browser Capability & Hybrid Routing", () => {
  it("R5-01: blocks stdio MCP tool on Browser with actionable Desktop Client recommendation", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "browser",
      requiresStdioMcp: true,
      requiresLocalFs: false,
      requiresLocalModel: false,
      orgZeroEgress: false,
    });
    expect(res.executable).toBe(false);
    expect(res.badge).toBe("desktop_only");
    expect(res.actionableHint).toContain("Desktop");
  });

  it("R5-02: allows stdio MCP tool on Desktop Client natively", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "desktop",
      requiresStdioMcp: true,
      requiresLocalFs: true,
      requiresLocalModel: false,
      orgZeroEgress: false,
    });
    expect(res.executable).toBe(true);
    expect(res.badge).toBe("desktop_only");
    expect(res.executionPlane).toBe("local_desktop");
  });

  it("R5-03: allows standard remote HTTP/SSE MCP + cloud skills on BOTH Browser and Desktop (browser_ready)", () => {
    const browserRes = resolveClientRuntimeCompatibility({
      surface: "browser",
      requiresStdioMcp: false,
      requiresLocalFs: false,
      requiresLocalModel: false,
      orgZeroEgress: false,
    });
    expect(browserRes.executable).toBe(true);
    expect(browserRes.badge).toBe("browser_ready");
    expect(browserRes.executionPlane).toBe("cloud_sandbox");
  });

  it("R5-04: blocks cloud execution on Browser when orgZeroEgress=true", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "browser",
      requiresStdioMcp: false,
      requiresLocalFs: false,
      requiresLocalModel: false,
      orgZeroEgress: true,
    });
    expect(res.executable).toBe(false);
    expect(res.reason).toBe("ZERO_EGRESS_REQUIRES_DESKTOP");
  });

  it("R5-05: routes to local_desktop on Desktop Client when orgZeroEgress=true", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "desktop",
      requiresStdioMcp: false,
      requiresLocalFs: false,
      requiresLocalModel: false,
      orgZeroEgress: true,
    });
    expect(res.executable).toBe(true);
    expect(res.executionPlane).toBe("local_desktop");
  });

  it("R5-06: blocks local-model-only skill on Browser cleanly", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "browser",
      requiresStdioMcp: false,
      requiresLocalFs: false,
      requiresLocalModel: true,
      orgZeroEgress: false,
    });
    expect(res.executable).toBe(false);
    expect(res.reason).toBe("LOCAL_MODEL_REQUIRES_DESKTOP");
  });

  it("R5-07: allows local-FS skill on Browser when supportsCloudSandboxFallback=true (hybrid)", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "browser",
      requiresStdioMcp: false,
      requiresLocalFs: true,
      requiresLocalModel: false,
      orgZeroEgress: false,
      supportsCloudSandboxFallback: true,
    });
    expect(res.executable).toBe(true);
    expect(res.badge).toBe("hybrid");
    expect(res.executionPlane).toBe("cloud_sandbox");
  });

  it("R5-08: blocks local-FS skill on Browser when supportsCloudSandboxFallback=false", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "browser",
      requiresStdioMcp: false,
      requiresLocalFs: true,
      requiresLocalModel: false,
      orgZeroEgress: false,
      supportsCloudSandboxFallback: false,
    });
    expect(res.executable).toBe(false);
    expect(res.badge).toBe("desktop_only");
  });

  it("R5-09: selects local_desktop on Desktop for hybrid skill when preferLocalOnDesktop=true", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "desktop",
      requiresStdioMcp: false,
      requiresLocalFs: true,
      requiresLocalModel: false,
      orgZeroEgress: false,
      supportsCloudSandboxFallback: true,
      preferLocalOnDesktop: true,
    });
    expect(res.executable).toBe(true);
    expect(res.badge).toBe("hybrid");
    expect(res.executionPlane).toBe("local_desktop");
  });

  it("R5-10: supports offline execution on Desktop when requiresLocalModel=true and offline=true", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "desktop",
      requiresStdioMcp: false,
      requiresLocalFs: false,
      requiresLocalModel: true,
      orgZeroEgress: false,
      offline: true,
    });
    expect(res.executable).toBe(true);
  });

  it("R5-11: blocks cloud-only asset when offline=true on Desktop", () => {
    const res = resolveClientRuntimeCompatibility({
      surface: "desktop",
      requiresStdioMcp: false,
      requiresLocalFs: false,
      requiresLocalModel: false,
      orgZeroEgress: false,
      offline: true,
    });
    expect(res.executable).toBe(false);
    expect(res.reason).toBe("OFFLINE_REQUIRES_LOCAL_RUNTIME");
  });
});

describe("Round 6 (11 issues): Digital Human Composition & Exact-Pin Dependency Resolver", () => {
  const catalog = {
    skills: {
      "skill-prd": { version: "1.2.0", state: "platform_published" as const },
      "skill-legacy": { version: "0.9.0", state: "deprecated" as const },
    },
    workflows: {
      W027: { state: "platform_published" as const },
    },
    mcpServers: {
      "mcp-linear": { state: "platform_published" as const },
    },
  };

  it("R6-01: resolves healthy Digital Human with all pinned skills, workflows, and MCP servers", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-product-manager",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-prd"],
      workflowAllowlist: ["W027"],
      mcpServerIds: ["mcp-linear"],
    }, catalog);
    expect(res.ready).toBe(true);
    expect(res.skillScope).toBe("agent_pins");
  });

  it("R6-02: assigns skillScope='general' ONLY for verified system general assistant", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "workspacex-general-assistant",
      isSystemGeneralAssistant: true,
      pinnedSkillIds: [],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, catalog);
    expect(res.skillScope).toBe("general");
  });

  it("R6-03: detects missing pinned skill IDs and marks Digital Human not ready", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d99-custom",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-missing"],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, catalog);
    expect(res.ready).toBe(false);
    expect(res.missingSkills).toEqual(["skill-missing"]);
  });

  it("R6-04: flags deprecated pinned skills as warnings without silently dropping them", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-legacy"],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, catalog);
    expect(res.deprecatedSkills).toEqual(["skill-legacy"]);
  });

  it("R6-05: detects missing workflowAllowlist entries", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-prd"],
      workflowAllowlist: ["W999"],
      mcpServerIds: [],
    }, catalog);
    expect(res.missingWorkflows).toEqual(["W999"]);
    expect(res.ready).toBe(false);
  });

  it("R6-06: detects missing MCP server bindings", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-prd"],
      workflowAllowlist: [],
      mcpServerIds: ["mcp-unknown"],
    }, catalog);
    expect(res.missingMcpServers).toEqual(["mcp-unknown"]);
    expect(res.ready).toBe(false);
  });

  it("R6-07: computes one-click enablement dependency bundle for Org Admins", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-prd"],
      workflowAllowlist: ["W027"],
      mcpServerIds: ["mcp-linear"],
    }, catalog);
    expect(res.enablementBundle).toEqual(["skill-prd", "W027", "mcp-linear"]);
  });

  it("R6-08: deduplicates repeated skill pins in enablement bundle", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-prd", "skill-prd"],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, catalog);
    expect(res.enablementBundle).toEqual(["skill-prd"]);
  });

  it("R6-09: rejects archived pinned skill as unavailable", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-arch"],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, { ...catalog, skills: { ...catalog.skills, "skill-arch": { version: "1.0.0", state: "archived" } } });
    expect(res.ready).toBe(false);
    expect(res.missingSkills).toContain("skill-arch");
  });

  it("R6-10: allows Digital Human with zero pins when instructions-only persona", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d005-sales",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: [],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, catalog);
    expect(res.ready).toBe(true);
    expect(res.skillScope).toBe("agent_pins");
  });

  it("R6-11: returns resolvedPinVersions map for immutable run snapshot", () => {
    const res = resolveDigitalHumanComposition({
      stableName: "d003-pm",
      isSystemGeneralAssistant: false,
      pinnedSkillIds: ["skill-prd"],
      workflowAllowlist: [],
      mcpServerIds: [],
    }, catalog);
    expect(res.resolvedPinVersions["skill-prd"]).toBe("1.2.0");
  });
});
