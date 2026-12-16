import { describe, expect, it } from "vitest";
import { createDefaultPolicyForPreset, type UnifiedCapabilityInvokeRequestInput } from "@repo/contracts/runtime-execution";
import { UnifiedRuntimeExecutor } from "../../../../packages/local-runtime/src/unified-executor";
import { WebRuntimeExecutor } from "../../lib/runtime-executor";
import { probeLocalRuntimeCapabilities } from "../../lib/chat-capability-router";
import catalog from "../../../../model-manifests/catalog.json";

const local = "http://127.0.0.1:17420";
const cloud = "https://cloud.invalid";
const gateway = local + "/v1/runtime/execute";
const remote = cloud + "/v1/chat/completions";
const text = { capability: "text.generate", cloudAuthorized: true };

describe.each(["web", "browser", "desktop"] as const)("%s actual transport", kind => {
  function setup(policy = createDefaultPolicyForPreset("hybrid-cn"), connected = true,
    reply: Record<string, unknown> | Error | Response = { ok: false, errorCode: "LOCAL_RUNTIME_UNAVAILABLE" }) {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push({ url: String(url), body });
      if (String(url) === gateway) {
        if (reply instanceof Error) throw reply;
        if (reply instanceof Response) return reply;
        return Response.json({ capability: body.capability, latencyMs: 1, ...reply });
      }
      return Response.json({ choices: [{ message: { content: "remote" } }] });
    };
    const options = { policy, fetchImpl, localGatewayUrl: connected ? local : undefined, cloudEndpoint: cloud };
    const executor = kind === "web" ? new WebRuntimeExecutor(options)
      : new UnifiedRuntimeExecutor({ ...options, clientKind: kind });
    return { calls, executor };
  }

  const locks: UnifiedCapabilityInvokeRequestInput[] = [
    { ...text, hasLocalAttachment: true },
    { ...text, sensitive: true, executionMode: "cloud-only" },
    { ...text, input: { attachments: [{ name: "note" }] }, hasLocalAttachment: false },
    { ...text, input: { hasLocalAttachment: true } },
    { ...text, input: { sensitive: true }, executionMode: "hybrid-ai" },
    { ...text, capability: "embedding.encode", executionMode: "hybrid-ai" },
  ];
  it.each(locks)("never sends locked case %# to a remote target", async request => {
    for (const connected of [false, true]) {
      const { calls, executor } = setup(undefined, connected);
      const result = await executor.execute({ ...request, cloudEndpoint: cloud });
      const webFailClosed = kind === "web" && request.executionMode === "cloud-only";
      expect(calls.map(c => c.url)).toEqual(connected && !webFailClosed ? [gateway] : []);
      expect(result.ok).toBe(false);
      if (connected && !webFailClosed) {
        expect(calls[0]?.body).toMatchObject({ executionMode: "local-only", cloudAuthorized: false });
        expect(calls[0]?.body).not.toHaveProperty("cloudEndpoint");
      }
    }
  });

  it("cannot override preset A with a cloud request", async () => {
    const { executor, calls } = setup(createDefaultPolicyForPreset("local-only"));
    const result = await executor.execute({ ...text, executionMode: "cloud-only" });
    expect(result.ok).toBe(false);
    if (kind === "web") {
      // B-06 fail-closed: unconsented cloud-only request is blocked without silent fallback or egress
      expect(calls).toHaveLength(0);
    } else {
      expect(calls.map(c => c.url)).toEqual([gateway]);
      expect(calls[0]?.body.executionMode).toBe("local-only");
    }
  });

  it("blocks fallback on budget exhaustion or global denial", async () => {
    for (const block of ["budget", "global"]) {
      const p = createDefaultPolicyForPreset("hybrid-cn");
      if (block === "budget") p.budget.usedTokens = p.budget.limitTokens = 1;
      else p.fallbackRules.onLocalUnavailable = "fail";
      const { executor, calls } = setup(p);
      await executor.execute({ ...text, executionMode: "hybrid-ai" });
      expect(calls.map(c => c.url)).toEqual([gateway]);
      expect(calls[0]?.body.executionMode).toBe("local-only");
    }
  });

  it("enforces zero silent cloud fallback even when cloudAuthorized is true and keeps local gateway local-only", async () => {
    for (const cloudAuthorized of [false, true]) {
      const { executor, calls } = setup();
      const res = await executor.execute({ ...text, cloudAuthorized });
      expect(res.ok).toBe(false);
      expect(calls.map(c => c.url)).toEqual([gateway]);
      expect(calls[0]?.body).toMatchObject({ executionMode: "local-only", cloudAuthorized: false });
      expect(calls[0]?.body).not.toHaveProperty("cloudEndpoint");
    }
  });

  it("blocks silent cloud fallback when a gateway is absent even if cloudAuthorized is present", async () => {
    for (const cloudAuthorized of [false, true]) {
      const { executor, calls } = setup(undefined, false);
      const res = await executor.execute({ ...text, cloudAuthorized });
      expect(res.ok).toBe(false);
      expect(calls).toHaveLength(0);
    }
  });

  it("does not transfer an implicit endpoint grant to a new destination", async () => {
    const policy = createDefaultPolicyForPreset("hybrid-cn");
    policy.fallbackRules.requireCloudAuthorization = false;
    const { executor, calls } = setup(policy, false);
    await executor.execute({ capability: "text.generate", cloudEndpoint: "https://other.invalid" });
    expect(calls).toHaveLength(0);
  });

  it("does not retry after the policy changes while waiting for the gateway", async () => {
    const { executor, calls } = setup();
    const pending = executor.execute(text);
    executor.setPolicy(createDefaultPolicyForPreset("local-only"));
    await pending;
    expect(calls.map(c => c.url)).toEqual([gateway]);
  });

  it("protects nested attachments even before policy sync and on transport failure", async () => {
    const { executor, calls } = setup(undefined, true, new Error("ECONNREFUSED"));
    executor.setPolicy(undefined);
    await executor.execute({ ...text, executionMode: "hybrid-ai", input: { attachments: ["note"] } });
    expect(calls.map(c => c.url)).toEqual([gateway]);
    expect(calls[0]?.body).toMatchObject({ executionMode: "local-only", cloudAuthorized: false });
  });

  it("never silently routes reasoning slot to cloud without explicit cloudSelection, and routes once with explicit consent", async () => {
    const { executor, calls } = setup();
    await executor.execute({ ...text, slotId: "chat.reasoning" });
    expect(calls.map(c => c.url)).toEqual([gateway]);
    expect(calls[0]?.body).toMatchObject({ executionMode: "local-only", cloudAuthorized: false });

    const consented = setup();
    const res = await consented.executor.execute({
      ...text,
      slotId: "chat.reasoning",
      cloudSelection: {
        selectionMode: "explicit-user",
        requestedCloudModelId: "qwen4-max",
        requestedCloudProvider: "dashscope",
        requestedCloudEndpoint: cloud,
        actorUserId: "u-egress-01",
        authorizationBinding: {
          userId: "u-egress-01",
          modelId: "qwen4-max",
          provider: "dashscope",
          endpoint: cloud,
        },
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
      },
    });
    expect(res.ok).toBe(true);
    expect(consented.calls.map(c => c.url)).toEqual([remote]);
  });

  it("rejects an unauthorized cloud slot without a usable local fallback", async () => {
    const { executor, calls } = setup(undefined, false);
    const result = await executor.execute({ capability: "document.ocr" });
    expect(calls).toHaveLength(0);
    expect(result.errorCode).toBe("SILENT_FALLBACK_FORBIDDEN");
  });

  it("does not convert an unapproved private override into a cloud fallback", async () => {
    const { executor, calls } = setup();
    const result = await executor.execute({ ...text, executionMode: "private-ai", cloudEndpoint: "https://other.invalid" });
    expect(result.ok).toBe(false);
    if (kind === "web") {
      // B-06 fail-closed: unapproved private-ai override is blocked with zero egress
      expect(calls).toHaveLength(0);
    } else {
      expect(calls.map(c => c.url)).toEqual([gateway]);
      expect(calls[0]?.body.executionMode).toBe("local-only");
    }
  });

  it("does not replay a successful native adapter response", async () => {
    const { executor, calls } = setup(undefined, true, { ok: true, output: { text: "local" },
      provenance: { timestamp: "1", executionMode: "local-only", actualTarget: "local",
        modelId: "asr", modelVersion: "1", backend: "onnx", cloudAuthorized: false,
        fallbackTriggered: false, simulated: false, endpoint: local } });
    const result = await executor.execute({ ...text, capability: "audio.transcribe" });
    expect(calls.map(c => c.url)).toEqual([gateway]);
    expect(result.output?.text).toBe("local");
  });

  it("does not label simulated native output as a real result or retry it", async () => {
    const { executor, calls } = setup(undefined, true, { ok: true, output: { text: "demo" },
      provenance: { timestamp: "1", executionMode: "local-only", actualTarget: "local",
        modelId: "asr", modelVersion: "1", backend: "onnx", cloudAuthorized: false,
        fallbackTriggered: false, simulated: true, endpoint: local } });
    const result = await executor.execute(text);
    expect(calls.map(c => c.url)).toEqual([gateway]);
    expect(result.ok).toBe(false);
  });

  it("does not retry denials or invalid responses as cloud requests", async () => {
    for (const reply of [new Response("", { status: 403 }), new Response("invalid"), new Error("aborted"),
      { capability: "other", ok: false, errorCode: "LOCAL_RUNTIME_UNAVAILABLE" },
      { ok: false, errorCode: "PRIVACY_LOCK_CLOUD_BLOCKED" }]) {
      const { calls, executor } = setup(undefined, true, reply);
      const result = await executor.execute(text);
      expect(calls.map(c => c.url)).toEqual([gateway]);
      expect(result.ok).toBe(false);
    }
  });
});

