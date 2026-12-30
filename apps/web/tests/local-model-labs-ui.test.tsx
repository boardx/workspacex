import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LocalModelLabDetailPage from "../app/model-labs/[modelId]/page";
import LocalModelsHubPage from "../app/model-labs/page";
import { ModelRoutingPolicyPanel } from "../components/shell/model-routing-policy-panel";
import { LOCAL_MODEL_LAB_SPECS } from "../lib/local-model-lab-specs";
import { createDefaultPolicyForPreset } from "../lib/model-routing-policy";

const route = vi.hoisted(() => ({ modelId: "qwen3.5-4b" }));
vi.mock("next/navigation", () => ({ useParams: () => route }));

function response(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

describe("Local model labs", () => {
  beforeEach(() => {
    route.modelId = "qwen3.5-4b";
    document.documentElement.dataset.edition = "local";
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  });

  afterEach(() => {
    delete document.documentElement.dataset.edition;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("links the current desktop catalog and hub to the same model detail routes", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/policy")) return response({ ok: true, policy: createDefaultPolicyForPreset("local-only") });
      return response({ ok: true, models: [], pulls: {}, ollama_running: true });
    }));
    render(<ModelRoutingPolicyPanel initialTab="models" />);
    render(<LocalModelsHubPage />);
    await screen.findByTestId("catalog-lab-link-qwen3-5-4b");
    for (const { id, slug } of LOCAL_MODEL_LAB_SPECS) {
      const suffix = id.replace(/[^a-z0-9]+/g, "-");
      const href = `/model-labs/${slug}`;
      expect(screen.getByTestId(`catalog-lab-link-${suffix}`).getAttribute("href")).toBe(href);
      expect(screen.getByTestId(`model-lab-card-${slug}`).getAttribute("href")).toBe(href);
    }
  });

  it("renders the showcase but never sends prompts or download requests from cloud web", () => {
    document.documentElement.dataset.edition = "cloud";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<LocalModelLabDetailPage />);
    expect(screen.getByTestId("model-showcase-video")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /下载 Qwen/ })).toBeNull();
    const run = screen.getByTestId("run-model-lab-test-btn");
    expect(run.hasAttribute("disabled")).toBe(true);
    fireEvent.click(run);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not default a broken route to a different model", () => {
    route.modelId = "%";
    render(<LocalModelLabDetailPage />);
    expect(screen.getByText("返回模型列表").getAttribute("href")).toBe("/model-labs");
    expect(screen.queryByTestId("model-interactive-playground")).toBeNull();
  });

  it("keeps failed downloads retryable and does not show a false success", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith("/pull") ? response({ ok: false, error: "下载被拒绝" }) : response({ ok: true, models: [] })
    ));
    render(<LocalModelLabDetailPage />);
    const download = await screen.findByRole("button", { name: /下载 Qwen/ });
    fireEvent.click(download);
    await screen.findByText("下载被拒绝");
    expect(download.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByText("本机已安装")).toBeNull();
  });

  it("invokes a real model endpoint with local-only routing and shows its output", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith("/status")
        ? response({ ok: true, installed: ["qwen3.5:4b"] })
        : response({ ok: true, output: { text: "本地回答" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<LocalModelLabDetailPage />);
    const run = screen.getByTestId("run-model-lab-test-btn");
    await waitFor(() => expect(run.hasAttribute("disabled")).toBe(false));
    fireEvent.click(run);
    await screen.findByText("本地回答");
    const call = fetchMock.mock.calls.find(([url]) => url === "/v1/capabilities/invoke");
    expect(call?.[1]?.headers).not.toHaveProperty("x-workspacex-local-trial");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      capability: "text.generate",
      preferredModelId: "qwen3.5:4b",
      executionMode: "local-only",
      cloudAuthorized: false,
    });
  });

  it("keeps the regular speech lab compatible with the playback cache", async () => {
    const tts = LOCAL_MODEL_LAB_SPECS.find(spec => spec.visualKind === "tts")!;
    route.modelId = tts.slug;
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith("/status")
        ? response({ ok: true, installed: [tts.id] })
        : response({ ok: true, audioBase64: "YQ==" })
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<LocalModelLabDetailPage />);
    const run = screen.getByTestId("run-model-lab-test-btn");
    await waitFor(() => expect(run.hasAttribute("disabled")).toBe(false));
    fireEvent.click(run);
    await screen.findByTestId("model-lab-output");
    const init = fetchMock.mock.calls.find(([url]) => url === "/_core/audio/tts")?.[1];
    expect(init?.headers).not.toHaveProperty("x-workspacex-local-trial");
    expect(JSON.parse(String(init?.body))).not.toHaveProperty("trial");
  });
});
