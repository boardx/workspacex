import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BoardFilePreviewDialog } from "@/components/whiteboard/board-file-preview-dialog";
import { boardOfficeTextPreview } from "@/components/whiteboard/board-office-text-preview";
import type { WhiteboardFileMetadata } from "@repo/contracts/whiteboard-file";

const mocks = vi.hoisted(() => ({ read: vi.fn(), create: vi.fn(() => "blob:preview"), revoke: vi.fn() }));
vi.mock("@/components/whiteboard/board-file-upload", () => ({ readVerifiedBoardFile: mocks.read }));
vi.mock("@/components/whiteboard/board-pdf-preview", () => ({
  BoardPdfPreview: () => <canvas role="img" aria-label="PDF 第 1 页" />,
}));
const encoder = new TextEncoder();
const decode = (bytes: Uint8Array) => Promise.resolve(bytes);
const word = (body: string) => `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
const slide = (text: string) => `<slide xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>${text}</a:t></a:r></a:p></slide>`;

beforeEach(() => {
  mocks.read.mockReset();
  mocks.create.mockClear();
  mocks.revoke.mockClear();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: mocks.create, revokeObjectURL: mocks.revoke }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function fixture(fileName: string, mimeType: string, bytes = encoder.encode("test")) {
  mocks.read.mockImplementation(() => decode(bytes));
  const metadata: WhiteboardFileMetadata = { assetId: `board-file-${"a".repeat(64)}`, fileName, mimeType, byteSize: bytes.length,
    contentDigest: `sha256:${"a".repeat(64)}`, persistence: "durable" };
  const onDownload = vi.fn().mockResolvedValue(undefined);
  const view = render(<BoardFilePreviewDialog boardId="board" metadata={metadata} onClose={vi.fn()} onCloseAutoFocus={vi.fn()} onDownload={onDownload} />);
  return { view, onDownload };
}

it("opens the PDF renderer for a valid signature without creating an iframe URL", async () => {
  fixture("报告.PDF", "application/octet-stream", encoder.encode("%PDF-1.7"));
  expect(await screen.findByRole("img", { name: "PDF 第 1 页" })).toBeVisible();
  expect(mocks.create).not.toHaveBeenCalled();
});
it("keeps download available on corrupt PDF", async () => {
  fixture("broken.pdf", "application/pdf");
  expect(await screen.findByText("当前无法预览此文件，可以下载后打开。")).toBeVisible();
  expect(screen.getByRole("button", { name: "下载原文件" })).toBeEnabled();
  expect(mocks.create).not.toHaveBeenCalled();
});
it("extracts Word paragraphs and renders markup-like text literally", async () => {
  fixture("文档.docx", "application/zip", zipSync({ "word/document.xml": strToU8(word("<w:p><w:r><w:t>&lt;iframe&gt;正文</w:t></w:r><w:r><w:t>二</w:t></w:r></w:p>")) }));
  expect(await screen.findByText("<iframe>正文二")).toBeVisible();
  expect(screen.queryByRole("img", { name: "PDF 第 1 页" })).toBeNull();
});
it("extracts slide text in numeric order and caps the preview at 12 slide parts", async () => {
  fixture("演示.pptx", "application/octet-stream", zipSync({
    "ppt/slides/slide10.xml": strToU8(slide("第十页")),
    "ppt/slides/slide2.xml": strToU8(slide("第二页")),
    "ppt/slides/slide13.xml": strToU8(slide("第十三页")),
  }));
  expect(await screen.findByText("第二页")).toBeVisible();
  expect(screen.getAllByRole("heading", { level: 3 }).map(heading => heading.textContent)).toEqual(["幻灯片 2", "幻灯片 10"]);
  expect(screen.queryByText("第十三页")).toBeNull();
});
it("does not expand unneeded or oversized Office XML", () => {
  expect(boardOfficeTextPreview(zipSync({
    "word/document.xml": strToU8(word("x".repeat(512 * 1024))),
    "word/comments.xml": strToU8(word("<w:p><w:r><w:t>评论</w:t></w:r></w:p>")),
  }), "word")).toEqual([]);
});
it.each([["旧文档.doc", "application/msword"], ["旧演示.ppt", "application/vnd.ms-powerpoint"], ["恶意.pdf", "text/html"]])("keeps unsupported %s downloadable without fetching bytes for rendering", async (name, type) => {
  const { onDownload } = fixture(name, type);
  expect(await screen.findByText("当前无法预览此文件，可以下载后打开。")).toBeVisible();
  expect(mocks.read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "下载原文件" }));
  await waitFor(() => expect(onDownload).toHaveBeenCalledOnce());
});
it.each([["见面.webm", "video/webm", "视频预览"], ["录音.wav", "audio/x-wav", "音频预览"]])("shows playback controls with a fallback on a decoder error for %s", async (name, type, label) => {
  const { view } = fixture(name, type);
  const media = await screen.findByLabelText(label);
  expect(media).toHaveAttribute("controls");
  expect(media).not.toHaveAttribute("autoplay");
  fireEvent.error(media);
  expect(screen.getByText("当前无法预览此文件，可以下载后打开。")).toBeVisible();
  view.unmount();
  expect(mocks.revoke).toHaveBeenCalledWith("blob:preview");
});
it("retries a failed preview and aborts its read on close", async () => {
  mocks.read.mockRejectedValueOnce(new Error("FILE_ACCESS_DENIED"));
  const { view: retried } = fixture("记录.txt", "text/plain", encoder.encode("复测文本"));
  expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法读取文件");
  fireEvent.click(screen.getByRole("button", { name: "重试预览" }));
  expect(await screen.findByText("复测文本")).toBeVisible();
  const signal = mocks.read.mock.lastCall?.[2] as AbortSignal;
  retried.unmount();
  expect(signal.aborted).toBe(true);
});

it("shows PPTX in presentation order, even when part numbering differs", async () => {
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  fixture("reordered.pptx", "application/octet-stream", zipSync({
    "ppt/presentation.xml": strToU8(`<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${rel}"><p:sldIdLst><p:sldId r:id="r20"/><p:sldId r:id="r2"/><p:sldId r:id="r3"/></p:sldIdLst></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r2" Type="${rel}/slide" Target="/ppt/slides/slide2.xml"/><Relationship Id="r20" Type="${rel}/slide" Target="slides/slide20.xml"/><Relationship Id="r3" Type="${rel}/slide" TargetMode="External" Target="https://example.test/slides/slide3.xml"/></Relationships>`),
    "ppt/slides/slide3.xml": strToU8(slide("跳过外部页")),
    "ppt/slides/slide2.xml": strToU8(slide("原第二页")),
    "ppt/slides/slide20.xml": strToU8(slide("移到第一页")),
  }));
  expect(await screen.findByText("移到第一页")).toBeVisible();
  expect(screen.getByRole("heading", { name: "幻灯片 1" }).parentElement).toHaveTextContent("移到第一页");
  expect(screen.getByRole("heading", { name: "幻灯片 2" }).parentElement).toHaveTextContent("原第二页");
  expect(screen.queryByText("跳过外部页")).toBeNull();
});
it("preserves Word line breaks and tabs and excludes nested paragraphs from their parent's text", () => {
  const payload = zipSync({
    "word/document.xml": strToU8(word("<w:p><w:r><w:t>甲</w:t><w:tab/><w:t>乙</w:t><w:br/><w:t>丙</w:t></w:r><w:p><w:r><w:t>丁</w:t></w:r></w:p></w:p>")),
  });
  expect(boardOfficeTextPreview(payload, "word")).toEqual([{ title: null, text: "甲\t乙\n丙\n丁" }]);
});

it("offers retry when reading a preview takes more than one minute", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    mocks.read.mockImplementationOnce((_board, _metadata, signal: AbortSignal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const { view } = fixture("slow.pdf", "application/pdf");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByRole("alert")).toHaveTextContent("预览读取超时");
    expect(screen.getByRole("button", { name: "重试预览" })).toBeEnabled();
    view.unmount();
  } finally { vi.useRealTimers(); }
});
