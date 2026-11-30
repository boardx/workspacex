const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const baseUrl = process.env.BOARD_ROUNDS_URL || 'http://127.0.0.1:33755';
const mode = process.env.BOARD_ROUNDS_MODE || 'after';
const output = process.env.BOARD_ROUNDS_OUT || '/private/tmp/board-r71-74-' + mode;
const viewport = { width: 1440, height: 900 };
const budgets = { 71: 1200, 72: 850, 73: 1200, 74: 1400 };

async function readCamera(page, surfaceZoom, geometry) {
  const zoom = Number((await surfaceZoom.textContent()).replace('%', '')) / 100;
  return page.getByTestId('board-minimap').evaluate((map, data) => {
    const reference = map.querySelector('rect:not([data-testid])');
    const viewport = map.querySelector('[data-testid="board-minimap-viewport"]');
    const frame = document.querySelector('[data-testid="collaborative-editor"]');
    const scale = Number(viewport.getAttribute('width')) / frame.clientWidth * data.zoom;
    const left = data.geometry.x + (Number(viewport.getAttribute('x')) - Number(reference.getAttribute('x'))) / scale;
    const top = data.geometry.y + (Number(viewport.getAttribute('y')) - Number(reference.getAttribute('y'))) / scale;
    return { zoom: data.zoom, x: Math.round(-left * data.zoom), y: Math.round(-top * data.zoom) };
  }, { zoom, geometry });
}

async function attempt(page, record) {
  const get = id => page.getByTestId(id);
  const docs = () => page.evaluate(() => window.feedbackSnapshot());
  const render = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.goto(baseUrl + '/audit.html?kind=sticky', { waitUntil: 'domcontentloaded' });
  await get('board-a11y-object-target').waitFor({ state: 'attached' });
  await get('board-help-open').waitFor();
  await render();

  const help = get('board-help-open');
  const search = get('board-help-search');
  const zoomTrigger = get('board-zoom-menu');
  const zoomValue = get('board-zoom-value');
  const boardControl = get('board-tool-select');
  const original = await docs();
  let previousView;
  if (record.round === 72) await boardControl.focus();
  if (record.round >= 73) {
    await zoomTrigger.click();
    await get('board-zoom-preset-150').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="board-zoom-value"]').textContent === '150%');
  }
  if (record.round === 74) {
    await page.mouse.move(400, 350);
    await page.mouse.wheel(280, 190);
    await render();
    await get('board-overview-fit').click();
    await get('board-minimap').waitFor();
    previousView = await readCamera(page, zoomValue, original[0].geometry);
    assert.notEqual(previousView.x, 0);
    assert.notEqual(previousView.y, 0);
  }

  await page.evaluate(() => {
    const start = event => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      window.helpNavigationStarted ??= event.timeStamp;
    };
    addEventListener('pointerdown', start, true);
    addEventListener('keydown', start, true);
  });

  if (record.round === 71) {
    await help.click();
    const body = page.getByRole('dialog', { name: '白板帮助' });
    await body.waitFor();
    assert.equal(await search.count(), 1, 'Help offers a static shortcut list with no search');
    await search.fill('连接');
    const matching = body.getByTestId('board-help-shortcut');
    assert.equal(await matching.count(), 1);
    record.result = await matching.textContent();
    assert.match(record.result, /连接线\s*L/);
  } else if (record.round === 72) {
    await page.keyboard.press('?');
    await render();
    record.opened = await search.count() > 0;
    assert(record.opened, 'The question mark does not open Board help');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'board-help-search');
    if (record.trial === 0) await page.screenshot({ path: join(output, 'r72-open.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await search.waitFor({ state: 'hidden' });
    const restored = () => document.activeElement?.getAttribute('data-testid') === 'board-tool-select';
    await page.waitForFunction(restored);
    record.focusRestored = true;
  } else if (record.round === 73) {
    await zoomTrigger.click();
    const checked = page.getByRole('menuitemradio', { checked: true });
    assert.equal(await checked.count(), 1, 'The current zoom preset is not marked in the menu');
    assert.equal(await checked.textContent(), '150%');
    await get('board-zoom-preset-200').click();
    assert.equal(await zoomValue.textContent(), '200%');
    await zoomTrigger.click();
    assert.equal(await checked.count(), 1);
    assert.equal(await checked.textContent(), '200%');
    record.current = await checked.textContent();
  } else {
    await get('board-zoom-fit-board').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="board-zoom-value"]').textContent !== '150%');
    await zoomTrigger.click();
    const restore = get('board-zoom-restore-view');
    assert.equal(await restore.count(), 1, 'No menu command restores the view before fit');
    await restore.click();
    await render();
    record.beforeFit = previousView;
    record.restored = await readCamera(page, zoomValue, original[0].geometry);
    assert.deepEqual(record.restored, previousView);
  }

  assert.deepEqual(await docs(), original);
  assert.deepEqual(record.errors, []);
  record.elapsedMs = Math.round(await page.evaluate(() => performance.now() - window.helpNavigationStarted));
  assert(record.elapsedMs > 0);
}

