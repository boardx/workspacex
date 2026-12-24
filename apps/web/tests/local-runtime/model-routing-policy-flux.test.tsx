import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelRoutingPolicyPanel } from "../../components/shell/model-routing-policy-panel";
import { createDefaultPolicyForPreset } from "../../lib/model-routing-policy";

const installRoute = "/desktop/_core/models/runtime/sd-cli/install";

function showModelManager(
  flux: { installed: boolean; runtimeReady?: boolean; runtime_ready?: boolean },
  install: () => Response,
  status: Record<string, unknown> = {},
) {
  const writes: string[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method && init.method !== "GET") writes.push(`${init.method} ${url}`);
    if (url === "/desktop/v1/runtime/policy") {
      return Response.json({ ok: true, policy: createDefaultPolicyForPreset("hybrid-cn") });
    }
    if (url === "/desktop/_core/models/status") {
      return Response.json({
        ok: true, ollama_running: true,
        catalog: [{ id: "flux2-klein-4b", ...flux }],
        ...status,
      });
    }
    if (url === "/desktop/_core/models/pull/status") {
      return Response.json({ pulls: { "flux2-klein-4b": { model: "flux2-klein-4b", status: "completed" } } });
    }
    if (url === installRoute && init?.method === "POST") return install();
    throw new Error(`Unexpected request to ${url}`);
  }));
  render(<ModelRoutingPolicyPanel initialTab="models" baseUrl="/desktop/" />);
  return { writes, card: within(screen.getByTestId("catalog-model-flux2-klein-4b")) };
}

describe("FLUX.2 local drawing runtime", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("requires explicit installation and a fresh runtime check without changing the cloud preset", async () => {
    const flux = { installed: true, runtimeReady: false };
    const { card, writes } = showModelManager(flux, () => {
      flux.runtimeReady = true;
      return Response.json({ ok: true, runtimeReady: true });
    });
    const button = await card.findByRole("button", { name: "安装绘图运行时" });
    expect(writes).toEqual([]);
    expect(card.queryByText("已就绪")).toBeNull();
    expect(card.queryByText("设为默认")).toBeNull();
    expect(card.getByText("删除")).toBeEnabled();
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(await card.findByText("已就绪")).toBeVisible();
    expect(card.getByText("设为默认")).toBeEnabled();
    expect(writes).toEqual([`POST ${installRoute}`]);
    fireEvent.click(screen.getByTestId("policy-tab-routing"));
    expect(screen.getByTestId("policy-preset-hybrid-cn")).toHaveAttribute("aria-pressed", "true");
  });

  it("offers retry after a failed install without treating downloaded weights as usable", async () => {
    const { card } = showModelManager({ installed: true, runtime_ready: false }, () =>
      Response.json({ ok: false, error: "sd-cli missing" }, { status: 502 }));
    const button = await card.findByRole("button", { name: "安装绘图运行时" });
    fireEvent.click(button);
    expect(await screen.findByText(/sd-cli missing/)).toBeVisible();
    expect(button).toBeEnabled();
    expect(card.queryByText("已就绪")).toBeNull();
  });

  it("blocks installs in isolated preview even when the top-level status reports missing sd-cli", async () => {
    const { card, writes } = showModelManager({ installed: true }, () => Response.error(),
      { isolated_mode: true, sd_cli_ready: false });
    expect(await card.findByText(/隔离预览/)).toBeVisible();
    expect(card.queryByText("安装绘图运行时")).toBeNull();
    expect(card.queryByText("已就绪")).toBeNull();
    expect(writes).toEqual([]);
  });

  it("requires the weights even when sd-cli is ready and an old download says completed", async () => {
    const { card, writes } = showModelManager({ installed: false }, () => Response.error(), { sdCliReady: true });
    await waitFor(() => expect(card.getByText(/绘图运行时已就绪/)).toBeVisible());
    expect(card.getByText("下载（断点续传）")).toBeEnabled();
    expect(card.queryByText("已就绪")).toBeNull();
    expect(writes).toEqual([]);
  });
});
