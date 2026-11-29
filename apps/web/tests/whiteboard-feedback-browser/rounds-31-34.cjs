const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const baseUrl = process.env.BOARD_ROUNDS_URL || 'http://127.0.0.1:33755';
const mode = process.env.BOARD_ROUNDS_MODE || 'after';
const output = process.env.BOARD_ROUNDS_OUT || '/private/tmp/board-r31-34-' + mode;
const viewport = { width: 1440, height: 900 };
const budgets = { 31: 1800, 32: 1800, 33: 1200, 34: 1200 };

function isCueVisible(node) {
  const rect = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  return rect.width > 4 && rect.height > 4 && style.display !== 'none' && style.visibility !== 'hidden';
}

async function stickyBands(page) {
  return page.locator('[data-testid="board-fabric-surface"] canvas.lower-canvas').evaluate(canvas => {
    const { width, height } = canvas;
    const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let bands = 0;
    let hadFill = false;
    for (let y = 0; y < height; y += 3) {
      let count = 0;
      for (let x = 0; x < width; x += 3) {
        const index = (y * width + x) * 4;
        if (rgba[index] === 255 && rgba[index + 1] === 233 && rgba[index + 2] === 154 && rgba[index + 3] === 255) count++;
      }
      const hasFill = count > 10;
      if (hasFill && !hadFill) bands++;
      hadFill = hasFill;
    }
    return bands;
  });
}

async function measure(page, record) {
  const task = record.round;
  const target = page.getByTestId('board-a11y-object-target');
  const control = id => page.getByTestId(id);
  const contents = () => page.evaluate(() => window.feedbackSnapshot());
  const render = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.goto(baseUrl + '/audit.html?kind=' + (task === 33 ? 'multi' : 'sticky'), { waitUntil: 'domcontentloaded' });
  await control('board-add-sticky').waitFor();
  await target.waitFor({ state: 'attached' });
  await render();
  if (task === 34) {
    await target.focus();
    await target.press('Enter');
    const editor = control('board-thinking-editor');
    await editor.waitFor();
    await editor.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    await control('board-object-quick-actions').waitFor();
  }
  if (task === 33) {
    await page.mouse.move(100, 200);
    await page.keyboard.down('Control');
    try {
      await page.mouse.wheel(0, -1700);
    } finally {
      await page.keyboard.up('Control');
    }
    await page.waitForFunction(() => document.querySelector('[data-testid="board-zoom-value"]')?.textContent !== '100%');
    record.beforeFitBands = await stickyBands(page);
    record.beforeZoom = await control('board-zoom-value').textContent();
    assert(record.beforeFitBands < 2);
  }

  const original = await contents();
  await page.evaluate(() => {
    const start = event => { window.boardRoundStart ??= event.timeStamp; };
    addEventListener('pointerdown', start, { capture: true, once: true });
  });
  if (task === 31) {
    const sticky = control('board-add-sticky');
    record.visualCue = await sticky.locator('span').evaluateAll(nodes => nodes.some(node => {
      const rect = node.getBoundingClientRect();
      return node.textContent === '便利贴' && rect.width > 4 && rect.height > 4;
    }));
    if (record.trial === 0) await page.screenshot({ path: join(output, 'r31-cue.png') });
    await sticky.click();
    await page.mouse.click(230, 330);
    const editor = control('board-thinking-editor');
    await editor.waitFor();
    await editor.fill('用户反馈');
    await editor.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    const rows = await contents();
    assert.equal(rows.length, original.length + 1);
    assert(rows.some(row => row.kind === 'sticky' && row.text === '用户反馈'));
  } else if (task === 32) {
    await control('board-add-shape').click();
    await page.getByRole('tab', { name: '流程', exact: true }).click();
    const decision = control('board-shape-decision');
    const cue = decision.locator('[data-board-shape-caption]');
    record.visualCue = await cue.evaluateAll(nodes => nodes.some(node => {
      const rect = node.getBoundingClientRect();
      return node.textContent === '决策' && rect.width > 4 && rect.height > 4;
    }));
    if (!record.visualCue) {
      await decision.hover();
      assert.equal(await decision.getAttribute('title'), '决策');
    }
    if (record.trial === 0) await page.screenshot({ path: join(output, 'r32-cue.png') });
    await decision.click();
    await page.mouse.click(230, 330);
    await page.waitForFunction(() => window.feedbackSnapshot().some(row => row.extensionData?.contentObject?.variant === 'decision'));
    assert.equal((await contents()).length, original.length + 1);
  } else if (task === 33) {
    const fit = control('board-zoom-fit-board');
    const cue = fit.getByText('适应白板', { exact: true });
    record.visualCue = await cue.count() > 0 && await cue.evaluate(isCueVisible);
    if (record.trial === 0) await page.screenshot({ path: join(output, 'r33-cue.png') });
    await fit.click();
    await page.waitForFunction(before => document.querySelector('[data-testid="board-zoom-value"]')?.textContent !== before, record.beforeZoom);
    await render();
    record.afterFitBands = await stickyBands(page);
    assert.equal(record.afterFitBands, 2);
    assert.deepEqual(await contents(), original);
  } else {
    const copy = control('board-object-quick-actions').getByRole('button', { name: '复制对象', exact: true });
    const cue = copy.getByText('复制', { exact: true });
    record.visualCue = await cue.count() > 0 && await cue.evaluate(isCueVisible);
    if (record.trial === 0) await page.screenshot({ path: join(output, 'r34-cue.png') });
    await copy.click();
    await page.waitForFunction(count => window.feedbackSnapshot().length === count + 1, original.length);
    const duplicate = (await contents()).find(row => row.id !== original[0].id);
    assert.equal(duplicate.text, original[0].text);
    assert.deepEqual(duplicate.style, original[0].style);
    assert.equal(duplicate.kind, original[0].kind);
  }
  record.elapsedMs = Math.round(await page.evaluate(() => performance.now() - window.boardRoundStart));
  assert(Number.isFinite(record.elapsedMs) && record.elapsedMs > 0);
  assert.deepEqual(record.errors, []);
  if (mode === 'after') assert.equal(record.visualCue, true);
}

