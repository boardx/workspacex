import { describe, expect, it } from "vitest";
import {
  ExecutionModeSchema,
  ExecutionProvenanceSchema,
  ExecutionTargetSchema,
  UnifiedCapabilityInvokeRequestSchema,
  UnifiedCapabilityInvokeResponseSchema,
  evaluateExecutionPolicy,
} from "../src/runtime-execution";

describe("runtime-execution schemas", () => {
  it("validates execution modes and targets strictly", () => {
    expect(ExecutionModeSchema.parse("local-only")).toBe("local-only");
    expect(ExecutionModeSchema.parse("hybrid-ai")).toBe("hybrid-ai");
    expect(ExecutionModeSchema.parse("private-ai")).toBe("private-ai");
    expect(ExecutionModeSchema.parse("cloud-only")).toBe("cloud-only");
    expect(() => ExecutionModeSchema.parse("invalid-mode")).toThrow();

    expect(ExecutionTargetSchema.parse("local")).toBe("local");
    expect(ExecutionTargetSchema.parse("cloud")).toBe("cloud");
    expect(ExecutionTargetSchema.parse("private")).toBe("private");
    expect(() => ExecutionTargetSchema.parse("remote")).toThrow();
  });

  it("applies safe defaults and rejects unknown fields on request schema", () => {
    const parsed = UnifiedCapabilityInvokeRequestSchema.parse({
      capability: "text.generate",
    });
    expect(parsed).toEqual({
      capability: "text.generate",
      executionMode: "local-only",
      cloudAuthorized: false,
      input: {},
    });

    expect(() =>
      UnifiedCapabilityInvokeRequestSchema.parse({
        capability: "text.generate",
        unexpectedField: true,
      }),
    ).toThrow();
  });

  it("validates provenance and response schemas strictly", () => {
    const provenance = ExecutionProvenanceSchema.parse({
      timestamp: "1734114000",
      executionMode: "hybrid-ai",
      actualTarget: "cloud",
      fallbackTriggered: true,
      cloudAuthorized: true,
      modelId: "gpt-4o-mini",
      modelVersion: "cloud",
      backend: "cloud-openai-compat",
    });

    const response = UnifiedCapabilityInvokeResponseSchema.parse({
      ok: true,
      capability: "text.generate",
      output: { text: "hello" },
      provenance,
      latencyMs: 42,
    });
    expect(response.ok).toBe(true);
    expect(response.provenance?.actualTarget).toBe("cloud");

    expect(() =>
      UnifiedCapabilityInvokeResponseSchema.parse({
        ok: true,
        capability: "text.generate",
        latencyMs: 10,
        extraField: "nope",
      }),
    ).toThrow();
  });
});

describe("evaluateExecutionPolicy", () => {
  it("blocks cloud egress in local-only mode even when cloudAuthorized is true", () => {
    const d1 = evaluateExecutionPolicy("local-only", true, true);
    expect(d1.allowLocal).toBe(true);
    expect(d1.allowCloudEgress).toBe(false);
    expect(d1.primaryTarget).toBe("local");
    expect(d1.fallbackTarget).toBeNull();
    expect(d1.reason).toBe("LOCAL_ONLY_ZERO_EGRESS");

    const d2 = evaluateExecutionPolicy("local-only", false, false);
    expect(d2.allowCloudEgress).toBe(false);
    expect(d2.reason).toBe("LOCAL_ONLY_ZERO_EGRESS");
  });

  it("enforces local-first and explicit authorization in hybrid-ai mode", () => {
    const unauthorized = evaluateExecutionPolicy("hybrid-ai", false, true);
    expect(unauthorized.allowLocal).toBe(true);
    expect(unauthorized.allowCloudEgress).toBe(false);
    expect(unauthorized.fallbackTarget).toBeNull();
    expect(unauthorized.reason).toBe("CLOUD_AUTHORIZATION_REQUIRED");

    const unconfigured = evaluateExecutionPolicy("hybrid-ai", true, false);
    expect(unconfigured.allowLocal).toBe(true);
    expect(unconfigured.allowCloudEgress).toBe(false);
    expect(unconfigured.fallbackTarget).toBeNull();
    expect(unconfigured.reason).toBe("CLOUD_ENDPOINT_UNCONFIGURED");

    const authorized = evaluateExecutionPolicy("hybrid-ai", true, true);
    expect(authorized.allowLocal).toBe(true);
    expect(authorized.allowCloudEgress).toBe(true);
    expect(authorized.primaryTarget).toBe("local");
    expect(authorized.fallbackTarget).toBe("cloud");
    expect(authorized.reason).toBe("HYBRID_LOCAL_FIRST_WITH_FALLBACK");
  });

  it("routes private-ai directly when endpoint is configured", () => {
    const missing = evaluateExecutionPolicy("private-ai", false, false);
    expect(missing.allowed).toBe(false);
    expect(missing.allowCloudEgress).toBe(false);
    expect(missing.reason).toBe("CLOUD_ENDPOINT_UNCONFIGURED");

    const configured = evaluateExecutionPolicy("private-ai", false, true);
    expect(configured.allowed).toBe(true);
    expect(configured.primaryTarget).toBe("private");
    expect(configured.allowLocal).toBe(false);
    expect(configured.allowCloudEgress).toBe(true);
    expect(configured.reason).toBe("PRIVATE_AI_DIRECT");
  });

  it("requires both authorization and endpoint in cloud-only mode", () => {
    const unauthorized = evaluateExecutionPolicy("cloud-only", false, true);
    expect(unauthorized.allowed).toBe(false);
    expect(unauthorized.allowCloudEgress).toBe(false);
    expect(unauthorized.reason).toBe("CLOUD_AUTHORIZATION_REQUIRED");

    const unconfigured = evaluateExecutionPolicy("cloud-only", true, false);
    expect(unconfigured.allowed).toBe(false);
    expect(unconfigured.allowCloudEgress).toBe(false);
    expect(unconfigured.reason).toBe("CLOUD_ENDPOINT_UNCONFIGURED");

    const ok = evaluateExecutionPolicy("cloud-only", true, true);
    expect(ok.allowed).toBe(true);
    expect(ok.primaryTarget).toBe("cloud");
    expect(ok.allowLocal).toBe(false);
    expect(ok.allowCloudEgress).toBe(true);
    expect(ok.reason).toBe("CLOUD_ONLY_DIRECT");
  });
});
