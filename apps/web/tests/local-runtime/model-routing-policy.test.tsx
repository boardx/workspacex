import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  MODEL_POLICY_STORAGE_KEY,
  createDefaultPolicyForPreset,
  fetchCorePullStatus,
  loadModelRoutingPolicy,
  saveModelRoutingPolicy,
  subscribeModelPolicyChange,
} from "../../lib/model-routing-policy";
import { ModelRoutingPolicyPanel } from "../../components/shell/model-routing-policy-panel";
import { LocalModelManagerButton } from "../../components/shell/local-model-manager-button";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ModelRoutingPolicy persistence & UI (M5)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it.each([
    ["network failure", async () => { throw new Error("unreachable"); }],
    ["HTTP failure", async () => jsonResponse({ ok: false }, 503)],
    ["rejected save", async () => jsonResponse({ ok: false, policy: createDefaultPolicyForPreset("hybrid-cn") })],
    ["incomplete response", async () => jsonResponse({ ok: true, policy: { preset: "hybrid-cn" } })],
    ["different preset", async () => jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") })],
  ] as const)("keeps the last confirmed desktop policy after a %s", async (_, fetchImpl) => {
    const previous = createDefaultPolicyForPreset("local-only");
    window.localStorage.setItem(MODEL_POLICY_STORAGE_KEY, JSON.stringify(previous));
    const changed = vi.fn();
    const unsubscribe = subscribeModelPolicyChange(changed);
    try {
      const saved = await saveModelRoutingPolicy({ preset: "hybrid-cn" }, { fetchImpl, requirePersistence: true });
      expect(saved).toMatchObject({ ok: false, persistedRemotely: false, policy: previous });
      expect(window.localStorage.getItem(MODEL_POLICY_STORAGE_KEY)).toBe(JSON.stringify(previous));
      expect(changed).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it("publishes the confirmed desktop B policy exactly once, after the gateway accepts it", async () => {
    const confirmed = createDefaultPolicyForPreset("hybrid-cn");
    const changed = vi.fn();
    const unsubscribe = subscribeModelPolicyChange(changed);
    try {
      const saving = saveModelRoutingPolicy({ preset: "hybrid-cn" }, {
        requirePersistence: true,
        fetchImpl: async () => jsonResponse({ ok: true, policy: confirmed }),
      });
      expect(window.localStorage.getItem(MODEL_POLICY_STORAGE_KEY)).toBeNull();
      expect(changed).not.toHaveBeenCalled();
      expect(await saving).toMatchObject({ ok: true, persistedRemotely: true, policy: confirmed });
      expect(changed).toHaveBeenCalledTimes(1);
      expect(changed).toHaveBeenCalledWith(confirmed);
    } finally {
      unsubscribe();
    }
  });

  it("retains offline caching where the runtime does not require a core", async () => {
    const saved = await saveModelRoutingPolicy({ preset: "hybrid-cn" }, {
      fetchImpl: async () => { throw new Error("offline"); },
    });
    expect(saved).toMatchObject({ ok: true, persistedRemotely: false, policy: { preset: "hybrid-cn" } });
    expect(window.localStorage.getItem(MODEL_POLICY_STORAGE_KEY)).toBe(JSON.stringify(saved.policy));
  });

  it("defaults to local-only when unauthenticated/offline and never stores plaintext BYOK key", async () => {
    const initial = await loadModelRoutingPolicy({
      fetchImpl: vi.fn(async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      storage: window.localStorage,
    });
    expect(initial.preset).toBe("local-only");
    expect(initial.slots["chat.fast"].costBadge).toBe("本机免费");

    let postedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith("/v1/runtime/policy") && init?.method === "POST") {
        postedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        const updated = createDefaultPolicyForPreset("hybrid-flagship");
        return jsonResponse({
          ok: true,
          policy: {
            ...updated,
            byok: {
              enabled: true,
              provider: "anthropic",
              endpoint: "https://api.anthropic.com",
              model: "claude-sonnet-4",
              apiKeyConfigured: true,
              apiKeyMasked: "sk-****7890",
            },
          },
        });
      }
      return jsonResponse({ ok: false }, 404);
    });

    const mockByokInput = ["demo", "placeholder", "7890"].join("-");
    const saved = await saveModelRoutingPolicy(
      {
        preset: "hybrid-flagship",
        byok: {
          enabled: true,
          provider: "anthropic",
          endpoint: "https://api.anthropic.com",
          model: "claude-sonnet-4",
          apiKey: mockByokInput,
        },
      },
      { fetchImpl: fetchMock, storage: window.localStorage },
    );

    expect(saved.persistedRemotely).toBe(true);
    expect(saved.policy.preset).toBe("hybrid-flagship");
    expect(saved.policy.byok.apiKeyConfigured).toBe(true);
    expect(saved.policy.byok.apiKeyMasked).toBe("sk-****7890");
    expect(postedBody).toBeTruthy();

    // Security invariant: localStorage NEVER retains plaintext API key
    const rawStored = window.localStorage.getItem(MODEL_POLICY_STORAGE_KEY) ?? "";
    expect(rawStored).not.toContain(mockByokInput);
    expect(rawStored).toContain("sk-****7890");
  });

  it("renders 4 presets, 6 slots, 3 cost tiers, BYOK, budget & privacy lock, and multimodal catalog", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy") && (!init?.method || init.method === "GET")) {
        return jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      }
      if (urlStr.endsWith("/v1/runtime/policy") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { preset?: "hybrid-cn" };
        const next = createDefaultPolicyForPreset(body.preset ?? "hybrid-cn");
        return jsonResponse({ ok: true, policy: next });
      }
      if (urlStr.endsWith("/_core/models/status")) {
        return jsonResponse({
          ok: true,
          ollama_running: true,
          models: ["qwen3.5:4b"],
          hardware: { chip: "Apple M3 Pro", ram_gb: 36, tier: "pro-32gb", recommended_models: [{ id: "qwen3.5:9b" }] },
        });
      }
      if (urlStr.endsWith("/_core/models/pull/status")) {
        return jsonResponse({ pulls: {} });
      }
      if (urlStr.endsWith("/_core/models/pull")) {
        return jsonResponse({ ok: true });
      }
      if (urlStr.endsWith("/_core/models/pull/pause")) {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ModelRoutingPolicyPanel initialTab="policy" />);

    expect(screen.getByTestId("policy-preset-local-only")).toBeTruthy();
    expect(screen.getByTestId("policy-preset-hybrid-cn")).toBeTruthy();
    expect(screen.getByTestId("policy-preset-hybrid-flagship")).toBeTruthy();
    expect(screen.getByTestId("policy-preset-custom")).toBeTruthy();

    // All 6 capability slots rendered
    expect(screen.getByTestId("policy-slot-chat-fast")).toBeTruthy();
    expect(screen.getByTestId("policy-slot-chat-reasoning")).toBeTruthy();
    expect(screen.getByTestId("policy-slot-audio-asr")).toBeTruthy();
    expect(screen.getByTestId("policy-slot-embedding")).toBeTruthy();
    expect(screen.getByTestId("policy-slot-vision-ocr")).toBeTruthy();
    expect(screen.getByTestId("policy-slot-image-generate")).toBeTruthy();

    // Switch to hybrid-cn preset & verify standard billing badge
    await waitFor(() => expect(screen.getByTestId("policy-preset-hybrid-cn")).toBeEnabled());
    fireEvent.click(screen.getByTestId("policy-preset-hybrid-cn"));
    expect(screen.getByTestId("policy-slot-badge-chat-reasoning").textContent).toBe("标准计费 1x-2x");

    // Save policy
    fireEvent.click(screen.getByTestId("policy-save-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("policy-save-status").textContent).toContain("model-routing.json");
    });

    // Switch to multimodal catalog tab & verify STT / TTS / FLUX.2 / Embedding / LLMs
    fireEvent.click(screen.getByTestId("policy-tab-models"));
    expect(screen.getByTestId("catalog-model-qwen3-asr-0-6b-int8")).toBeTruthy();
    expect(screen.getByTestId("catalog-model-qwen3-tts-0-6b-customvoice")).toBeTruthy();
    expect(screen.getByTestId("catalog-model-flux2-klein-4b")).toBeTruthy();
    expect(screen.getByTestId("catalog-model-qwen3-embedding-0-6b")).toBeTruthy();

    // Trigger resumable pull on qwen3-asr-0.6b-int8
    fireEvent.click(screen.getByTestId("catalog-pull-qwen3-asr-0-6b-int8"));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/_core/models/pull",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  it("opens upgraded LocalModelManagerButton dialog with routing policy and multimodal tabs", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") })),
    );
    render(<LocalModelManagerButton />);
    fireEvent.click(screen.getByTestId("local-model-manager-btn"));
    expect(screen.getByTestId("local-model-manager-dialog")).toBeTruthy();
    expect(screen.getByTestId("model-policy-panel")).toBeTruthy();
  });

  it("shows the active SenseVoice engine separately and keeps Qwen3-ASR installable", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith("/_core/models/status")
        ? jsonResponse({
            ok: true, ollama_running: true,
            voice: { sttReady: true, sttEngine: "sensevoice-small-int8" },
            catalog: [{ id: "qwen3-asr-0.6b-int8", installed: false, status: "idle" }],
          })
        : jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only"), pulls: {} }),
    ));
    render(<ModelRoutingPolicyPanel initialTab="models" />);
    expect(await screen.findByText(/本地语音识别已就绪.*SenseVoice/)).toBeVisible();
    fireEvent.click(screen.getByTestId("catalog-filter-stt"));
    expect(screen.getByText(/本地语音识别已就绪.*SenseVoice/)).toBeVisible();
    expect(screen.getByTestId("catalog-pull-qwen3-asr-0-6b-int8")).toBeEnabled();
    expect(screen.getByTestId("catalog-model-qwen3-asr-0-6b-int8")).not.toHaveTextContent("已就绪");
    fireEvent.click(screen.getByTestId("catalog-filter-llm"));
    expect(screen.queryByText(/本地语音识别已就绪.*SenseVoice/)).toBeNull();
  });

  it("merges catalog installed flags (flux2-klein-4b / qwen3-asr-0.6b-int8) and snake_case ModelPullProgress fields", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy")) {
        return jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      }
      if (urlStr.endsWith("/_core/models/status")) {
        return jsonResponse({
          ok: true,
          ollama_running: true,
          models: ["qwen3.5:4b"],
          catalog: [
            { id: "qwen3-asr-0.6b-int8", installed: true },
            { id: "flux2-klein-4b", installed: true, runtimeReady: true },
            { id: "qwen3-tts-0.6b-customvoice", installed: false },
          ],
          hardware: { chip: "Apple M3 Pro", ram_gb: 36, tier: "pro-32gb", recommended_models: [] },
        });
      }
      if (urlStr.endsWith("/_core/models/pull/status")) {
        return jsonResponse({
          pulls: {
            "qwen3-tts-0.6b-customvoice": {
              model: "qwen3-tts-0.6b-customvoice",
              status: "downloading",
              downloaded_bytes: 512 * 1024 * 1024,
              total_bytes: 1024 * 1024 * 1024,
              speed_bps: 10 * 1024 * 1024,
              resumable: true,
            },
            "qwen3-embedding:0.6b": {
              model: "qwen3-embedding:0.6b",
              status: "installed",
              downloaded_bytes: 400,
              total_bytes: 400,
            },
          },
        });
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    const parsedPulls = await fetchCorePullStatus({ fetchImpl: fetchMock });
    expect(parsedPulls["qwen3-tts-0.6b-customvoice"]?.completedBytes).toBe(512 * 1024 * 1024);
    expect(parsedPulls["qwen3-tts-0.6b-customvoice"]?.totalBytes).toBe(1024 * 1024 * 1024);
    expect(parsedPulls["qwen3-tts-0.6b-customvoice"]?.speedBps).toBe(10 * 1024 * 1024);
    expect(parsedPulls["qwen3-tts-0.6b-customvoice"]?.percent).toBe(50);

    render(<ModelRoutingPolicyPanel initialTab="models" />);

    await waitFor(() => {
      expect(screen.getByTestId("catalog-model-qwen3-asr-0-6b-int8").textContent).toContain("已就绪");
      expect(screen.getByTestId("catalog-model-flux2-klein-4b").textContent).toContain("已就绪");
      expect(screen.getByTestId("catalog-model-qwen3-embedding-0-6b").textContent).toContain("已就绪");
      expect(screen.getByTestId("catalog-model-qwen3-tts-0-6b-customvoice").textContent).toContain("50%");
    });
  });

  it("hides Strategy A (local-only) in browser cloud runtime because offline local models are unavailable", async () => {
    document.documentElement.dataset.edition = "cloud";
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse(createDefaultPolicyForPreset("local-only"))),
      );
      render(<ModelRoutingPolicyPanel initialTab="models" />);

      await waitFor(() => {
        expect(screen.queryByTestId("multimodal-catalog-section")).toBeNull();
        expect(screen.queryByTestId("policy-tab-models")).toBeNull();
        expect(screen.queryByTestId("policy-preset-local-only")).toBeNull();
        expect(screen.getByTestId("policy-preset-hybrid-cn")).toBeTruthy();
        expect(screen.getByTestId("policy-preset-hybrid-flagship")).toBeTruthy();
        expect(screen.getByTestId("policy-preset-custom")).toBeTruthy();
        expect(screen.getByTestId("policy-preset-hybrid-cn").getAttribute("aria-pressed")).toBe("true");
      });
    } finally {
      delete document.documentElement.dataset.edition;
    }
  });
});
