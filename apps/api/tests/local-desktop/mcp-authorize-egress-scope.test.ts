import { describe, expect, it } from "vitest";
import { authorizeMcpEgressScope } from "../../src/application/mcp/authorize-egress-scope";

describe("authorizeMcpEgressScope (RT2-301)", () => {
  it("allows local MCP tools in local-only mode without cloud authorization", () => {
    const res = authorizeMcpEgressScope({
      serverId: "srv-local-sqlite",
      toolFullName: "mcp__local-knowledge__search",
      egressScope: "local",
      securityMode: "local-only",
      cloudAuthorized: false,
    });
    expect(res).toEqual({
      allowed: true,
      layer: "mcp-egress",
      effectiveScope: "local",
    });
  });

  it("blocks network MCP tools in local-only mode even when cloudAuthorized=true", () => {
    const res = authorizeMcpEgressScope({
      serverId: "srv-playwright",
      toolFullName: "mcp__browser__navigate",
      egressScope: "network",
      securityMode: "local-only",
      cloudAuthorized: true,
    });
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.layer).toBe("mcp-egress");
      expect(res.reason).toBe("MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY");
      expect(res.detail).toContain("srv-playwright");
    }
  });

  it("defaults omitted egressScope to network (fail-closed)", () => {
    const res = authorizeMcpEgressScope({
      serverId: "srv-unknown",
      toolFullName: "mcp__ext__fetch",
      securityMode: "local-only",
      cloudAuthorized: false,
    });
    expect(res.allowed).toBe(false);
    if (!res.allowed) {
      expect(res.effectiveScope).toBe("network");
      expect(res.reason).toBe("MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY");
    }
  });

  it("requires explicit cloudAuthorized for network MCP tools in hybrid-ai mode", () => {
    const blocked = authorizeMcpEgressScope({
      serverId: "srv-crm",
      toolFullName: "mcp__crm__query",
      egressScope: "network",
      securityMode: "hybrid-ai",
      cloudAuthorized: false,
    });
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.reason).toBe("MCP_EGRESS_REQUIRES_CLOUD_AUTH");
    }

    const allowed = authorizeMcpEgressScope({
      serverId: "srv-crm",
      toolFullName: "mcp__crm__query",
      egressScope: "network",
      securityMode: "hybrid-ai",
      cloudAuthorized: true,
    });
    expect(allowed).toEqual({
      allowed: true,
      layer: "mcp-egress",
      effectiveScope: "network",
    });
  });
});
