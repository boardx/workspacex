const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const origin = process.env.BOARD_AUDIT_URL || "http://127.0.0.1:33755";

async function run(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  const tests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  const id = name => page.getByTestId(name);
  const board = id("collaborative-editor");
  const snapshot = () => page.evaluate(() => window.feedbackSnapshot());

  async function open(kind) {
    await page.goto(`${origin}/audit.html?kind=${kind}`);
    await id("board-tool-select").waitFor();
  }

  try {
    await open("connector");
    await id("board-a11y-object-target").press("Enter");
    await board.focus();
    await page.keyboard.press("Tab");
    assert.equal(await board.evaluate(el => el === document.activeElement), false, "Tab must leave a selected connector");
    assert.equal((await snapshot()).length, 1);
    tests.push("unsupported continuation leaves native tab order");

    await open("sticky");
    await board.focus();
    await page.keyboard.press("l");
    assert.equal(await id("board-add-connector").getAttribute("aria-keyshortcuts"), "L");
    assert.equal(await id("board-add-connector").getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await id("board-tool-select").getAttribute("aria-pressed"), "true");
    tests.push("L announces and activates connector; Escape resets placement");

    await id("board-a11y-object-target").press("Enter");
    await page.keyboard.press("Escape");
    await board.focus();
    await page.evaluate(() => {
      window.observedBoardKeys = [];
      window.addEventListener("keydown", event => {
        window.observedBoardKeys.push({ key: event.key, prevented: event.defaultPrevented });
      });
    });
    for (const letter of ["c", "v", "d"]) {
      await page.keyboard.press(`Control+Shift+${letter.toUpperCase()}`);
      assert.equal(await page.evaluate(() => window.observedBoardKeys.at(-1).prevented), false);
    }
    assert.equal((await snapshot()).length, 1, "Browser-reserved chords must not change the board");
    await page.keyboard.press("Meta+d");
    assert.equal((await snapshot()).length, 2);
    await page.keyboard.press("Meta+z");
    assert.equal((await snapshot()).length, 1);
    await page.keyboard.press("Meta+Shift+Z");
    assert.equal((await snapshot()).length, 2);
    tests.push("browser chords untouched; duplicate, undo and redo work");

    await id("board-a11y-object-target").press("Enter");
    const editor = id("board-thinking-editor");
    await editor.waitFor();
    await editor.press("End");
    await editor.press("Backspace");
    assert.equal((await snapshot()).length, 2, "Backspace in an editor must not delete an object");
    await editor.press("Escape");
    await board.focus();
    await page.keyboard.press("Backspace");
    assert.equal((await snapshot()).length, 1);
    await page.keyboard.press("Meta+z");
    assert.equal((await snapshot()).length, 2);
    tests.push("Backspace edits text or deletes a canvas selection according to focus");

    await id("board-zoom-menu").focus();
    await page.keyboard.press("Enter");
    await id("board-zoom-content").waitFor();
    await page.waitForFunction(() => document.activeElement.closest('[role="menu"]') &&
      document.activeElement.getAttribute("role")?.startsWith("menuitem"));
    const beforeFocus = await page.evaluate(() => document.activeElement.textContent);
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(previous => document.activeElement.closest('[role="menu"]') &&
      document.activeElement.textContent !== previous, beforeFocus);
    await page.keyboard.press("Escape");
    await id("board-zoom-content").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "board-zoom-menu");
    tests.push("native menu Enter, ArrowDown and Escape preserve focus");

    await board.focus();
    await page.keyboard.press("?");
    const lookup = id("board-help-search");
    await lookup.waitFor();
    assert.equal(await lookup.evaluate(el => el === document.activeElement), true);
    assert((await id("board-help-shortcut").count()) >= 28, "Tool, editing and navigation commands are listed");
    await lookup.fill("复制为新对象");
    assert.equal(await id("board-help-shortcut").count(), 1);
    assert.match(await id("board-help-shortcut").innerText(), /Ctrl \+ D/);
    await page.keyboard.press("Escape");
    await lookup.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "collaborative-editor");
    tests.push("searchable keyboard reference and focus return");
    assert.deepEqual(errors, []);
    return { width, tests };
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const results = [];
    for (const width of [1440, 390]) results.push(await run(browser, width));
    console.log(JSON.stringify({ chromium: browser.version(), results }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
