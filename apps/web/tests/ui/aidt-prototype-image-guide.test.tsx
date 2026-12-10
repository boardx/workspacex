import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AidtPrototypeTextConfirmation } from "@repo/contracts/aidt-prototype-text";
import { confirmAidtVerificationQuestion } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { ChatHostActionsBridge } from "@/components/chat/chat-host-actions-bridge";
import type { CopilotKitV2PanelViewProps } from "@/components/chat/copilotkit-v2-panel-body";
import { AidtPrototypeImage, AidtPrototypeImagePreview } from "@/features/aidt/components/aidt-prototype-image";

const api = vi.hoisted(() => ({ confirmed: vi.fn(), sources: vi.fn(), save: vi.fn(), preview: vi.fn(), encode: vi.fn() }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: { currentOrgId: "group", userId: "student", sessionToken: "test-token" } }) }));
vi.mock("@/features/aidt/lib/aidt-prototype-confirmed-text", () => ({ loadAidtConfirmedPrototypeText: api.confirmed, loadAidtBoundPrototypeTextSources: api.sources }));
vi.mock("@/features/aidt/lib/aidt-prototype-versions", async original => ({
  ...await original<object>(), saveAidtPrototypeImage: api.save, loadAidtPrototypeImagePreview: api.preview,
}));
vi.mock("@/lib/prototype-image-upload", () => ({ fileToImageSrc: api.encode }));
const captions = ["收到提示", "查看排队", "判断窗口", "切换路线", "走向窗口", "扫码点餐", "拿到餐品", "找到座位", "返回教室"];
const materials = { purpose: "给午休学生解释取餐顺序", visualBrief: "统一橙色场景和主角书包", prototypeType: "九宫格故事板",
  storyboard: captions.map((caption, i) => `第${i + 1}格：${caption}`).join("\n") };
const basis: AidtPrototypeTextConfirmation = { schemaVersion: 1, projectId: "project", designId: "design", stageRevision: 11,
  textVersion: "图稿乙", text: "学生先看窗口等待时间，再选择取餐路线。", selection: "selection", lineage: "lineage" };
const draft = confirmAidtVerificationQuestion({ ideas: [], selectedIdeaId: "", fields: { verificationQuestion: "学生能解释取餐顺序吗？", beforeTestBelief: "预计能解释",
  verificationBasis: "仅为小组猜测", verificationLimits: "只能观察理解", type: "静态图", situation: "学生午休", task: "解释入口和顺序" } })!;
const reference = { designId: "design", versionId: "raster", designName: "食堂原型", seq: 2, createdAt: "2026-12-01T00:00:00Z",
  summary: "AIDT 图片原型 · 摘要", frameCount: 1, generatedFrameCount: 1, source: "user" as const };
const binding = { schemaVersion: 1 as const, projectId: "project", designId: "design", versionId: "raster", textStageRevision: 11,
  textVersion: "图稿乙", textSha256: "a".repeat(64), lineageSha256: "b".repeat(64), kind: "image" as const, bindingMethod: "application-image-save" as const,
  boundBy: "student", boundAt: "2026-12-01T00:00:00Z", providerIndependentlyVerified: false as const };
const hashes = { textSha256: binding.textSha256, lineageSha256: binding.lineageSha256 };
const send = vi.fn(), saved = vi.fn();
const threadId = "thread-S5";
const file = { uri: "vfs://attachment/output-image", name: "workshop.png", mime: "image/png", source: "agent_run_output" as const,
  bytes: 110, messageId: "published", content: "", nextSequence: 0 };
const base = { projectId: "project", resolvedChatThreadId: threadId, hostRunPresent: true, isRegisteredAgentReady: true, sessionToken: "test-token",
  inputDraft: "", attach: { attachments: [] }, voice: { phase: "idle" }, requestHostText: send, producedFilesContextValue: { threadId, files: [] } };