it("intersects the Rust manifest with the live Ollama inventory, including stopped and missing models", async () => {
  for (const [running, models, expected] of [
    [true, ["qwen3.5:4b"], "qwen3.5:4b"],
    [false, ["qwen3.5:4b"], null],
    [true, ["qwen3-embedding:0.6b", "qwen3.5:4b-other"], null],
    [true, [], null],
  ] as const) {
    const urls: string[] = [];
    const probe = await probeLocalRuntimeCapabilities({ baseUrl: local, fetchImpl: async url => {
      urls.push(String(url));
      return Response.json(urls.length === 1 ? { ok: true, catalog } : { ok: true, ollama_running: running, models });
    } });
    expect(urls).toEqual([local + "/v1/capabilities/catalog", local + "/_core/models/status"]);
    expect(probe.readyTextModelId).toBe(expected);
    expect(probe.availableCapabilities.includes("text.generate")).toBe(Boolean(expected));
    expect(probe.availableCapabilities).not.toContain("document.ocr");
    expect(probe.availableCapabilities.includes("embedding.encode")).toBe(
      running && models.some(model => model === "qwen3-embedding:0.6b"),
    );
  }
});

it("does not infer a ready model from a missing id, a failed catalog or a failed status request", async () => {
  for (const payload of [
    { capabilities: [{ id: "text.generate", available: true }] },
    { ok: false, capabilities: [{ id: "text.generate", available: true, models: ["example"] }] },
    { ok: true, catalog },
  ]) {
    const probe = await probeLocalRuntimeCapabilities({ fetchImpl: async url =>
      String(url).endsWith("/status") ? new Response("", { status: 503 }) : Response.json(payload) });
    expect(probe.readyTextModelId).toBeNull();
    expect(probe.availableCapabilities).toEqual([]);
  }
});

