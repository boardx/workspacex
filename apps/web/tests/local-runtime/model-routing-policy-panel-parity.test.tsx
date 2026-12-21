import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createDefaultPolicyForPreset } from "../../lib/model-routing-policy";
import { ModelRoutingPolicyPanel } from "../../components/shell/model-routing-policy-panel";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ModelRoutingPolicyPanel desktop-web parity", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("preserves chosen cloud/private slot target and transitions preset from local-only to custom", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy")) {
        return jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      }
      if (urlStr.endsWith("/_core/models/status")) {
        return jsonResponse({ ok: true, ollama_running: true, models: [] });
      }
      if (urlStr.endsWith("/_core/models/pull/status")) {
        return jsonResponse({ pulls: {} });
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ModelRoutingPolicyPanel initialTab="policy" />);

    await waitFor(() => {
      expect(screen.getByTestId("policy-preset-local-only")).toBeEnabled();
      expect(screen.getByTestId("policy-preset-local-only").getAttribute("aria-pressed")).toBe("true");
    });

    const reasoningTarget = screen.getByTestId("policy-slot-target-chat-reasoning") as HTMLSelectElement;
    expect(reasoningTarget.disabled).toBe(false);
    expect(reasoningTarget.value).toBe("local");

    fireEvent.change(reasoningTarget, { target: { value: "cloud" } });

    expect(reasoningTarget.value).toBe("cloud");
    expect(screen.getByTestId("policy-preset-custom").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("policy-slot-badge-chat-reasoning").textContent).toBe("标准计费 1x-2x");

    // Untouched sibling slots remain on local
    const fastTarget = screen.getByTestId("policy-slot-target-chat-fast") as HTMLSelectElement;
    expect(fastTarget.value).toBe("local");

    // Reset back to local-only, then test switching a slot to private
    fireEvent.click(screen.getByTestId("policy-preset-local-only"));
    expect(fastTarget.value).toBe("local");

    fireEvent.change(fastTarget, { target: { value: "private" } });
    expect(fastTarget.value).toBe("private");
    expect(screen.getByTestId("policy-preset-custom").getAttribute("aria-pressed")).toBe("true");
  });

  it("renders Start Local Ollama button when ollama_running is false and invokes POST /_core/models/start-ollama", async () => {
    let ollamaRunning = false;
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy")) {
        return jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      }
      if (urlStr.endsWith("/_core/models/status")) {
        return jsonResponse({
          ok: true,
          ollama_running: ollamaRunning,
          models: ollamaRunning ? ["qwen3.5:4b"] : [],
          hardware: { chip: "Apple M3 Pro", ram_gb: 36, tier: "pro-32gb", recommended_models: [] },
        });
      }
      if (urlStr.endsWith("/_core/models/pull/status")) {
        return jsonResponse({ pulls: {} });
      }
      if (urlStr.endsWith("/_core/models/start-ollama") && init?.method === "POST") {
        ollamaRunning = true;
        return jsonResponse({ ok: true, ollama_running: true });
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ModelRoutingPolicyPanel initialTab="models" />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/_core/models/start-ollama",
        expect.objectContaining({ method: "POST" }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId("models-start-ollama-btn")).toBeNull();
    });
  });

  it("offers a model download with missing Ollama and clears the prompt once the pull starts the engine", async () => {
    let running = false;
    let downloading = false;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith("/_core/models/status")) return jsonResponse({ ok: true, ollama_running: running });
      if (String(url).endsWith("/_core/models/start-ollama")) {
        return jsonResponse({ ok: false, ollama_running: false, errorCode: "OLLAMA_NOT_INSTALLED", error: "请检查网络连接后重试" });
      }
      if (String(url).endsWith("/_core/models/pull")) downloading = true;
      if (downloading && String(url).endsWith("/_core/models/pull/status")) {
        return jsonResponse({ pulls: { "qwen3.5:4b": { status: running ? "installed" : "downloading" } } });
      }
      return jsonResponse({ ok: true, pulls: {} });
    }));
    render(<ModelRoutingPolicyPanel initialTab="models" />);
    expect(await screen.findByText(/ollama\.com\/download/)).toBeVisible();
    expect(screen.queryByText(/请检查网络连接后重试/)).toBeNull();
    expect(downloading).toBe(false);
    fireEvent.click(screen.getByTestId("catalog-pull-qwen3-5-4b"));
    await screen.findByTestId("catalog-pause-qwen3-5-4b");
    expect(downloading).toBe(true);
    running = true;
    await waitFor(() => expect(screen.queryByText(/ollama\.com\/download/)).toBeNull(), { timeout: 3500 });
  });

  it("displays an error notice when POST /_core/models/start-ollama is unreachable", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy")) {
        return jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      }
      if (urlStr.endsWith("/_core/models/status")) {
        return jsonResponse({ ok: true, ollama_running: false, models: [] });
      }
      if (urlStr.endsWith("/_core/models/pull/status")) {
        return jsonResponse({ pulls: {} });
      }
      if (urlStr.endsWith("/_core/models/start-ollama") && init?.method === "POST") {
        throw new Error("ECONNREFUSED");
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ModelRoutingPolicyPanel initialTab="models" />);

    const notice = await screen.findByTestId("catalog-notice");
    expect(notice.textContent).toContain("启动本地 Ollama 失败");
    expect(notice.textContent).toContain("ECONNREFUSED");
  });

  it("preserves v0.3.22 Dec 2026 SLOT_MODEL_SUGGESTIONS, inferCostTier flagship inference, BYOK placeholder, and 8-model category tabs", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy")) {
        return jsonResponse({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      }
      if (urlStr.endsWith("/_core/models/status")) {
        return jsonResponse({ ok: true, ollama_running: true, models: ["qwen3.5:4b"] });
      }
      if (urlStr.endsWith("/_core/models/pull/status")) {
        return jsonResponse({ pulls: {} });
      }
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ModelRoutingPolicyPanel initialTab="policy" />);

    await waitFor(() => {
      expect(screen.getByTestId("policy-preset-local-only").getAttribute("aria-pressed")).toBe("true");
    });

    // Verify Dec 2026 BYOK placeholder
    const byokModelInput = screen.getByTestId("byok-model-input") as HTMLInputElement;
    expect(byokModelInput.placeholder).toContain("claude-opus-5-5");
    expect(byokModelInput.placeholder).toContain("gpt-6.3-astra");
    expect(byokModelInput.placeholder).toContain("qwen4-max");

    // Switch reasoning slot to cloud and select gpt-6.3-astra -> inferCostTier maps to flagship
    const reasoningTarget = screen.getByTestId("policy-slot-target-chat-reasoning") as HTMLSelectElement;
    const reasoningModel = screen.getByTestId("policy-slot-model-chat-reasoning") as HTMLSelectElement;
    fireEvent.change(reasoningTarget, { target: { value: "cloud" } });
    fireEvent.change(reasoningModel, { target: { value: "gpt-6.3-astra" } });
    expect(reasoningModel.value).toBe("gpt-6.3-astra");
    expect(screen.getByTestId("policy-slot-badge-chat-reasoning").textContent).toBe("旗舰计费 8x-15x");

    // Switch to models tab and verify all 8 category filters and 8 catalog models
    fireEvent.click(screen.getByTestId("policy-tab-models"));
    expect(screen.getByTestId("catalog-filter-all").textContent).toContain("全部 8 个模型");
    expect(screen.getByTestId("catalog-filter-ocr")).toBeTruthy();
    expect(screen.getByTestId("catalog-filter-vision")).toBeTruthy();
    expect(screen.getByTestId("catalog-model-qwen3-asr-0-6b-int8")).toBeTruthy();
    expect(screen.getByTestId("catalog-model-qwen3-tts-0-6b-customvoice")).toBeTruthy();
    expect(screen.getByTestId("catalog-model-pp-ocrv5-mobile")).toBeTruthy();
  });
});
