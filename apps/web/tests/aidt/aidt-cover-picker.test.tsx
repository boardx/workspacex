// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AidtCoverPicker, AidtCoverPreview } from "@/features/aidt/components/aidt-cover-picker";
import { EditionProvider } from "@/lib/edition";
import { fileToImageSrc } from "@/lib/prototype-image-upload";
import { groupCoverArtwork, projectArtwork } from "../../../aidt-studio/web/localProjectArtwork";
import { createTitleCover } from "../../../aidt-studio/web/localTitleCover";

vi.mock("../../../aidt-studio/web/localTitleCover", () => ({ createTitleCover: vi.fn() }));
vi.mock("@/lib/prototype-image-upload", () => ({ fileToImageSrc: vi.fn() }));
const jpeg = "data:image/jpeg;base64," + btoa("\xff\xd8\xff\xe0\x00\xff\xd9");

function setup(local = false, value = "", tags?: readonly string[]) {
  const onBusy = vi.fn();
  const onChange = vi.fn();
  vi.mocked(fileToImageSrc).mockResolvedValue(jpeg);
  const element = render(
    <EditionProvider edition={local ? "local" : "cloud"}>
      <AidtCoverPicker name="第 23 组" variant="group" tags={tags} en={false} value={value} disabled={false} onChange={onChange} onBusy={onBusy} />
    </EditionProvider>,
  );
  return { ...element, onChange, onBusy };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it.each(["第二组", "  小组一  ", "A&B <访谈> 🌅"])("matches the offline Studio project cover for %s", name => {
  const { container } = render(<AidtCoverPreview name={name} value="" variant="project" />);
  const web = container.querySelector("svg")!;
  const url = projectArtwork(name);
  expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
  const svg = decodeURIComponent(url.slice(url.indexOf(",") + 1));
  const local = new DOMParser().parseFromString(svg.replace(/>\s+</g, "><"), "image/svg+xml").documentElement;
  expect(local.getAttribute("viewBox")).toBe(web.getAttribute("viewBox"));
  expect(local.querySelector("text, image, script")).toBeNull();
  expect(new Set(Array.from(local.querySelectorAll("path"), path => path.getAttribute("fill"))).size).toBeGreaterThanOrEqual(4);
  expect(local.lastElementChild?.isEqualNode(web.lastElementChild)).toBe(true);
  expect(local.firstElementChild?.isEqualNode(web.firstElementChild)).toBe(true);
});

it("gives projects distinct abstract covers without embedding project names", () => {
  const name = "A&B <访谈>";
  const url = projectArtwork(name);
  expect(projectArtwork("  " + name + "  ")).toBe(url);
  expect(projectArtwork("出行体验")).not.toBe(url);
  expect(decodeURIComponent(url)).not.toContain("访谈");
});

it("uses the Studio group cover geometry and palette for the same group name", () => {
  const name = "通勤观察组";
  const { container } = render(<AidtCoverPreview name={name} value="" />);
  const svg = container.querySelector("svg")!;
  const { colors, glyph, shapes } = groupCoverArtwork(name, name);
  expect(svg.querySelector("text")).toHaveTextContent(glyph);
  expect(Array.from(svg.querySelectorAll("polygon"), el => el.getAttribute("points")))
    .toEqual(shapes.map(shape => shape.points));
  const style = document.createElement("div").style;
  for (const color of colors) {
    style.color = color;
    expect(svg.style.background).toContain(style.color);
  }
});

it("retains the group number and never renders an untrusted remote URL as a preview", () => {
  const { container, rerender } = render(<AidtCoverPreview name="Group 123" value="https://example.com/cover.png" />);
  expect(container.querySelector("text")).toHaveTextContent("123");
  expect(container.querySelector("img")).toBeNull();
  rerender(<AidtCoverPreview name="Group 123" value={jpeg} />);
  expect(container.querySelector("img")).toHaveAttribute("src", jpeg);
});

it("encodes uploaded images locally and restores the default without submitting a generation", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { onChange, onBusy } = setup(false, jpeg);
  const file = new File(["test"], "a.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("封面图片"), { target: { files: [file] } });
  expect(fileToImageSrc).toHaveBeenCalledWith(file);
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(jpeg));
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
  fireEvent.click(screen.getByRole("button", { name: "默认封面" }));
  expect(onChange).toHaveBeenLastCalledWith("");
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["project", "group"] as const)("requires a name for AI but allows an upload on a blank %s", variant => {
  const picker = (name: string) => <AidtCoverPicker variant={variant} name={name} value="" en={false}
    onChange={vi.fn()} onBusy={vi.fn()} disabled={false} />;
  const { rerender } = render(picker("   "));
  const generate = screen.getByRole("button", { name: "AI 生成封面" });
  expect(generate).toBeDisabled();
  expect(screen.getByRole("button", { name: "上传图片" })).toBeEnabled();
  expect(screen.getByText(/JPG、PNG 或 WebP.*20 MB/)).toBeVisible();
  rerender(picker("社区出行"));
  expect(generate).toBeEnabled();
});

it("keeps a local generation on the device and reads only a generated image from the same gateway", async () => {
  const imageUrl = "/_core/generated-images/img-1.png";
  const fetch = vi.fn<typeof globalThis.fetch>(async url => url === imageUrl
    ? new Response("png", { headers: { "Content-Type": "image/png" } })
    : Response.json({ ok: true, imageUrl, target: "local" }));
  vi.stubGlobal("fetch", fetch);
  const { onChange } = setup(true, "", ["访谈"]);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "AI 生成封面" }));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(jpeg));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/_core/models/image/generate", imageUrl]);
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    prompt: expect.stringContaining("第 23 组 · 访谈"), policyPreset: "local-only",
  });
});

