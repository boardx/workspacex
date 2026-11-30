const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const baseUrl = process.env.BOARD_ROUNDS_URL || 'http://127.0.0.1:33755';
const mode = process.env.BOARD_ROUNDS_MODE || 'after';
const output = process.env.BOARD_ROUNDS_OUT || '/private/tmp/board-perf-r91-94-' + mode;
const phrase = 'abcdefghijklmnopqrstuvwx';
const budgets = {
  91: { responseMs: 140, reads: 2, workMetric: 'idleAnchorReads' },
  92: { responseMs: 100, reads: 1, workMetric: 'idleHeightReservations' },
  93: { responseMs: 140, reads: 3, workMetric: 'burstAnchorReads' },
  94: { responseMs: 60, reads: 1, workMetric: 'shortcutPathReads' },
};

const percentile = (numbers, part) => {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  return rounded(sorted[Math.ceil(part * sorted.length) - 1]);
};
const rounded = value => Math.round(value * 10) / 10;

function installInstrumentation() {
  const current = { phase: '', anchor: '', reads: 0, reservations: 0, pathReads: 0, started: null, ready: null, latencies: [] };
  window.boardPerf = current;
  function untilReady(expectedPhase, condition) {
    const read = () => {
      if (current.phase !== expectedPhase || performance.now() - current.started > 2000) return;
      if (condition()) current.ready = performance.now();
      else requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }
  const bounds = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    if (current.phase === 'reads' && this.getAttribute('data-testid') === current.anchor) current.reads++;
    return bounds.call(this);
  };
  const eventPath = Event.prototype.composedPath;
  Event.prototype.composedPath = function () {
    if (current.phase === 'typing' && this.currentTarget === window && this.type === 'keydown' &&
        this.target?.getAttribute?.('data-testid') === 'board-thinking-editor' && /^[a-x]$/.test(this.key)) current.pathReads++;
    return eventPath.call(this);
  };
  window.addEventListener('board-inspector-space', event => {
    if (current.phase === 'reservations' && event.detail?.trigger?.getAttribute('data-testid') === current.anchor) current.reservations++;
  });
  document.addEventListener('pointerdown', event => {
    if (current.phase === 'opening' && event.target?.closest('[data-testid="' + current.anchor + '"]')) {
      current.started ??= event.timeStamp;
      if (current.anchor === 'board-add-connector') untilReady('opening', anchoredDock);
    }
  }, true);
  document.addEventListener('focusin', event => {
    if (current.phase === 'opening' && current.anchor === 'board-help-open' && current.started !== null &&
        event.target?.getAttribute?.('data-testid') === 'board-help-search') current.ready ??= event.timeStamp;
  }, true);
  document.addEventListener('wheel', event => {
    if (current.phase !== 'panning' || current.started !== null) return;
    current.started = event.timeStamp;
    untilReady('panning', () => {
      const trigger = document.querySelector('[data-testid="board-connector-pattern-open"]')?.getBoundingClientRect();
      return trigger && Math.abs(trigger.y - current.beforeY) > 1 && anchoredPopover();
    });
  }, true);
  document.addEventListener('keydown', event => {
    if (current.phase === 'typing' && event.target?.getAttribute?.('data-testid') === 'board-thinking-editor' &&
        /^[a-x]$/.test(event.key)) current.started = event.timeStamp;
  }, true);
  document.addEventListener('input', event => {
    if (current.phase !== 'typing' || event.target?.getAttribute?.('data-testid') !== 'board-thinking-editor' || current.started === null) return;
    const started = current.started;
    requestAnimationFrame(() => current.latencies.push(performance.now() - started));
  }, true);
}

function sampleFrames(page, count) {
  return page.evaluate(total => new Promise(resolve => {
    const times = [];
    const next = stamp => {
      times.push(stamp);
      if (times.length < total + 1) requestAnimationFrame(next);
      else resolve(times.slice(1).map((time, index) => time - times[index]));
    };
    requestAnimationFrame(next);
  }), count);
}

