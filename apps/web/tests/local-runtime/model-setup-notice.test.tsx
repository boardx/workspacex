import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EditionBanner } from "@/components/shell/edition-banner";
import { EditionProvider } from "@/lib/edition";
import { createDefaultPolicyForPreset, writeCachedModelRoutingPolicy } from "@/lib/model-routing-policy";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const banner = <EditionProvider edition="local"><EditionBanner /></EditionProvider>;
const imageId = "flux2-klein-4b";

it.each(["local-only", "hybrid-cn"] as const)("lists incomplete local models at startup in %s without writing or downloading", async preset => {
  const policy = createDefaultPolicyForPreset(preset);
  writeCachedModelRoutingPolicy(policy);
  const writes: unknown[] = [];
  let phase = "paused";
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
    const pulls = { [imageId]: { model: imageId, status: phase, percent: 39 } };
    if (init?.method === "POST") {
      writes.push({ url, body: JSON.parse(String(init.body)) });
      phase = "downloading";
      return Response.json({ ok: true });
    }
    if (url === "/v1/runtime/policy") return Response.json({ ok: true, policy });
    if (url === "/_core/models/pull/status") return Response.json({ ok: true, pulls });
    if (url === "/_core/models/status") {
      return Response.json({
        ok: true, ollama_running: true, pulls, sdCliReady: true,
        catalog: [
          { id: "qwen3.5:4b", installed: true },
          { id: "u2netp", installed: false, status: "idle" },
          { id: imageId, installed: false, status: phase },
        ],
      });
    }
    return Response.error();
  }));
  render(banner);
  const notice = await screen.findByTestId("model-setup-notice");
  expect(notice).toHaveTextContent(/FLUX.*39%.*已暂停/);
  expect(notice).not.toHaveTextContent(/Qwen|NetP/);
  expect(writes).toEqual([]);
  fireEvent.click(within(notice).getByRole("button", { name: "安装与下载进度" }));
  const manager = within(await screen.findByTestId("local-model-manager-dialog"));
  const resume = await manager.findByTestId("catalog-resume-flux2-klein-4b");
  expect(manager.getAllByTestId(/^catalog-model-/)[0]).toHaveAttribute("data-testid", "catalog-model-flux2-klein-4b");
  expect(writes).toEqual([]);
  fireEvent.click(resume);
  expect(await manager.findByTestId("catalog-pause-flux2-klein-4b")).toBeVisible();
  expect(writes).toEqual([{ url: "/_core/models/pull", body: { model: imageId, resumable: true } }]);
  fireEvent.click(manager.getByRole("button", { name: "关闭模型管理" }));
  await waitFor(() => expect(notice).not.toHaveTextContent("已暂停"));
  fireEvent.click(within(notice).getByRole("button", { name: "本次启动不再提醒" }));
  expect(screen.queryByTestId("model-setup-notice")).toBeNull();
});

it("shows missing files and a separate runtime deficit, then clears after the models are ready", async () => {
  let ready = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async url => url === "/_core/models/status"
    ? Response.json({
        ok: true, ollama_running: true, catalog: [
          { id: "qwen3.5:4b", installed: ready },
          { id: imageId, installed: true, runtimeReady: ready },
        ],
      })
    : Response.error()));
  render(banner);
  expect(await screen.findByTestId("model-setup-notice")).toHaveTextContent(/Qwen.*FLUX.*缺少绘图运行时/);
  ready = true;
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(screen.queryByTestId("model-setup-notice")).toBeNull());
});

it("does not probe the local model service on cloud pages", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<EditionProvider edition="cloud"><EditionBanner /></EditionProvider>);
  expect(fetch).not.toHaveBeenCalled();
});