it("does not follow an external image URL or silently switch to the cloud", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true, target: "local", imageUrl: "https://example.org/test.png" }));
  vi.stubGlobal("fetch", fetch);
  const { onChange } = setup(true, jpeg);
  fireEvent.click(screen.getByRole("button", { name: "AI 生成封面" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("本地图片模型");
  expect(onChange).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each(["cancel", "timeout"])("leaves the previous cover intact and releases the form on %s", async reason => {
  const request = vi.fn<typeof fetch>((_, init) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  }));
  vi.stubGlobal("fetch", request);
  vi.useFakeTimers();
  const { onBusy, onChange } = setup(false, jpeg);
  fireEvent.click(screen.getByRole("button", { name: "AI 生成封面" }));
  expect(screen.getByLabelText("封面图片")).toBeDisabled();
  await act(async () => {
    if (reason === "timeout") await vi.advanceTimersByTimeAsync(300_000);
    else fireEvent.click(screen.getByRole("button", { name: "取消处理" }));
  });
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
  expect(screen.getByLabelText("封面图片")).toBeEnabled();
  if (reason === "timeout") expect(screen.getByRole("alert")).toHaveTextContent("封面处理超时");
  else expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("uses real image data from the configured web engine and rejects readiness-only or oversized results", async () => {
  vi.stubEnv("NEXT_PUBLIC_AIDT_EXTERNAL_ENGINE", "1");
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true, message: "Ready" }))
    .mockImplementation(async () => Response.json({ ok: true, dataUrl: "data:image/png;base64,dGVzdA==" }));
  vi.stubGlobal("fetch", fetch);
  const { onChange } = setup(false, "", ["访谈"]);
  expect(screen.getByText("23")).toBeVisible();
  const generate = screen.getByRole("button", { name: "AI 生成封面" });
  fireEvent.click(generate);
  expect(await screen.findByRole("alert")).toHaveTextContent("未能生成封面");
  expect(fetch.mock.calls[0]?.[0]).toEqual("/_aidt/api/image/test");
  expect(JSON.parse(fetch.mock.calls[0]?.[1].body)).toMatchObject({ projectName: "第 23 组", projectTags: ["访谈"] });
  expect(fileToImageSrc).not.toHaveBeenCalled();
  vi.mocked(fileToImageSrc).mockResolvedValueOnce(jpeg.replace("/9j/", "/9j/" + "A".repeat(120000)));
  fireEvent.click(generate);
  await screen.findByRole("alert");
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(generate);
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(jpeg));
  expect(vi.mocked(fileToImageSrc).mock.calls[0]?.[0].type).toBe("image/png");
});

