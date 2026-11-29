const { chromium } = require('../../node_modules/playwright-core');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const fs = require('node:fs');
const url = process.env.BOARD_TEST_URL || "http://127.0.0.1:33755";
const out = process.env.BOARD_TEST_OUT || join(tmpdir(), "board-rounds-39-42.json");
const count = Number(process.env.BOARD_TEST_COUNT || 5);
const title = '[data-testid=board-a11y-object-target]';
const input = '[data-testid=board-thinking-editor]';
const expand = '[data-testid=board-inspector-expand]';
const collapse = '[data-testid=board-inspector-collapse]';
const pink = '[data-testid=sticky-quick-color-pink]';
const popover = '[data-testid=board-tool-popover]';
const actionCap = 3000;
const results = [];

async function run() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const screenshotDir = process.env.BOARD_SCREEN_DIR;
  if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });
  await page.addInitScript(() => {
    window.roundTimer = { start: null, events: [] };
    for (const name of ['pointerdown', 'keydown', 'input']) {
      document.addEventListener(name, event => {
        if (!event.isTrusted || !window.roundTimer.armed) return;
        const now = performance.now();
        window.roundTimer.start ??= now;
        window.roundTimer.events.push([event.type, event.key ?? null]);
      }, true);
    }
  });
  async function selected() {
    await page.locator(title).press('Enter');
    await page.locator(input).waitFor();
    await page.waitForFunction(selector => document.activeElement.matches(selector), input);
    await page.keyboard.press('Escape');
    await page.locator(input).waitFor({ state: 'hidden' });
  }
  const focusIs = selector => page.waitForFunction(value => document.activeElement.matches(value), selector, { timeout: actionCap, polling: 8 });
  const model = () => page.evaluate(() => window.feedbackSnapshot()[0]);
  async function arm() {
    await page.evaluate(() => { window.roundTimer.armed = true; });
  }
  for (let i = 0; i < count; i++) for (const round of [39, 40, 41, 42]) {
    const errorCountAtStart = pageErrors.length;
    await page.goto(url + '/audit.html?edge=' + (round === 41 ? 'right&offset' : 'center'));
    await page.locator(title).waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    let facts = {};
    let phase = "setup";
    try {
      if (round === 39) {
        await page.locator(title).press('Enter');
        await focusIs(input);
        await arm();
        phase = 'return focus to the outline';
        await page.keyboard.press('Escape');
        await focusIs(title);
        const closed = await page.locator(input).count() === 0;
        if (!closed || (await model()).text !== 'target') throw Error('Editor and original text did not settle');
        facts = { returnedFocus: await page.locator(title).evaluate(el => document.activeElement === el), textUnchanged: true };
      }
      if (round === 40) {
        await selected();
        const original = (await model()).style.fill;
        await page.getByTestId('board-sticky-style-open').press('Enter');
        await page.locator(pink).press('Enter');
        const after = (await model()).style.fill;
        if (after === original) throw Error('Setup color did not change');
        await arm();
        phase = 'restore the original color';
        await page.keyboard.press('ControlOrMeta+z');
        await page.waitForFunction(value => window.feedbackSnapshot()[0].style.fill === value, original, { polling: 8, timeout: actionCap });
        phase = 'reapply the changed color';
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await page.waitForFunction(value => window.feedbackSnapshot()[0].style.fill === value, after, { polling: 8, timeout: actionCap });
        if (!await page.locator(popover).isVisible() || await page.locator(title).getAttribute('aria-pressed') !== 'true') throw Error('Menu or selection was lost');
        facts = { undoColor: original, redoColor: after, selectionRetained: true, popoverRetained: true };
      }
      if (round === 41) {
        await selected();
        await page.locator(expand).focus();
        await arm();
        phase = 'focus the visible collapse control';
        await page.keyboard.press('Enter');
        await focusIs(collapse);
        const isOnscreen = await page.locator(collapse).evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
        if (!isOnscreen) throw Error('Focused control was clipped or obscured');
        phase = 'restore focus to the expand control';
        await page.keyboard.press('Enter');
        await focusIs(expand);
        facts = { edge: 'right-bottom', visibleFocus: true, expandedAndCollapsedWithKeyboard: true };
      }
      if (round === 42) {
        await selected();
        await page.locator(expand).press('Enter');
        await page.locator('[data-testid=board-widget-advanced-format] summary').press('Enter');
        const metadata = page.getByTestId('board-inspector-metadata');
        await metadata.click();
        const tag = page.getByLabel('新标签', { exact: true });
        const original = JSON.stringify(await model());
        await tag.fill('discarded-tag');
        await arm();
        phase = 'dismiss and reopen without the unsaved draft';
        await page.keyboard.press('Escape');
        await tag.waitFor({ state: 'hidden' });
        await focusIs('[data-testid=board-inspector-metadata]');
        await metadata.press('Enter');
        await tag.waitFor();
        if (await tag.inputValue()) throw Error('Unsaved tag survived dismissal');
        if (JSON.stringify(await model()) !== original) throw Error('Cancelling tag mutated canonical object');
        facts = { tagDisappeared: true, canonicalUnchanged: true };
      }
      const errors = pageErrors.slice(errorCountAtStart);
      if (errors.length) throw Error(errors.join("; "));
      const timer = await page.evaluate(() => ({ ...window.roundTimer, elapsed: performance.now() - window.roundTimer.start }));
      if (!timer.start || timer.elapsed > actionCap) throw Error('Started task exceeded the registered 3s cap');
      results.push({ round, attempt: i+1, success: true, elapsedMs: Math.round(timer.elapsed * 10) / 10, events: timer.events, ...facts });
    } catch (error) {
      const timer = await page.evaluate(() => ({
        ...window.roundTimer,
        focused: document.activeElement?.dataset.testid || document.activeElement?.tagName.toLowerCase(),
      }));
      results.push({
        round, attempt: i + 1, success: false, elapsedMs: null, phase,
        reason: error.message.split("\n")[0], events: timer.events, started: timer.start !== null,
        focused: timer.focused, pageErrors: pageErrors.slice(errorCountAtStart),
      });
    }
    if (i === 0 && screenshotDir) await page.screenshot({ path: join(screenshotDir, `R${round}.png`) });
    fs.writeFileSync(out, JSON.stringify({ device:process.platform, viewport:[1440,900], chromium:browser.version(), results }, null, 2));
  }
  await browser.close();
  const failed = results.filter(result => !result.success);
  if (process.env.BOARD_TEST_BASELINE === "1") {
    process.exitCode = failed.some(result => !result.started || result.pageErrors.length) ? 1 : 0;
  } else if (failed.length) {
    process.exitCode = 1;
  }
  console.log(`${results.length - failed.length}/${results.length} complete; ${out}`);
}
run().catch(error => { console.error(error); process.exit(1); });