async function verifyNarrowShapePicker(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  try {
    await page.goto(baseUrl + '/audit.html?kind=sticky', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('board-add-shape').click();
    await page.getByRole('tab', { name: '流程', exact: true }).click();
    const decision = page.getByTestId('board-shape-decision');
    const caption = decision.locator('[data-board-shape-caption]');
    const inViewport = await caption.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      const tile = node.closest('button').getBoundingClientRect();
      return bounds.width > 0 && bounds.left >= 0 && bounds.right <= innerWidth
        && bounds.top >= tile.top && bounds.bottom <= tile.bottom;
    });
    assert(inViewport);
    assert.equal(await caption.textContent(), '决策');
    await page.screenshot({ path: join(output, 'r32-narrow-cue.png') });
    await decision.click();
    await page.mouse.click(225, 300);
    await page.waitForFunction(() => window.feedbackSnapshot().some(row => row.extensionData?.contentObject?.variant === 'decision'));
  } finally {
    await page.close();
  }
}

async function main() {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch();
  const rows = [];
  try {
    if (mode === 'after') await verifyNarrowShapePicker(browser);
    for (const round of [31, 32, 33, 34]) {
      for (let trial = 0; trial <= 5; trial++) {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(10000);
        page.setDefaultNavigationTimeout(30000);
        const record = { round, trial, errors: [] };
        page.on('pageerror', error => record.errors.push(error.message));
        try {
          await measure(page, record);
          record.success = true;
        } catch (error) {
          record.success = false;
          record.failure = error.message;
        } finally {
          if (trial === 1 || !record.success) await page.screenshot({ path: join(output, 'r' + round + '-trial-' + trial + '.png') });
          if (trial > 0) rows.push(record);
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  const summaries = Object.entries(budgets).map(([round, budget]) => {
    const trials = rows.filter(row => row.round === Number(round));
    const successes = trials.filter(row => row.success);
    const times = successes.map(row => row.elapsedMs).sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const medianMs = times.length ? (times[middle] + times[Math.ceil(times.length / 2) - 1]) / 2 : null;
    return { round: Number(round), successful: successes.length, trials: trials.length, medianMs, budget, visibleCues: trials.filter(row => row.visualCue).length };
  });
  const report = { mode, viewport, chromium: browser.version(), summaries, rows };
  await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(summaries));
  if (summaries.some(result => result.successful !== 5 || result.medianMs > result.budget)) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