it("uses the authenticated image API on Web and sends only the group name", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ dataUrl: jpeg }));
  vi.stubGlobal("fetch", fetch);
  const { onChange } = setup(false, "", ["访谈"]);
  expect(screen.getByText("生成时仅发送名称给工作区图片服务。")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "AI 生成封面" }));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(jpeg));
  const [url, init] = fetch.mock.calls[0]!;
  expect(String(url)).toMatch(/\/projects\/aidt-cover$/);
  expect(JSON.parse(String(init?.body))).toEqual({ name: "第 23 组" });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fileToImageSrc).not.toHaveBeenCalled();
});

it("keeps the previous image on a readiness response or insufficient credits", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ok: true, message: "Ready" }))
    .mockResolvedValueOnce(Response.json({ reasonCode: "CREDIT_REQUIRED" }, { status: 402 }));
  vi.stubGlobal("fetch", fetch);
  const { onChange, container } = setup(false, jpeg);
  const generate = screen.getByRole("button", { name: "AI 生成封面" });
  fireEvent.click(generate);
  expect(await screen.findByRole("alert")).toHaveTextContent("未能生成封面");
  fireEvent.click(generate);
  expect(await screen.findByRole("alert")).toHaveTextContent("额度不足");
  expect(screen.queryByRole("button", { name: "制作文字封面" })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  expect(container.querySelector("img")).toHaveAttribute("src", jpeg);
});

it.each([
  ["CREDIT_ACCOUNTING_UNAVAILABLE", "生图计费服务暂不可用"],
  ["AIDT_IMAGE_TARIFF_MISSING", "尚未定价"],
  ["AIDT_IMAGE_QUOTA_UNSUPPORTED", "额度策略"],
  ["AIDT_IMAGE_NOT_CONFIGURED", "尚未配置"],
  ["AIDT_GROUP_MODEL_UNAVAILABLE", "未能返回可用的封面"],
  ["AIDT_GROUP_UNAVAILABLE", "项目服务暂不可用"],
  ["UNKNOWN_ERROR", "封面服务暂不可用"],
])("explains %s without exposing upstream errors or submitting a second request", async (reasonCode, message) => {
  const request = vi.fn(async () => Response.json({ reasonCode, error: "private detail" }, { status: 503 }));
  vi.stubGlobal("fetch", request);
  const onChange = vi.fn();
  const { container } = render(<EditionProvider edition="cloud">
    <AidtCoverPicker name=" 第一组 " variant="project" value={jpeg} disabled={false} en={false}
      onChange={onChange} onBusy={vi.fn()} />
  </EditionProvider>);
  fireEvent.click(screen.getByRole("button", { name: "AI 生成封面" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(message!);
  expect(alert).not.toHaveTextContent("private detail");
  expect(container.querySelector("img")).toHaveAttribute("src", jpeg);
  expect(onChange).not.toHaveBeenCalled();
  expect(createTitleCover).not.toHaveBeenCalled();
  vi.mocked(createTitleCover).mockReturnValueOnce(jpeg);
  fireEvent.click(screen.getByRole("button", { name: "制作文字封面" }));
  expect(createTitleCover).toHaveBeenCalledWith("第一组", "project");
  expect(onChange).toHaveBeenCalledWith(jpeg);
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "制作文字封面" })).toBeNull();
});

it("preserves the group cover on canvas failure and supports an explicit AI retry", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 502 }))
    .mockResolvedValueOnce(Response.json({ dataUrl: jpeg }));
  vi.stubGlobal("fetch", request);
  const { onChange } = setup(false, jpeg);
  const generate = screen.getByRole("button", { name: "AI 生成封面" });
  fireEvent.click(generate);
  vi.mocked(createTitleCover).mockImplementationOnce(() => { throw new Error("canvas unavailable"); });
  fireEvent.click(await screen.findByRole("button", { name: "制作文字封面" }));
  expect(createTitleCover).toHaveBeenCalledWith("第 23 组", "group");
  expect(screen.getByRole("alert")).toHaveTextContent("文字封面制作失败");
  expect(request).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(generate);
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(jpeg));
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "制作文字封面" })).toBeNull();
});