async function narrowAndEditable(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  page.setDefaultTimeout(8000);
  try {
    await page.goto(baseUrl + '/audit.html?kind=sticky', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('board-help-open').click();
    const panel = page.getByRole('dialog', { name: '白板帮助' });
    await panel.waitFor();
    await page.getByTestId('board-help-search').fill('并不存在');
    await panel.getByRole('status').filter({ hasText: '没有匹配的快捷键' }).waitFor();
    await panel.getByRole('button', { name: '清除搜索' }).click();
    assert((await panel.getByTestId('board-help-shortcut').count()) >= 8);
    const box = await panel.boundingBox();
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 900);
    await page.screenshot({ path: join(output, 'narrow-help.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    const item = page.getByTestId('board-a11y-object-target');
    await item.focus();
    await item.press('Enter');
    const editor = page.getByTestId('board-thinking-editor');
    await editor.waitFor();
    await page.keyboard.press('End');
    await page.keyboard.press('?');
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    assert.match(await editor.inputValue(), /\?12$/);
    assert.equal(await panel.count(), 0);
    return { width: 390, insideViewport: true, noResultsRecovery: true, editableShortcutCharacters: true };
  } finally {
    await page.close();
  }
}

async function verifyCameraAtResize(browser) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(8000);
  try {
    const get = id => page.getByTestId(id);
    const render = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.goto(baseUrl + '/audit.html?kind=sticky', { waitUntil: 'domcontentloaded' });
    await get('board-zoom-menu').click();
    await get('board-zoom-preset-150').click();
    await page.mouse.move(400, 350);
    await page.mouse.wheel(280, 190);
    await render();
    await get('board-overview-fit').click();
    const original = await page.evaluate(() => window.feedbackSnapshot());
    const camera = () => readCamera(page, get('board-zoom-value'), original[0].geometry);
    const previous = await camera();
    await get('board-zoom-fit-board').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="board-zoom-value"]').textContent !== '150%');
    await get('board-zoom-menu').click();
    await get('board-zoom-restore-view').click();
    await render();
    assert.deepEqual(await camera(), previous);

    await page.setViewportSize({ width: 1320, height: 760 });
    await page.waitForFunction(() => document.querySelector('canvas.upper-canvas')?.width === innerWidth);
    await render();
    const resized = await camera();
    assert.deepEqual(resized, previous, 'Resizing after return must not replay Fit');
    const fitBoard = get('board-zoom-fit-board');
    const select = get('board-tool-select');
    assert.equal(await fitBoard.getAttribute('aria-keyshortcuts'), '1');
    await select.focus();
    await page.keyboard.press('2');
    await render();
    assert.deepEqual(await camera(), previous, 'Without a selection, key 2 leaves the camera alone');
    await page.keyboard.press('1');
    await page.waitForFunction(() => document.querySelector('[data-testid="board-zoom-value"]').textContent !== '150%');
    assert.notDeepEqual(await camera(), previous, 'A new Fit after return still works');
    await get('board-zoom-menu').click();
    const fitSelection = get('board-zoom-fit-selection');
    assert.equal(await fitSelection.getAttribute('aria-keyshortcuts'), '2');
    await get('board-zoom-restore-view').click();
    await render();
    assert.deepEqual(await camera(), previous);
    await get('board-a11y-object-target').focus();
    await get('board-a11y-object-target').press('Enter');
    const editor = get('board-thinking-editor');
    await editor.waitFor();
    await editor.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    await select.focus();
    await page.keyboard.press('2');
    await page.waitForFunction(() => document.querySelector('[data-testid="board-zoom-value"]').textContent !== '150%');
    assert.notDeepEqual(await camera(), previous, 'Key 2 fits the selected object');
    assert.deepEqual(await page.evaluate(() => window.feedbackSnapshot()), original);
    return { previous, resized, newFitWorks: true, selectionKeyVerified: true };
  } finally {
    await page.close();
  }
}

async function run() {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch();
  const rows = [];
  let verification = null;
  try {
    if (mode === 'after') {
      verification = await narrowAndEditable(browser);
      verification.cameraResize = await verifyCameraAtResize(browser);
    }
    for (const round of Object.keys(budgets).map(Number)) {
      for (let trial = 0; trial <= 5; trial++) {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(4000);
        page.setDefaultNavigationTimeout(30000);
        const record = { round, trial, errors: [] };
        page.on('pageerror', error => record.errors.push(error.message));
        try {
          await attempt(page, record);
          record.success = true;
        } catch (error) {
          record.success = false;
          record.failure = error.message;
        } finally {
          if (trial === 1) await page.screenshot({ path: join(output, 'r' + round + '.png'), animations: 'disabled' });
          if (trial > 0) rows.push(record);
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
    const times = successful.map(row => row.elapsedMs).sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const medianMs = times.length ? (times[middle] + times[Math.ceil(times.length / 2) - 1]) / 2 : null;
    return { round, successful: successful.length, trials: samples.length, medianMs, budget };
  });
  const report = { mode, viewport, chromium: browser.version(), verification, summaries, rows };
  await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(summaries));
  if (mode === 'after' && summaries.some(s => s.successful !== 5 || s.medianMs > s.budget)) process.exitCode = 1;
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
