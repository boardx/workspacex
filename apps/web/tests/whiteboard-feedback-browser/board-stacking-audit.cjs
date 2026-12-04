const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.BOARD_AUDIT_URL || "http://127.0.0.1:33755";
const yellow = [255, 233, 154, 255];
const blue = [150, 197, 255, 255];

async function run(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const editor = page.getByTestId("collaborative-editor");
  const canvas = page.getByTestId("board-fabric-surface").locator("canvas.lower-canvas");
  const tests = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  const row = id => page.getByTestId(`board-a11y-object-${id}`);
  const snapshot = () => page.evaluate(() => window.feedbackSnapshot());
  const y = 440;
  const x = (width - 180) / 2;
  const overlap = x + 100;
  const pixel = (atX, atY) => canvas.evaluate((element, point) => {
    const bounds = element.getBoundingClientRect();
    return [...element.getContext("2d").getImageData(
      Math.round((point.x - bounds.x) * element.width / bounds.width),
      Math.round((point.y - bounds.y) * element.height / bounds.height), 1, 1).data];
  }, { x: atX, y: atY });
  async function expectColor(color, atX = overlap, atY = y) {
    await page.waitForFunction(({ atX, atY, color }) => {
      const element = document.querySelector('[data-testid="board-fabric-surface"] canvas.lower-canvas');
      if (!element) return false;
      const bounds = element.getBoundingClientRect();
      return [...element.getContext("2d").getImageData(
        Math.round((atX - bounds.x) * element.width / bounds.width),
        Math.round((atY - bounds.y) * element.height / bounds.height), 1, 1).data]
        .every((component, index) => component === color[index]);
    }, { atX, atY, color }).catch(async error => {
      throw new Error(`Canvas overlap expected ${color}, sampled ${await pixel(atX, atY)}`, { cause: error });
    });
  }
  async function open() {
    await page.goto(`${origin}/audit.html?kind=stacking-overlap`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await row("z-yellow").waitFor({ state: "attached" });
    await expectColor(blue);
  }
  async function clearSelection() {
    await page.mouse.click(x, y + 170);
    assert.equal(await page.getByTestId("board-a11y-selection-announcement").textContent(), "未选择对象");
  }
  async function selectYellow() {
    await page.mouse.click(x + 35, y);
    assert.equal(await row("z-yellow").getAttribute("aria-pressed"), "true");
  }

  try {
    await open();
    await selectYellow();
    await page.getByRole("button", { name: "复制对象", exact: true }).click();
    const [duplicate] = (await snapshot()).filter(item => !["z-yellow", "a-blue"].includes(item.id));
    assert(duplicate);
    await clearSelection();
    await expectColor(yellow);
    await page.mouse.click(overlap, y);
    assert.equal(await row(duplicate.id).getAttribute("aria-pressed"), "true");
    tests.push("toolbar duplicate renders and receives pointer hits above the overlapping sticky");

    await open();
    await selectYellow();
    await editor.focus();
    await page.keyboard.press("Control+c");
    assert.equal((await snapshot()).length, 2);
    await page.keyboard.press("Control+v");
    await page.keyboard.press("Control+v");
    const repeated = (await snapshot()).filter(item => !["z-yellow", "a-blue"].includes(item.id));
    assert.equal(repeated.length, 2);
    assert(repeated.every(item => item.zIndex > 0));
    assert.notEqual(repeated[0].zIndex, repeated[1].zIndex);
    await clearSelection();
    await expectColor(yellow);
    await editor.focus();
    await page.keyboard.press("Control+z");
    await expectColor(yellow);
    await page.keyboard.press("Control+z");
    await expectColor(blue);
    await page.keyboard.press("Control+Shift+z");
    await expectColor(yellow);
    tests.push("copy, repeat paste, undo and redo change the visible overlap in order");

    await open();
    await selectYellow();
    await editor.focus();
    await page.keyboard.press("Control+ArrowUp");
    await clearSelection();
    await expectColor(yellow);
    await page.mouse.click(overlap, y);
    assert.equal(await row("z-yellow").getAttribute("aria-pressed"), "true");
    tests.push("bring-to-front agrees with legacy visual ordering and hit testing");

    if (width >= 1000) {
      await open();
      await page.keyboard.down("Alt");
      await page.mouse.move(x + 35, y);
      await page.mouse.down();
      await page.mouse.move(x + 90, y + 10, { steps: 8 });
      await page.mouse.up();
      await page.keyboard.up("Alt");
      const copy = (await snapshot()).find(item => !["z-yellow", "a-blue"].includes(item.id));
      assert(copy);
      assert(copy.zIndex > 0);
      assert.equal(copy.geometry.x, x + 55);
      await clearSelection();
      await expectColor(yellow);
      tests.push("Alt-drag commits a frontmost copy at the pointer offset");
    }
    assert.deepEqual(errors, []);
    return { width, tests };
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 390]) console.log(JSON.stringify(await run(browser, width)));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
