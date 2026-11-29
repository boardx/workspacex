const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const baseUrl = process.env.BOARD_ROUNDS_URL || 'http://127.0.0.1:33755';
const mode = process.env.BOARD_ROUNDS_MODE || 'after';
const out = process.env.BOARD_ROUNDS_OUT || '/private/tmp/board-r51-54-' + mode;
const viewport = { width: 1440, height: 900 };
const limits = { 51: 1400, 52: 1200, 53: 700, 54: 1100 };

async function worldPan(page) {
  return page.getByTestId('board-minimap').evaluate(map => {
    const object = map.querySelector('rect:not([data-testid])');
    const viewportRect = map.querySelector('[data-testid="board-minimap-viewport"]');
    const scale = Number(viewportRect.getAttribute('width')) / innerWidth;
    const coordinate = axis => (Number(viewportRect.getAttribute(axis)) - Number(object.getAttribute(axis))) / scale;
    return { x: coordinate('x'), y: coordinate('y') };
  });
}

async function attempt(page, row) {
  const get = id => page.getByTestId(id);
  const render = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const docs = () => page.evaluate(() => window.feedbackSnapshot());
  await page.goto(baseUrl + '/audit.html?kind=sticky', { waitUntil: 'domcontentloaded' });
  await get('board-zoom-menu').waitFor();
  await get('board-a11y-object-target').waitFor({ state: 'attached' });
  await render();
  const zoom = () => get('board-zoom-value').textContent();
  assert.equal(await zoom(), '100%');

  const open = get('board-overview-fit');
  const map = get('board-minimap');
  if (row.round >= 53) {
    await open.click();
    await map.focus();
    assert.equal(await map.evaluate(node => node === document.activeElement), true);
  }
  const documentBefore = await docs();
  const startPan = row.round === 54 ? await worldPan(page) : null;
  await page.evaluate(() => {
    const start = event => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      window.navigationRoundStart ??= event.timeStamp;
    };
    addEventListener('pointerdown', start, true);
    addEventListener('keydown', start, true);
  });

  const increaseFromMenu = async () => {
    await get('board-zoom-menu').click();
    await get('board-zoom-in').click();
  };
  if (row.round === 51) {
    for (let i = 0; i < 3; i++) {
      if (mode === 'before') await increaseFromMenu();
      else await get('board-zoom-direct-in').click();
    }
    assert.equal(await zoom(), '130%');
    row.actions = mode === 'before' ? 6 : 3;
  } else if (row.round === 52) {
    if (mode === 'before') {
      for (let i = 0; i < 5; i++) await increaseFromMenu();
    } else {
      await get('board-zoom-menu').click();
      await get('board-zoom-preset-150').click();
    }
    assert.equal(await zoom(), '150%');
    row.actions = mode === 'before' ? 10 : 2;
  } else if (row.round === 53) {
    await page.keyboard.press('Escape');
    await render();
    row.mapClosed = await map.count() === 0;
    row.focusRestored = await open.evaluate(node => node === document.activeElement);
    assert.equal(await zoom(), '100%');
    assert(row.mapClosed && row.focusRestored, 'Escape did not close the minimap and return trigger focus');
    row.actions = 1;
  } else {
    const repetitions = mode === 'before' ? 12 : 3;
    const key = mode === 'before' ? 'ArrowRight' : 'Shift+ArrowRight';
    for (let i = 0; i < repetitions; i++) await page.keyboard.press(key);
    await render();
    const endPan = await worldPan(page);
    row.worldDelta = { x: Math.round(endPan.x - startPan.x), y: Math.round(endPan.y - startPan.y) };
    assert.deepEqual(row.worldDelta, { x: 960, y: 0 });
    assert.equal(await zoom(), '100%');
    row.actions = repetitions;
  }
  assert.deepEqual(await docs(), documentBefore);
  assert.deepEqual(row.errors, []);
  row.elapsedMs = Math.round(await page.evaluate(() => performance.now() - window.navigationRoundStart));
  assert(row.elapsedMs > 0);
}

async function narrowControls(browser) {
  const results = [];
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto(baseUrl + '/audit.html?kind=sticky', { waitUntil: 'domcontentloaded' });
      const ids = ['board-overview-fit', 'board-zoom-direct-out', 'board-zoom-menu', 'board-zoom-direct-in', 'board-zoom-fit-board'];
      for (const id of ids) await page.getByTestId(id).waitFor();
      for (const font of [16, 32, 64]) {
        await page.evaluate(fontSize => { document.documentElement.style.fontSize = fontSize + 'px'; }, font);
        const bounds = await Promise.all(ids.map(id => page.getByTestId(id).boundingBox()));
        for (const box of bounds) {
          assert(box.width >= 44 && box.height >= 44, JSON.stringify({ width, font, box }));
          assert(box.x >= 0 && box.x + box.width <= width, JSON.stringify({ width, font, box }));
        }
        assert(bounds.every((box, index) => index === 0 || box.x >= bounds[index - 1].x + bounds[index - 1].width),
          JSON.stringify({ width, font, bounds }));
        results.push({ width, font, bounds });
        await page.screenshot({ path: join(out, 'navigation-' + width + '-' + font + '.png'), animations: 'disabled' });
      }
    } finally {
      await page.close();
    }
  }
  return results;
}

async function main() {
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch();
  const rows = [];
  let narrow = null;
  try {
    if (mode === 'after') narrow = await narrowControls(browser);
    for (const round of Object.keys(limits).map(Number)) {
      for (let trial = 0; trial <= 5; trial++) {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(8000);
        page.setDefaultNavigationTimeout(30000);
        const row = { round, trial, errors: [] };
        page.on('pageerror', error => row.errors.push(error.message));
        try {
          await attempt(page, row);
          row.success = true;
        } catch (error) {
          row.success = false;
          row.failure = error.message;
        } finally {
          if (trial === 1) await page.screenshot({ path: join(out, 'r' + round + '.png'), animations: 'disabled' });
          if (trial > 0) rows.push(row);
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  const summaries = Object.entries(limits).map(([key, budget]) => {
    const round = Number(key);
    const samples = rows.filter(row => row.round === round);
    const successful = samples.filter(row => row.success);
    const times = successful.map(row => row.elapsedMs).sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const medianMs = times.length ? (times[middle] + times[Math.ceil(times.length / 2) - 1]) / 2 : null;
    return { round, successful: successful.length, trials: samples.length, medianMs, budget };
  });
  const report = { mode, viewport, chromium: browser.version(), narrow, summaries, rows };
  await writeFile(join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(summaries));
  if (mode === 'after' && summaries.some(s => s.successful !== 5 || s.medianMs > s.budget)) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