function anchoredPopover() {
  const panel = document.querySelector('[data-testid="board-tool-popover"]');
  const trigger = document.querySelector('[data-testid="board-connector-pattern-open"]');
  if (!panel || !trigger || getComputedStyle(panel).visibility === 'hidden') return false;
  const box = panel.getBoundingClientRect();
  const target = trigger.getBoundingClientRect();
  if (box.width === 0 || box.x < 0 || box.right > innerWidth || box.y < 0 || box.bottom > innerHeight) return false;
  const gap = Math.min(Math.abs(box.bottom - target.top), Math.abs(box.top - target.bottom));
  return gap >= 6 && gap <= 10;
}

function anchoredDock() {
  const anchor = document.querySelector('[data-testid="board-add-connector"]');
  const dock = document.querySelector('[data-testid="board-creation-dock"]');
  const panel = document.querySelector('[data-testid="board-tool-picker"]');
  if (!anchor || !dock || !panel) return false;
  const box = panel.getBoundingClientRect();
  const position = anchor.getBoundingClientRect();
  const expectedLeft = Math.max(16, Math.min(innerWidth - box.width - 16, position.left + position.width / 2 - box.width / 2));
  return Math.abs(box.x - expectedLeft) <= 1 && Math.abs(dock.getBoundingClientRect().top - box.bottom - 8) <= 1
    && box.left >= 15 && box.right <= innerWidth - 15 && box.top >= 0;
}

async function attempt(page, row) {
  const get = id => page.getByTestId(id);
  const docs = () => page.evaluate(() => window.feedbackSnapshot());
  const targetKind = row.round === 92 ? 'connector' : 'sticky';
  await page.goto(baseUrl + '/audit.html?kind=' + targetKind, { waitUntil: 'domcontentloaded' });
  await get('board-help-open').waitFor();
  await get('board-a11y-object-target').waitFor({ state: 'attached' });
  await sampleFrames(page, 2);
  const original = await docs();
  if (row.round === 91) {
    await page.evaluate(() => Object.assign(window.boardPerf, { phase: 'opening', anchor: 'board-help-open' }));
    await get('board-help-open').click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'board-help-search');
    row.responseMs = await page.evaluate(() => window.boardPerf.ready === null ? null : window.boardPerf.ready - window.boardPerf.started);
    await sampleFrames(page, 6);
    await page.evaluate(() => Object.assign(window.boardPerf, { phase: 'reads', reads: 0 }));
    row.frameMs = await sampleFrames(page, 30);
    row.idleAnchorReads = await page.evaluate(() => window.boardPerf.reads);
    assert(await get('board-help-search').isVisible());
  } else if (row.round === 92) {
    const target = get('board-a11y-object-target');
    await target.focus();
    await target.press('Enter');
    const trigger = get('board-connector-pattern-open');
    await trigger.click();
    await page.waitForFunction(anchoredPopover);
    await sampleFrames(page, 6);
    const before = await trigger.boundingBox();
    await page.mouse.move(100, 350);
    await page.evaluate(beforeY => Object.assign(window.boardPerf, { phase: 'panning', started: null, ready: null, beforeY }), before.y);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(baseline => {
      const trigger = document.querySelector('[data-testid="board-connector-pattern-open"]')?.getBoundingClientRect();
      return trigger && Math.abs(trigger.y - baseline) > 1;
    }, before.y);
    await page.waitForFunction(anchoredPopover);
    await page.waitForFunction(() => typeof window.boardPerf.ready === 'number');
    row.responseMs = await page.evaluate(() => window.boardPerf.ready === null ? null : window.boardPerf.ready - window.boardPerf.started);
    await sampleFrames(page, 6);
    await page.evaluate(() => Object.assign(window.boardPerf, { phase: 'reservations', anchor: 'board-connector-pattern-open' }));
    row.frameMs = await sampleFrames(page, 30);
    row.idleHeightReservations = await page.evaluate(() => window.boardPerf.reservations);
    assert(await get('board-tool-popover').isVisible());
  } else if (row.round === 93) {
    const trigger = get('board-add-connector');
    await trigger.scrollIntoViewIfNeeded();
    await page.evaluate(() => Object.assign(window.boardPerf, { phase: 'opening', anchor: 'board-add-connector' }));
    await trigger.click();
    await page.waitForFunction(anchoredDock);
    await page.waitForFunction(() => typeof window.boardPerf.ready === 'number');
    row.responseMs = await page.evaluate(() => window.boardPerf.ready === null ? null : window.boardPerf.ready - window.boardPerf.started);
    await sampleFrames(page, 6);
    const scroller = trigger.locator('..');
    const beforeScroll = await scroller.evaluate(node => node.scrollLeft);
    const scrollBox = await scroller.boundingBox();
    await page.mouse.move(scrollBox.x + 40, scrollBox.y + scrollBox.height / 2);
    await page.mouse.wheel(-110, 0);
    await page.waitForFunction(before => document.querySelector('[data-testid="board-add-connector"]')?.parentElement?.scrollLeft < before - 1, beforeScroll);
    await page.waitForFunction(anchoredDock);
    await sampleFrames(page, 4);
    const frameWindow = sampleFrames(page, 3);
    await scroller.evaluate(node => {
      Object.assign(window.boardPerf, { phase: 'reads', reads: 0 });
      // Stress only the application invalidation workload, after real wheel input.
      for (let n = 0; n < 12; n++) {
        node.dispatchEvent(new Event('scroll'));
        window.dispatchEvent(new Event('resize'));
      }
    });
    row.frameMs = await frameWindow;
    row.burstAnchorReads = await page.evaluate(() => window.boardPerf.reads);
    await page.waitForFunction(anchoredDock);
  } else {
    const target = get('board-a11y-object-target');
    await target.focus();
    await target.press('Enter');
    const editor = get('board-thinking-editor');
    await editor.waitFor();
    await editor.press('ControlOrMeta+a');
    await page.evaluate(() => Object.assign(window.boardPerf, { phase: 'typing' }));
    const frameWindow = sampleFrames(page, 12);
    await page.keyboard.type(phrase);
    await sampleFrames(page, 3);
    assert.equal(await editor.inputValue(), phrase);
    const stats = await page.evaluate(() => ({ reads: window.boardPerf.pathReads, latencies: window.boardPerf.latencies }));
    assert.equal(stats.latencies.length, phrase.length);
    row.shortcutPathReads = stats.reads;
    row.frameMs = await frameWindow;
    row.inputToFrameMs = stats.latencies;
    row.responseMs = percentile(stats.latencies, .95);
    await editor.press('ControlOrMeta+Enter');
    await page.waitForFunction(text => window.feedbackSnapshot().some(row => row.id === 'target' && row.text === text), phrase);
    assert.equal((await docs()).length, original.length);
  }
  if (row.round !== 94) assert.deepEqual(await docs(), original);
  assert(Number.isFinite(row.responseMs) && row.responseMs >= 0);
  assert.deepEqual(row.errors, []);
}

