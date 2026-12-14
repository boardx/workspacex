import { describe, expect, it } from "vitest";
import { localAiRuntime, runtimeExecution } from "../src/index";
import { WorkSkillManifest } from "../src/work-skill-meta";
import { McpRuntimeTool } from "../src/mcp-runtime-snapshot";

describe("local-ai-runtime contracts (Iteration 1: Skills / MCP / Chat)", () => {
  describe("evaluateSkillOfflineReadiness (RT2-201)", () => {
    it("marks skills without runtimeRequirements as online_only", () => {
      const result = localAiRuntime.evaluateSkillOfflineReadiness({
        deviceTier: "standard-16gb",
        availableCapabilities: ["text.generate", "embedding.encode"],
      });
      expect(result).toEqual({
        status: "online_only",
        offlineSupported: false,
        requiredTier: "lite-8gb",
        missingCapabilities: [],
      });
    });

    it("returns ready when device tier and required capabilities are satisfied", () => {
      const requirements = localAiRuntime.SkillRuntimeRequirements.parse({
        requiredCapabilities: ["text.generate", "vision.analyze"],
        minHardwareTier: "standard-16gb",
        offlineSupported: true,
      });
      const result = localAiRuntime.evaluateSkillOfflineReadiness({
        requirements,
        deviceTier: "pro-32gb",
        availableCapabilities: ["text.generate", "vision.analyze", "embedding.encode"],
      });
      expect(result.status).toBe("ready");
      expect(result.missingCapabilities).toEqual([]);
    });

    it("returns missing_capabilities when required capabilities are absent", () => {
      const requirements = localAiRuntime.SkillRuntimeRequirements.parse({
        requiredCapabilities: ["text.generate", "image.generate"],
        minHardwareTier: "standard-16gb",
        offlineSupported: true,
      });
      const result = localAiRuntime.evaluateSkillOfflineReadiness({
        requirements,
        deviceTier: "standard-16gb",
        availableCapabilities: ["text.generate"],
      });
      expect(result.status).toBe("missing_capabilities");
      expect(result.missingCapabilities).toEqual(["image.generate"]);
    });

    it("returns hardware_insufficient when device RAM tier is below minimum", () => {
      const requirements = localAiRuntime.SkillRuntimeRequirements.parse({
        requiredCapabilities: ["text.generate"],
        minHardwareTier: "standard-16gb",
        offlineSupported: true,
      });
      const result = localAiRuntime.evaluateSkillOfflineReadiness({
        requirements,
        deviceTier: "lite-8gb",
        availableCapabilities: ["text.generate"],
      });
      expect(result.status).toBe("hardware_insufficient");
      expect(result.requiredTier).toBe("standard-16gb");
    });

    it("keeps WorkSkillManifest backward-compatible while accepting runtimeRequirements", () => {
      const baseManifest = {
        stableId: "S003",
        domain: "Research",
        riskClass: "low" as const,
        dependencies: { required: ["knowledge.search"], optional: [] },
        provenance: [
          {
            repo: "boardx/workspacex",
            path: "skills/aidt/SKILL.md",
            commit: "a".repeat(40),
            license: "Apache-2.0",
            strategy: "original" as const,
            copied: false,
          },
        ],
        locales: ["zh-CN"],
        jurisdictions: ["CN"],
        evalSuiteId: "S003",
        inputSchema: { type: "object" },
        outputSchema: { type: "object" },
      };

      expect(WorkSkillManifest.safeParse(baseManifest).success).toBe(true);

      const withRuntime = WorkSkillManifest.parse({
        ...baseManifest,
        runtimeRequirements: {
          requiredCapabilities: ["text.generate", "embedding.encode"],
          minHardwareTier: "standard-16gb",
          offlineSupported: true,
        },
      });
      expect(withRuntime.runtimeRequirements?.offlineSupported).toBe(true);
      expect(withRuntime.runtimeRequirements?.requiredCapabilities).toEqual([
        "text.generate",
        "embedding.encode",
      ]);
    });
  });

  describe("evaluateMcpEgressPolicy (RT2-301)", () => {
    it("allows local-scoped MCP tools even in local-only mode", () => {
      const decision = localAiRuntime.evaluateMcpEgressPolicy({
        egressScope: "local",
        securityMode: "local-only",
        cloudAuthorized: false,
      });
      expect(decision).toEqual({ allowed: true, effectiveScope: "local" });
    });

    it("fails closed when egressScope is omitted in local-only mode", () => {
      const decision = localAiRuntime.evaluateMcpEgressPolicy({
        securityMode: "local-only",
        cloudAuthorized: true,
      });
      expect(decision.allowed).toBe(false);
      if (!decision.allowed) {
        expect(decision.effectiveScope).toBe("network");
        expect(decision.reasonCode).toBe("MCP_EGRESS_BLOCKED_IN_LOCAL_ONLY");
      }
    });

    it("requires explicit cloudAuthorized for network MCP tools in hybrid-ai mode", () => {
      const denied = localAiRuntime.evaluateMcpEgressPolicy({
        egressScope: "network",
        securityMode: "hybrid-ai",
        cloudAuthorized: false,
      });
      expect(denied.allowed).toBe(false);
      if (!denied.allowed) {
        expect(denied.reasonCode).toBe("MCP_EGRESS_REQUIRES_CLOUD_AUTH");
      }

      const allowed = localAiRuntime.evaluateMcpEgressPolicy({
        egressScope: "network",
        securityMode: "hybrid-ai",
        cloudAuthorized: true,
      });
      expect(allowed).toEqual({ allowed: true, effectiveScope: "network" });
    });

    it("accepts optional egressScope on McpRuntimeTool", () => {
      const tool = McpRuntimeTool.parse({
        name: "mcp__local-fs__read_note",
        canonicalName: "local-fs/read_note",
        description: "Read local workspace note",
        inputSchema: { type: "object" },
        schemaFingerprint: `v2:${"b".repeat(64)}`,
        egressScope: "local",
      });
      expect(tool.egressScope).toBe("local");
    });
  });

  describe("resolveChatExecutionRoute (RT2-101)", () => {
    it("routes to local-runtime with zero credit when local-only and healthy", () => {
      const route = localAiRuntime.resolveChatExecutionRoute({
        securityMode: "local-only",
        isLocalRuntimeHealthy: true,
        hasLocalTextCapability: true,
        hasAuthenticatedSession: false,
        cloudAuthorized: false,
      });
      expect(route).toEqual({
        target: "local-runtime",
        billingMode: "local-zero-credit",
        reasonCode: "LOCAL_READY",
      });
    });

    it("never silently falls back to cloud in local-only mode", () => {
      const route = localAiRuntime.resolveChatExecutionRoute({
        securityMode: "local-only",
        isLocalRuntimeHealthy: false,
        hasLocalTextCapability: false,
        hasAuthenticatedSession: true,
        cloudAuthorized: true,
      });
      expect(route).toEqual({
        target: "blocked",
        billingMode: "local-zero-credit",
        reasonCode: "LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN",
      });
    });

    it("falls back to cloud in hybrid-ai only when authorized and signed in", () => {
      expect(
        localAiRuntime.resolveChatExecutionRoute({
          securityMode: "hybrid-ai",
          isLocalRuntimeHealthy: false,
          hasLocalTextCapability: false,
          hasAuthenticatedSession: true,
          cloudAuthorized: false,
        }).reasonCode,
      ).toBe("CLOUD_AUTH_REQUIRED");

      expect(
        localAiRuntime.resolveChatExecutionRoute({
          securityMode: "hybrid-ai",
          isLocalRuntimeHealthy: false,
          hasLocalTextCapability: false,
          hasAuthenticatedSession: false,
          cloudAuthorized: true,
        }).reasonCode,
      ).toBe("SIGN_IN_REQUIRED");

      expect(
        localAiRuntime.resolveChatExecutionRoute({
          securityMode: "hybrid-ai",
          isLocalRuntimeHealthy: false,
          hasLocalTextCapability: false,
          hasAuthenticatedSession: true,
          cloudAuthorized: true,
        }),
      ).toEqual({
        target: "cloud-api",
        billingMode: "cloud-credit",
        reasonCode: "CLOUD_FALLBACK_AUTHORIZED",
      });
    });

    it("resolves policy-aware chat routes with privacy lock and budget downgrade", () => {
      const flagship = runtimeExecution.createDefaultPolicyForPreset("hybrid-flagship");
      const cloudDecision = localAiRuntime.resolvePolicyAwareChatRoute({
        policy: flagship,
        slotId: "chat.reasoning",
        isLocalRuntimeHealthy: true,
        hasLocalTextCapability: true,
        hasAuthenticatedSession: true,
        cloudAuthorized: true,
        hasCloudEndpoint: true,
      });
      expect(cloudDecision.target).toBe("cloud-api");
      expect(cloudDecision.costBadge).toBe("旗舰计费 8x-15x");

      const privacyForced = localAiRuntime.resolvePolicyAwareChatRoute({
        policy: flagship,
        slotId: "chat.reasoning",
        isLocalRuntimeHealthy: true,
        hasLocalTextCapability: true,
        hasAuthenticatedSession: true,
        cloudAuthorized: true,
        hasCloudEndpoint: true,
        hasLocalAttachment: true,
      });
      expect(privacyForced.target).toBe("local-runtime");
      expect(privacyForced.privacyLocked).toBe(true);
      expect(privacyForced.costBadge).toBe("本机免费");
    });
  });
});