it("default UnifiedRuntimeExecutor blocks unconsented Preset B/C/D silent cloud fallback and unconfigured BYOK endpoint", async () => {
  for (const preset of ["hybrid-cn", "hybrid-flagship", "custom"] as const) {
    const policy = createDefaultPolicyForPreset(preset);
    policy.fallbackRules.onLocalUnavailable = "fallback-cloud";
    policy.fallbackRules.requireCloudAuthorization = false;
    policy.byok.enabled = true;
    policy.byok.endpoint = cloud;
    policy.byok.apiKeyConfigured = false;

    const remoteCalls: string[] = [];
    const fetchImpl: typeof fetch = async (url) => {
      const target = String(url);
      if (target === gateway) throw new Error("ECONNREFUSED");
      remoteCalls.push(target);
      return Response.json({ choices: [{ message: { content: "forbidden" } }] });
    };

    for (const clientKind of ["browser", "desktop"] as const) {
      const defaultExec = new UnifiedRuntimeExecutor({
        clientKind,
        localGatewayUrl: clientKind === "desktop" ? local : undefined,
        cloudEndpoint: cloud,
        policy: policy as never,
        fetchImpl,
      });
      const unconsented = await defaultExec.execute({
        capability: "text.generate",
        executionMode: "hybrid-ai",
        cloudAuthorized: true,
        input: { prompt: "must not silently egress" },
      });
      expect(unconsented.ok).toBe(false);
      expect(unconsented.errorCode).toBe("SILENT_FALLBACK_FORBIDDEN");

      const unverifiedByok = await defaultExec.execute({
        capability: "chat.reasoning",
        cloudAuthorized: false,
        input: { prompt: "must reject unconfigured BYOK key" },
        cloudSelection: {
          selectionMode: "explicit-user",
          requestedCloudModelId: "qwen4-max",
          requestedCloudProvider: "dashscope",
          requestedCloudEndpoint: cloud,
          actorUserId: "u-b02",
          authorizationBinding: {
            userId: "u-b02",
            modelId: "qwen4-max",
            provider: "dashscope",
            endpoint: cloud,
          },
          explicitUserCloudConsent: true,
          hasLocalAttachment: false,
          isSensitiveDoc: false,
        },
      });
      expect(unverifiedByok.ok).toBe(false);
      expect(unverifiedByok.errorCode).toBe("CLOUD_AUTH_REQUIRED");
    }
    expect(remoteCalls).toHaveLength(0);
  }
});
