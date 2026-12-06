import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { archiveAcceptanceBoard, boardLogin, createAcceptanceBoard, openBoard } from "./board-acceptance-support";
import { expectBoardSynced } from "./support/board-sync-status";

test("mixed Board drop persists six file types and opens previews after a reload", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const owner = await boardLogin(page);
  const board = await createAcceptanceBoard(request, owner, "Mixed Board file previews");
  try {
    await openBoard(page, board, 0);
    const files = await Promise.all([
      { name: "白板.pdf", type: "application/pdf", path: "../../skill-sandbox/tests/fixtures/document-structure/cross-page-table.pdf" },
      { name: "会议.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", path: "../../skill-sandbox/tests/fixtures/document-structure/native-locators.docx" },
      { name: "演示.pptx", type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", path: "fixtures/sample-presentation.pptx" },
      { name: "录音.wav", type: "audio/wav", path: "fixtures/aidt-v2/synthetic-prototype-test.wav" },
    ].map(async ({ name, type, path }) => ({ name, type, base64: (await readFile(resolve(__dirname, path))).toString("base64") })));
    const mixed = await page.evaluateHandle(async fixtures => {
      const transfer = new DataTransfer();
      const canvas = document.createElement("canvas");
      canvas.width = 48; canvas.height = 32;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#702459";
      context.fillRect(0, 0, 48, 32);
      const png = await new Promise<Blob>((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new Error("PNG encoding failed"))));
      transfer.items.add(new File([png], "图像.png", { type: png.type }));
      for (const { name, type, base64 } of fixtures) {
        transfer.items.add(new File([Uint8Array.from(atob(base64), byte => byte.charCodeAt(0))], name, { type }));
      }
      const stream = canvas.captureStream(15);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks: Blob[] = [];
      recorder.ondataavailable = ({ data }) => chunks.push(data);
      const stopped = new Promise<void>((done, fail) => { recorder.onstop = () => done(); recorder.onerror = fail; });
      recorder.start();
      await new Promise<void>(done => setTimeout(done, 250));
      context.fillStyle = "#2f9685";
      context.fillRect(0, 0, 48, 32);
      await new Promise<void>(done => setTimeout(done, 250));
      recorder.stop();
      await stopped;
      stream.getTracks().forEach(track => track.stop());
      transfer.items.add(new File(chunks, "视频.webm", { type: recorder.mimeType.split(";")[0] }));
      return transfer;
    }, files);
    try {
      await page.getByTestId("board-fabric-surface").locator("canvas.upper-canvas").dispatchEvent("drop", { dataTransfer: mixed, clientX: 260, clientY: 210 });
    } finally { await mixed.dispose(); }

    const rows = page.getByTestId("board-a11y-mirror").locator("li[data-object-id]");
    await expect(page.getByTestId("board-image-upload-dialog")).toHaveCount(0);
    await expect(rows).toHaveCount(6, { timeout: 45_000 });
    await expectBoardSynced(page);
    await page.reload();
    await expectBoardSynced(page);
    await expect(rows).toHaveCount(6);
    await expect(page.getByTestId("board-a11y-mirror").locator('[aria-description*="图片已验证"]')).toHaveCount(1);
    await page.screenshot({ path: info.outputPath("mixed-board-after-reload.png") });

    for (const name of ["白板.pdf", "会议.docx", "演示.pptx", "录音.wav", "视频.webm"]) {
      await page.getByTestId("board-a11y-mirror").locator(`li[data-object-text="${name}"]`).getByRole("button").press("Enter");
      await page.getByRole("button", { name: "预览", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "下载原文件" })).toBeEnabled();
      if (name.endsWith(".pdf")) {
        const firstPage = dialog.getByRole("img", { name: "PDF 第 1 页" });
        await expect(firstPage).toBeVisible();
        expect(await firstPage.evaluate(element => {
          const canvas = element as HTMLCanvasElement;
          const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
          return pixels.some((channel, index) => index % 4 === 0 && channel < 128 && pixels[index + 3]! > 0);
        })).toBe(true);
        await dialog.screenshot({ path: info.outputPath("board-rendered-pdf.png") });
        await dialog.getByRole("button", { name: "下一页" }).click();
        await expect(dialog.getByRole("img", { name: "PDF 第 2 页" })).toBeVisible();
        const downloadPromise = page.waitForEvent("download");
        await dialog.getByRole("button", { name: "下载原文件" }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe(name);
        expect(await readFile((await download.path())!)).toEqual(Buffer.from(files[0]!.base64, "base64"));
      }
      if (name.endsWith(".docx")) await expect(dialog.getByText("董事会摘要 Board summary")).toBeVisible();
      if (name.endsWith(".pptx")) {
        const firstSlide = dialog.locator("section").filter({ has: page.getByRole("heading", { name: "幻灯片 1", exact: true }) });
        await expect(firstSlide.getByText("AI 原生转型种子计划")).toBeVisible();
      }
      if (name.endsWith(".wav") || name.endsWith(".webm")) {
        const media = dialog.locator(name.endsWith(".wav") ? "audio" : "video");
        await expect.poll(() => media.evaluate(element => (element as HTMLMediaElement).readyState)).toBeGreaterThanOrEqual(1);
        await media.evaluate(element => (element as HTMLMediaElement).play());
        await expect.poll(() => media.evaluate(element => (element as HTMLMediaElement).currentTime)).toBeGreaterThan(0);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  } finally {
    await archiveAcceptanceBoard(request, owner, board);
  }
});