async function run() {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch();
  const rows = [];
  try {
    for (const round of Object.keys(budgets).map(Number)) {
      for (let trial = 0; trial <= 5; trial++) {
        const viewport = { width: round === 93 ? 390 : 1440, height: 900 };
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(4500);
        page.setDefaultNavigationTimeout(30000);
        await page.addInitScript({
          content: [anchoredPopover.toString(), anchoredDock.toString(), '(' + installInstrumentation.toString() + ')();'].join('\n'),
        });
        const row = { round, trial, viewport, errors: [] };
        page.on('pageerror', error => row.errors.push(error.message));
        try {
          await attempt(page, row);
          row.success = true;
        } catch (error) {
          row.success = false;
          row.failure = error.message;
        } finally {
          if (trial === 1) await page.screenshot({ path: join(output, 'r' + round + '.png'), animations: 'disabled' });
          if (trial > 0) rows.push(row);
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  const summaries = Object.entries(budgets).map(([key, budget]) => {
    const round = Number(key);
    const samples = rows.filter(row => row.round === round);
    const successful = samples.filter(row => row.success);
    const response = successful.map(row => row.responseMs);
    const work = successful.map(row => row[budget.workMetric]);
    return {
      round, successful: successful.length, trials: samples.length, budget,
      medianMs: percentile(response, .5), p95Ms: percentile(response, .95),
      frameP95Ms: percentile(successful.flatMap(row => row.frameMs), .95),
      workMedian: percentile(work, .5), workP95: percentile(work, .95),
    };
  });
  await writeFile(join(output, 'results.json'), JSON.stringify({ mode, chromium: browser.version(), summaries, rows }, null, 2) + '\n');
  console.log(JSON.stringify(summaries));
  if (mode === 'after' && summaries.some(s => s.successful !== 5 || s.p95Ms > s.budget.responseMs || s.workP95 > s.budget.reads)) process.exitCode = 1;
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
