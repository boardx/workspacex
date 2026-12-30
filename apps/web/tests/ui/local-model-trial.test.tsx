import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalMenu } from "@/components/shell/personal-menu";
import { EditionProvider } from "@/lib/edition";

vi.mock("next/navigation", () => ({ usePathname: () => "/chat" }));

const model = "qwen3.5:4b";
const embedding = "qwen3-embedding:0.6b";
const local = {
  actualTarget: "local", modelId: model, executionMode: "local-only",
  simulated: false, fallbackTriggered: false, cloudAuthorized: false,
};
const reply = (body: object) => new Response(JSON.stringify({ ok: true, ...body }));
function openMenu(edition: "cloud" | "local" = "local") {
  document.documentElement.dataset.edition = edition;
  render(<EditionProvider edition={edition}><PersonalMenu avatarInitial="X" /></EditionProvider>);
  fireEvent.pointerDown(screen.getByTestId("rail-profile-menu"), { button: 0 });
}
function openTrial() {
  openMenu();
  expect(screen.getByText("试运行功能")).toBeVisible();
  expect(screen.getByTestId("personal-menu-beta-projects")).toBeVisible();
  fireEvent.click(screen.getByRole("menuitem", { name: "本地模型试运行" }));
}
const run = () => screen.findByTestId("run-model-lab-test-btn");
describe("客户端本地模型试运行", () => {
  const request = vi.fn<typeof fetch>();
  beforeEach(() => { vi.stubGlobal("fetch", request); });
  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.edition;
    request.mockReset();
    vi.unstubAllGlobals();
  });

  it("网页端没有试运行入口，也不会读取本机状态", () => {
    openMenu("cloud");
    expect(screen.queryByText("试运行功能")).toBeNull();
    expect(screen.queryByText("本地模型试运行")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("只读状态，手动运行后才报告成功，换模型清空结果", async () => {
    request.mockResolvedValueOnce(reply({ ollama_running: true, models: [model, embedding] }))
      .mockResolvedValueOnce(reply({ capability: "text.generate", provenance: local, output: { text: "本机回答" } }))
      .mockResolvedValueOnce(reply({ capability: "embedding.encode", provenance: { ...local, modelId: embedding }, output: { embedding: [3, 4] } }));
    openTrial();
    const button = await run();
    expect(screen.queryByTestId("rail-personal-menu")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({ "x-workspacex-local-trial": "1" });
    expect(screen.queryByText("试运行成功")).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText("本机回答")).toBeVisible();
    expect(screen.getByText("试运行成功")).toBeVisible();
    const [url, init] = request.mock.calls[1]!;
    expect(url).toBe("/v1/capabilities/invoke");
    expect(init?.headers).toMatchObject({ "x-workspacex-local-trial": "1" });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      preferredModelId: model, capability: "text.generate", executionMode: "local-only", cloudAuthorized: false,
    });
    fireEvent.change(screen.getByRole("combobox", { name: "本地模型" }), { target: { value: embedding } });
    expect(screen.queryByText("本机回答")).toBeNull();
    fireEvent.click(await run());
    expect(await screen.findByText(/2 维向量/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByTestId("dialog-close"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("rail-profile-menu")).toHaveFocus());
  });

  it.each([
    { actualTarget: "cloud" }, { modelId: "other" }, { simulated: true }, { fallbackTriggered: true }, { cloudAuthorized: true },
  ])("不把错误来源 %j 当作本机运行", async (override) => {
    request.mockResolvedValueOnce(reply({ installed: [model] }))
      .mockResolvedValueOnce(reply({ capability: "text.generate", provenance: { ...local, ...override }, output: { text: "不可采信" } }));
    openTrial();
    fireEvent.click(await run());
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText("不可采信")).toBeNull();
    expect(screen.queryByText("试运行成功")).toBeNull();
  });

  it("文本无有效输出时支持直接重试，修改输入即清除结果", async () => {
    request.mockResolvedValueOnce(reply({ installed: [model] }))
      .mockResolvedValueOnce(reply({ capability: "text.generate", provenance: local, output: { text: "  " } }))
      .mockResolvedValueOnce(reply({ capability: "text.generate", provenance: local, output: { text: "你好" } }));
    openTrial();
    fireEvent.click(await run());
    expect(await screen.findByRole("alert")).toBeVisible();
    fireEvent.click(await run());
    expect(await screen.findByText("你好")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "新的问题" } });
    expect(screen.queryByTestId("model-lab-output")).toBeNull();
  });

  it("语音合成试运行要求跳过缓存，不能接受旧接口的录音", async () => {
    request.mockResolvedValueOnce(reply({ installed: ["qwen3-tts-0.6b-customvoice"] }))
      .mockResolvedValueOnce(reply({ audioBase64: "YQ==", engine: "qwen3-tts-0.6b-customvoice" }));
    openTrial();
    fireEvent.click(await run());
    expect(await screen.findByRole("alert")).toBeVisible();
    const [url, init] = request.mock.calls[1]!;
    expect(url).toBe("/_core/audio/tts");
    expect(JSON.parse(String(init?.body))).toMatchObject({ trial: true });
    expect(screen.queryByTestId("model-lab-output")).toBeNull();
  });

  it("关闭窗口中止推理请求，运行中禁止换模型和刷新", async () => {
    request.mockResolvedValueOnce(reply({ installed: [model, embedding] }))
      .mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("cancelled")));
      }));
    openTrial();
    fireEvent.click(await run());
    expect(screen.getByRole("combobox")).toBeDisabled();
    expect(screen.getByRole("button", { name: "刷新" })).toBeDisabled();
    fireEvent.click(screen.getByTestId("dialog-close"));
    expect(request.mock.calls[1]![1]?.signal?.aborted).toBe(true);
  });

  it("服务不在本机时提示检查地址，不发起推理", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    openTrial();
    expect(await screen.findByRole("alert")).toHaveTextContent("本机地址");
    expect(screen.queryByTestId("run-model-lab-test-btn")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("图片超出 OCR 网关请求限制时不发送", async () => {
    request.mockResolvedValueOnce(reply({ installed: ["pp-ocrv5-mobile"] }));
    openTrial();
    expect(await run()).toBeDisabled();
    const large = new File([new Uint8Array(1_500_001)], "large.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/上传文字图片/), { target: { files: [large] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("1.5 MB");
    expect(await run()).toBeDisabled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("读取失败可刷新，没有安装时能管理模型，不启动推理或下载", async () => {
    request.mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(reply({ catalog: [{ id: model, installed: false, status: "installed" }] }));
    openTrial();
    expect(await screen.findByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByText("暂无可试运行的模型")).toBeVisible();
    expect(screen.getByRole("button", { name: "模型管理" })).toBeVisible();
    expect(screen.queryByTestId("run-model-lab-test-btn")).toBeNull();
    expect(request.mock.calls.map(([url]) => url)).toEqual(["/_core/models/status", "/_core/models/status"]);
  });

  it("只有预览或运行环境缺失时不允许试运行", async () => {
    request.mockResolvedValueOnce(reply({ installed: ["u2netp", "depth-anything-v2-small", "flux2-klein-4b"], sdCliReady: false }));
    openTrial();
    expect(await screen.findByText("暂无可试运行的模型")).toBeVisible();
    expect(screen.getByText(/仅提供参数预览/)).toHaveTextContent("U²-NetP");
    expect(screen.getByText(/运行环境尚未就绪/)).toHaveTextContent("FLUX.2");
    expect(screen.queryByTestId("run-model-lab-test-btn")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
