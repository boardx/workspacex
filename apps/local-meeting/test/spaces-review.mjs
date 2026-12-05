import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const require = createRequire(new URL("../../web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const url = process.env.WSX_MEETING_URL ?? "http://127.0.0.1:3336";
const round = Number(process.env.WSX_DESIGN_ROUND ?? 5);
const output = process.env.WSX_DESIGN_EVIDENCE;
const browser = await chromium.launch({ executablePath: process.env.WSX_CHROMIUM_PATH });
const report = { round, layouts: [], checks: [] };
const sizes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
try {
  if (output) await mkdir(output, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  const canvas = page.locator("#space-canvas");
  const menu = page.getByRole("navigation", { name: "空间选择" });
  const frames = new Set();
  for (const index of sizes) {
    const item = menu.locator(`button[data-space="${index}"]`);
    await item.click();
    await page.waitForFunction((id) => document.querySelector("#space-canvas")?.dataset.space === String(id), index);
    const frame = await canvas.evaluate((node, previous) => new Promise((resolve) => {
      const observe = () => {
        const image = node.toDataURL();
        if (image !== previous && node.getContext("2d").getImageData(0, 0, 1, 1).data[3]) resolve(image);
        else requestAnimationFrame(observe);
      };
      observe();
    }), [...frames].at(-1));
    frames.add(frame);
    report.layouts.push(await page.getByRole("heading", { level: 1 }).innerText());
    if (output) await canvas.screenshot({ path: join(output, `${index}.png`) });
  }
  assert.equal(frames.size, 10);
  report.checks.push("10 distinct Chromium renderings");
  if (round >= 2) {
    const pixelBefore = await canvas.evaluate((node) => node.toDataURL());
    await page.getByRole("button", { name: "工作面视角" }).click();
    assert.equal(await canvas.getAttribute("data-view"), "work");
    await page.waitForFunction((before) => document.querySelector("#space-canvas").toDataURL() !== before, pixelBefore);
    if (output) await canvas.screenshot({ path: join(output, "work-surface.png") });
    await canvas.press("ArrowRight");
    assert.equal(await canvas.getAttribute("data-view"), "custom");
    await page.getByRole("button", { name: "回到全景" }).click();
    assert.equal(await canvas.getAttribute("data-view"), "overview");
    await page.waitForFunction((before) => document.querySelector("#space-canvas").toDataURL() === before, pixelBefore);
    report.checks.push("work surface preset, keyboard orbit and reset");
  }
  if (round >= 3) {
    const guest = await browser.newPage();
    for (const [tab, name] of [[page, "甲"], [guest, "乙"]]) {
      if (tab === guest) await tab.goto(url);
      await tab.getByLabel("你的名字").fill(name);
      await tab.getByRole("button", { name: "加入会议" }).click();
      await tab.getByRole("button", { name: "举手", exact: true }).waitFor();
    }
    await guest.getByRole("button", { name: "举手", exact: true }).click();
    await page.getByText("1. 乙", { exact: true }).waitFor();
    await page.getByRole("button", { name: "举手", exact: true }).click();
    await guest.getByText("2. 甲", { exact: true }).waitFor();
    await guest.getByRole("button", { name: "放下手" }).click();
    await page.getByText("1. 甲", { exact: true }).waitFor();
    assert.equal(await page.locator(".seat:visible").count(), 2);
    report.checks.push("two clients share an ordered hand queue and hide vacant seats");
    if (round >= 4) {
      const active = await canvas.getAttribute("data-space");
      const next = (Number(active) + 1) % 10;
      const option = menu.locator(`button[data-space="${next}"]`);
      await option.click();
      assert.equal(await canvas.getAttribute("data-space"), String(next));
      assert.equal(await guest.locator("#space-canvas").getAttribute("data-space"), active);
      if (output) await page.screenshot({ path: join(output, "local-preview.png"), fullPage: true });
      await page.getByRole("button", { name: "返回会议空间" }).click();
      assert.equal(await canvas.getAttribute("data-space"), active);
      await option.click();
      await page.getByRole("button", { name: "同步到会议" }).click();
      await guest.waitForFunction((id) => document.querySelector("#space-canvas").dataset.space === String(id), next);
      report.checks.push("preview remains local until explicit room sync");
    }
    await guest.close();
  }
  if (round >= 5) {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 820 }, reducedMotion: "reduce" });
    await mobile.goto(url);
    await mobile.getByRole("button", { name: "工作面视角" }).waitFor();
    const choose = mobile.getByRole("button", { name: "选择空间" });
    assert.equal(await choose.getAttribute("aria-expanded"), "false");
    await choose.click();
    await mobile.getByRole("navigation", { name: "空间选择" }).locator('button[data-space="5"]').click();
    await mobile.getByRole("heading", { name: "专注间" }).waitFor();
    assert.equal(await choose.getAttribute("aria-expanded"), "false");
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 390);
    const mobileCanvas = mobile.locator("#space-canvas");
    await mobileCanvas.press("Home");
    await mobile.waitForTimeout(180);
    const repaint = await mobileCanvas.getAttribute("data-frames");
    await mobile.waitForTimeout(180);
    assert.equal(await mobileCanvas.getAttribute("data-frames"), repaint);
    if (output) await mobile.screenshot({ path: join(output, "mobile.png"), fullPage: true });
    report.checks.push("390 px compact chooser, keyboard reset, no idle repaint");
  }
  assert.deepEqual(errors, []);
  if (output) {
    await page.screenshot({ path: join(output, "desktop.png"), fullPage: true });
    await writeFile(join(output, "checks.json"), JSON.stringify(report, null, 2) + "\n");
  }
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
