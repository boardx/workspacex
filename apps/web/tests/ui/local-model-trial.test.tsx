import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LocalModelTrialPage from "@/app/model-labs/trial/page";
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
function openTrial(edition: "cloud" | "local" = "local") {
  document.documentElement.dataset.edition = edition;
  return render(<EditionProvider edition={edition}><LocalModelTrialPage /></EditionProvider>);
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
    openTrial("cloud");
    expect(request).not.toHaveBeenCalled();
  });

  it("个人菜单从试运行功能进入独立页面", () => {
    openMenu();
    expect(screen.getByText("试运行功能")).toBeVisible();
    expect(screen.getByTestId("personal-menu-beta-projects")).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "本地模型试运行" })).toHaveAttribute("href", "/model-labs/trial");
    expect(screen.queryByRole("dialog")).toBeNull();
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
    fireEvent.pointerDown(screen.getByRole("button", { name: "本地模型" }), { button: 0 });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /Qwen3-Embedding/ }));
    expect(screen.queryByText("本机回答")).toBeNull();
    fireEvent.click(await run());
    expect(await screen.findByText(/2 维向量/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("trial-model-" + model)).toHaveTextContent("已通过");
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
    const { unmount } = openTrial();
    fireEvent.click(await run());
    expect(screen.getByRole("button", { name: "本地模型" })).toBeDisabled();
    expect(screen.getByTestId("trial-model-" + embedding)).toBeDisabled();
    expect(screen.getByRole("button", { name: "刷新" })).toBeDisabled();
    unmount();
    expect(request.mock.calls[1]![1]?.signal?.aborted).toBe(true);
  });

  it("服务不在本机时提示检查地址，不发起推理", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    openTrial();
    expect(await screen.findByRole("alert")).toHaveTextContent("本机地址");
    expect(screen.queryByTestId("run-model-lab-test-btn")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("视觉试运行拒绝过大图片", async () => {
    request.mockResolvedValueOnce(reply({ installed: ["pp-ocrv5-mobile"] }));
    openTrial();
    expect(await run()).toBeDisabled();
    const large = new File([new Uint8Array(8 * 1024 * 1024 + 1)], "large.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/选择测试图片/), { target: { files: [large] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("8 MB");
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

  it("列出所有内置模型，区分未安装与环境未就绪，抠图和深度可上传实测", async () => {
    request.mockResolvedValueOnce(reply({ installed: ["u2netp", "depth-anything-v2-small", "flux2-klein-4b"], sdCliReady: false }));
    openTrial();
    expect(await run()).toBeDisabled();
    expect(within(screen.getByRole("navigation", { name: "选择模型" })).getAllByRole("button")).toHaveLength(8);
    expect(screen.getByTestId("trial-model-u2netp")).toHaveTextContent("可试运行");
    fireEvent.click(screen.getByTestId("trial-model-depth-anything-v2-small"));
    expect(screen.getByLabelText("选择测试图片")).toBeEnabled();
    fireEvent.click(screen.getByTestId("trial-model-flux2-klein-4b"));
    expect(screen.getByText(/检查模型文件/)).toBeVisible();
    expect(screen.queryByTestId("run-model-lab-test-btn")).toBeNull();
    fireEvent.click(screen.getByTestId("trial-model-" + model));
    expect(screen.getByText(/请在模型管理中安装模型/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("保留额外本机标签并把请求绑定到所选模型，过滤云端标签", async () => {
    const extra = "qwen2.5:1.5b";
    request.mockResolvedValueOnce(reply({ models: [extra, extra, "remote:cloud"] }))
      .mockResolvedValueOnce(reply({ capability: "text.generate", provenance: { ...local, modelId: extra }, output: { text: "额外模型输出" } }));
    openTrial();
    fireEvent.click(await run());
    expect(await screen.findByText("额外模型输出")).toBeVisible();
    expect(within(screen.getByRole("navigation", { name: "选择模型" })).getAllByRole("button")).toHaveLength(9);
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body)).preferredModelId).toBe(extra);
  });

  it("生图默认低步数试运行，支持切回原始画质，拒绝不匹配的旧响应", async () => {
    const id = "flux2-klein-4b";
    const image = { model: id, target: "local", fallbackUsed: false, imageUrl: "/_core/generated-images/real.png" };
    request.mockResolvedValueOnce(reply({ installed: [id], sdCliReady: true }))
      .mockResolvedValueOnce(reply(image)).mockResolvedValueOnce(reply(image));
    openTrial();
    fireEvent.click(await run());
    expect(await screen.findByRole("alert")).toHaveTextContent("无法确认");
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body))).toMatchObject({ policyPreset: "local-only", trialPreview: true });
    fireEvent.click(screen.getByRole("button", { name: "标准画质" }));
    vi.stubGlobal("Image", class { async decode() {} });
    fireEvent.click(await run());
    await waitFor(() => expect(screen.getByTestId("model-lab-output")).toBeVisible());
    expect(JSON.parse(String(request.mock.calls[2]![1]?.body))).not.toHaveProperty("trialPreview");
  });

  it("额外向量模型可以手动切换能力，按精确名称验证", async () => {
    const extra = "private-team:latest";
    request.mockResolvedValueOnce(reply({ models: [extra] }))
      .mockResolvedValueOnce(reply({ capability: "embedding.encode", provenance: { ...local, modelId: extra }, output: { embedding: [1, 2, 3] } }));
    openTrial();
    fireEvent.pointerDown(await screen.findByRole("button", { name: "试运行类型" }), { button: 0 });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "文本向量" }));
    fireEvent.click(await run());
    expect(await screen.findByText(/3 维向量/)).toBeVisible();
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body))).toMatchObject({ preferredModelId: extra, capability: "embedding.encode" });
  });

  it("旧语音引擎单独列出，不算作新版本运行成功", async () => {
    request.mockResolvedValueOnce(reply({
      installed: ["qwen3-asr-0.6b-int8"],
      voice: { sttReady: true, sttEngine: "sensevoice-small-int8" },
    }));
    openTrial();
    expect(await screen.findByTestId("trial-model-sensevoice-small-int8")).toHaveTextContent("可试运行");
    expect(screen.getByTestId("trial-model-qwen3-asr-0.6b-int8")).toHaveTextContent("环境未就绪");
    expect(screen.getByRole("button", { name: "开始录音实测" })).toBeEnabled();
  });

  it("隔离模式不会提示用户开启无法转写的录音", async () => {
    request.mockResolvedValueOnce(reply({ installed: ["qwen3-asr-0.6b-int8"], isolated_mode: true,
      voice: { sttReady: true, sttEngine: "qwen3-asr-0.6b-int8" } }));
    openTrial();
    fireEvent.click(await screen.findByTestId("trial-model-qwen3-asr-0.6b-int8"));
    expect(screen.getByText(/隔离模式不支持本地听写/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "开始录音实测" })).toBeNull();
  });

  it("停止等待会中止请求并允许重试，不误报成功", async () => {
    request.mockResolvedValueOnce(reply({ installed: [model] }))
      .mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("cancelled")));
      }));
    openTrial();
    fireEvent.click(await run());
    fireEvent.click(screen.getByRole("button", { name: "停止等待" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("已停止等待");
    expect(await run()).toBeEnabled();
    expect(screen.queryByText("试运行成功")).toBeNull();
  });
});