function controls(current = materials, view: Record<string, unknown> = {}) {
  return <ChatHostActionsBridge view={{ ...base, ...view } as unknown as CopilotKitV2PanelViewProps}>
    <AidtPrototypeImage projectId="project" designId="design" textConfirmation={basis} questionConfirmation={draft.fields.verificationQuestionConfirmation} materials={current} onSaved={saved} />
  </ChatHostActionsBridge>;
}
const generate = () => screen.getByRole("button", { name: "生成原型图（V1）" });
beforeEach(() => {
  vi.resetAllMocks();
  api.confirmed.mockResolvedValue({ draft, confirmation: basis, guideMaterials: materials, hashes });
  send.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllGlobals());

it("sends one explicit native request with all nine approved captions, then requires student selection of the published image", async () => {
  const mounted = render(controls());

  fireEvent.click(screen.getByRole("button", {name: "📐 工业设计渲染"}));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(generate()); fireEvent.click(generate());
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const prompt = send.mock.calls[0]![0] as string;
  for (const fragment of ["工业设计渲染", "Storyboard 故事板", materials.purpose, materials.visualBrief, materials.prototypeType, basis.text, draft.fields.verificationQuestion, draft.fields.beforeTestBelief, "调用一次 wx_image_generate", "wx_artifact_publish", "3×3", "无字幕"]) expect(prompt).toContain(fragment);
  expect(prompt.match(/^\d\. .+$/gmu)).toEqual(captions.map((text, i) => `${i + 1}. ${text}`));
  expect(api.confirmed).toHaveBeenCalledTimes(1);
  expect(api.confirmed).toHaveBeenCalledWith({ projectId: "project", designId: "design", sessionToken: "test-token", signal: expect.any(AbortSignal) });
  expect(saved).not.toHaveBeenCalled();
  mounted.rerender(controls(materials, { producedFilesContextValue: { threadId, files: [file] } }));
  const fetchImage = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["png"], { type: "image/png" }) });
  vi.stubGlobal("fetch", fetchImage);
  api.encode.mockResolvedValue("data:image/png;base64,verified"); api.save.mockResolvedValue(reference);
  fireEvent.click(screen.getByRole("button", { name: "使用生成图片：workshop.png" }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(reference, basis, expect.objectContaining({ ...hashes, bindingMethod: "application-image-save" })));
  expect(fetchImage).toHaveBeenCalledWith(expect.stringContaining("/chat/threads/thread-S5/attachments/output-image/content"), expect.objectContaining({ headers: { Authorization: "Bearer test-token" } }));
  expect(api.confirmed).toHaveBeenCalledTimes(3);
});

it("keeps incomplete storyboards, occupied drafts and mismatched threads out of the native sender", () => {
  const mounted = render(controls({ ...materials, storyboard: "单行" }));

  expect(generate()).toBeDisabled();
  mounted.rerender(controls(materials, { inputDraft: "未发的学生文本" })); expect(generate()).toBeDisabled();
  mounted.rerender(controls(materials, { resolvedChatThreadId: "another-thread" })); expect(generate()).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
});

it.each(["撤回来源", "历史图稿内容不同", "验证问题已修改"])("refuses image dispatch when the saved sources cannot be verified: %s", async reason => {
  if (reason === "撤回来源") api.confirmed.mockRejectedValue(new Error("AIDT_PROTOTYPE_SOURCE_REVOKED"));
  else if (reason === "验证问题已修改") api.confirmed.mockResolvedValue({ draft: { ...draft, fields: { ...draft.fields, verificationQuestion: "已改题" } }, confirmation: basis, guideMaterials: materials, hashes });
  else api.confirmed.mockResolvedValue({ draft, confirmation: basis, guideMaterials: { ...materials, visualBrief: "别的图稿" }, hashes });
  render(controls());  fireEvent.click(generate());
  expect(await screen.findByText(/当前无法核对已确认图稿或来源/)).toBeVisible();
  expect(send).not.toHaveBeenCalled();
});

it("sends a single UI main image without stale storyboard scenes for a different confirmed form", async () => {
  const ui = { ...materials, prototypeType: "界面示意" };
  api.confirmed.mockResolvedValue({ draft, confirmation: basis, guideMaterials: ui, hashes });
  render(controls(ui));  fireEvent.click(generate());
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]![0]).toContain("制作一张完整主图");
  expect(send.mock.calls[0]![0]).not.toContain(captions[3]);
});

it("uses the confirmed facility form after changing away from a storyboard", async () => {
  const mounted = render(controls());
  expect(screen.getByRole("button", { name: /Storyboard 故事板/ })).toHaveAttribute("aria-pressed", "true");
  const facility = { ...materials, prototypeType: "设施概念示意" };
  api.confirmed.mockResolvedValue({ draft, confirmation: basis, guideMaterials: facility, hashes });
  mounted.rerender(controls(facility));
  expect(screen.getByRole("button", { name: /线下服务与空间/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(generate());
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]![0]).toContain("线下服务与空间");
  expect(send.mock.calls[0]![0]).not.toContain(captions[3]);
});

it("lays the same nine numbered captions on the verified main image and drops them when access is revoked", async () => {
  api.preview.mockResolvedValue({ src: "data:image/png;base64,verified", alt: "小组确认主图" }); api.sources.mockResolvedValue({});
  const mounted = render(<AidtPrototypeImagePreview projectId="project" reference={reference} binding={binding} board storyboard={materials.storyboard} />);
  const grid = await screen.findByRole("list", { name: "九格分镜说明" });
  expect(screen.getByRole("img", { name: "小组确认主图" })).toBeVisible();
  expect(within(grid).getAllByRole("listitem").map(item => item.textContent)).toEqual(captions.map((text, i) => `${i + 1}. ${text}`));
  expect(api.sources).toHaveBeenCalledOnce();
  api.sources.mockRejectedValue(new Error("AIDT_PROTOTYPE_SOURCE_REVOKED"));
  mounted.rerender(<AidtPrototypeImagePreview projectId="project" reference={{ ...reference, versionId: "next" }} binding={{ ...binding, versionId: "next" }} board storyboard={materials.storyboard} />);
  await screen.findByRole("alert");
  expect(screen.queryByRole("list")).toBeNull(); expect(screen.queryByRole("img")).toBeNull();
});
