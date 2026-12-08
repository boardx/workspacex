const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { chromium } = require("../../node_modules/playwright-core");

const out = process.env.BOARD_IMAGE_OUT ?? "/private/tmp/wsx-board-image-browser";
const url = process.env.BOARD_AUDIT_URL ?? "http://127.0.0.1:33755";
mkdirSync(out, { recursive: true });

async function run() {
  const browser = await chromium.launch();
  const checks = [];
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      page.setDefaultTimeout(30_000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem("wsx.sessionToken", "board-image-fixture"));
      await page.route("**/comments", route => route.fulfill({ json: { items: [] } }));
      await page.goto(url, { waitUntil: "commit", timeout: 60_000 });
      await page.getByTestId("board-add-image").waitFor();
      const bytes = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 120;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#e61919";
        ctx.fillRect(0, 0, 80, 120);
        ctx.fillStyle = "#19cc40";
        ctx.fillRect(80, 0, 80, 120);
        return canvas.toDataURL("image/png").split(",")[1];
      }), "base64");
      const hash = createHash("sha256").update(bytes).digest("hex");
      let posted = 0;
      let read = 0;
      await page.route("**/whiteboards/**/assets**", async route => {
        const request = route.request();
        if (request.method() === "POST") {
          posted++;
          assert.ok(request.postDataBuffer().includes(bytes), "real file bytes reach multipart upload");
          return route.fulfill({ json: {
            assetId: "board-image-" + hash, contentDigest: "sha256:" + hash,
            byteSize: bytes.length, mimeType: "image/png", magicMimeType: "image/png",
            intrinsicWidth: 160, intrinsicHeight: 120, persistence: "durable",
          } });
        }
        read++;
        return route.fulfill({ body: bytes, contentType: "image/png" });
      });
      await page.getByTestId("board-add-image").click();
      await page.getByTestId("board-image-input").setInputFiles({ name: "color-split.png", mimeType: "image/png", buffer: bytes });
      await page.getByTestId("board-image-upload-dialog").waitFor({ state: "hidden" });
      const getImage = () => page.evaluate(() => window.feedbackSnapshot().find(object => object.kind === "image"));
      const before = await getImage();
      assert.ok(before);
      assert.equal(posted, 1);
      assert.equal(read, 1);
      assert.equal(JSON.stringify(before).includes("blob:"), false);
      const waitForPixel = (geometry, relativeX, relativeY, color) => page.waitForFunction(({ geometry, relativeX, relativeY, color }) => {
        const canvas = document.querySelector("canvas.lower-canvas");
        if (!(canvas instanceof HTMLCanvasElement)) return false;
        const bounds = canvas.getBoundingClientRect();
        const x = Math.round((geometry.x + geometry.width * relativeX) * canvas.width / bounds.width);
        const y = Math.round((geometry.y + geometry.height * relativeY) * canvas.height / bounds.height);
        const pixel = canvas.getContext("2d")?.getImageData(x, y, 1, 1).data;
        return pixel && color.every((value, index) => pixel[index] === value);
      }, { geometry, relativeX, relativeY, color });
      await waitForPixel(before.geometry, .25, .5, [230, 25, 25, 255]);
      await waitForPixel(before.geometry, .75, .5, [25, 204, 64, 255]);
      const trigger = page.getByRole("button", { name: "裁剪", exact: true });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "裁剪图片" });
      const preview = dialog.getByRole("img", { name: "color-split.png" });
      await preview.evaluate(image => image.decode());
      const frame = page.getByTestId("board-image-crop-frame");
      const handle = frame.locator('[data-crop-handle="nw"]');
      const bounds = await preview.boundingBox();
      const corner = await handle.boundingBox();
      await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
      await page.mouse.down();
      await page.mouse.move(corner.x + corner.width / 2 + bounds.width / 2, corner.y + corner.height / 2 + bounds.height / 4, { steps: 6 });
      await page.mouse.up();
      assert.ok(Number(await dialog.getByLabel("左侧 (%)").inputValue()) > 45);
      assert.ok(Number(await dialog.getByLabel("顶部 (%)").inputValue()) > 20);
      assert.deepEqual(await getImage(), before);
      const screenshot = join(out, `crop-${width}.png`);
      await page.screenshot({ path: screenshot });
      await dialog.getByRole("button", { name: "应用裁剪" }).click();
      await dialog.waitFor({ state: "hidden" });
      const after = await getImage();
      const crop = after.extensionData.contentObject.crop;
      assert.ok(after.geometry.width < before.geometry.width * .55);
      assert.ok(after.geometry.height < before.geometry.height * .8);
      assert.ok(crop.x > .45 && crop.y > .2);
      await waitForPixel(after.geometry, .5, .5, [25, 204, 64, 255]);
      await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "裁剪");
      await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
      await page.waitForFunction(expected => {
        const current = window.feedbackSnapshot().find(object => object.kind === "image");
        return JSON.stringify(current?.geometry) === JSON.stringify(expected.geometry) &&
          current?.extensionData.contentObject.crop.width === 1;
      }, before);
      await waitForPixel(before.geometry, .25, .5, [230, 25, 25, 255]);
      await trigger.click();
      await dialog.getByLabel("高度 (%)").fill("60");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(await getImage(), before);
      assert.deepEqual(errors, []);
      checks.push({ width, posted, read, crop, screenshot });
      await page.close();
    }
    writeFileSync(join(out, "report.json"), JSON.stringify({ checks }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
