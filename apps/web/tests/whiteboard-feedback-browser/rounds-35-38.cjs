const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright-core');

const mode = process.argv[2];
if (!['before', 'after'].includes(mode)) throw new Error('Use before or after');
const sourceUrl = process.env.BOARD_ROUNDS_SOURCE_URL || (mode === 'before' ? 'http://127.0.0.1:33756' : 'http://127.0.0.1:33755');
const startUrl = new URL('audit.html', sourceUrl.replace(/\/?$/, '/'));
const output = process.env.BOARD_ROUNDS_SHOT_DIR;
if (output) mkdirSync(output, { recursive: true });
const width = Number(process.env.BOARD_ROUNDS_WIDTH) || 1440;
const runs = width === 1440 ? 5 : 1;
const ids = {
  35: ['board-connector-path-open', 'board-connector-elbow', 'board-connector-quick-elbow'],
  36: ['board-inspector-layout', 'board-layout-align-left', 'board-layout-quick-align-left'],
  37: ['board-inspector-layout', 'board-layout-distribute-horizontal', 'board-layout-quick-distribute-horizontal'],
  38: ['board-inspector-actions', null, 'board-layout-quick-group'],
};

async function tryTask(browser, round, capture, attempt) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const id = value => page.getByTestId(value);
  const snapshot = () => page.evaluate(() => window.feedbackSnapshot());
  try {
    const url = new URL(startUrl);
    url.searchParams.set('kind', round === 35 ? 'editing-link' : round === 38 ? 'multi' : 'editing-layout');
    await page.goto(url.href);
    if (round === 35) await id('board-a11y-object-target').press('Enter');
    else {
      await id('board-tool-select').focus();
      await page.keyboard.press('ControlOrMeta+a');
    }
    const initial = await snapshot();
    const quick = mode === 'after' && (round !== 35 || width >= 1024);
    const first = quick ? ids[round][2] : ids[round][0];
    await id(first).waitFor();
    const recorder = page.evaluate(({ round, initial }) => new Promise((resolve, reject) => {
      let start;
      document.addEventListener('pointerdown', event => { start = event.timeStamp; }, { once: true, capture: true });
      const prior = Object.fromEntries(initial.map(item => [item.id, item]));
      const check = () => {
        if (start === undefined) { requestAnimationFrame(check); return; }
        const current = window.feedbackSnapshot();
        let passed = false;
        if (round === 35) passed = current.find(item => item.id === 'target')?.connector.type === 'elbow';
        if (round === 36) passed = new Set(current.map(item => item.geometry.x)).size === 1;
        if (round === 37) {
          const [a, b, c] = current.map(item => item.geometry).sort((a, b) => a.x - b.x);
          passed = Math.abs(b.x - a.x - a.width - (c.x - b.x - b.width)) < 1;
        }
        if (round === 38) {
          const group = current.find(item => item.kind === 'group');
          const children = current.filter(item => item.parentId === group?.id);
          if (children.length === 2) {
            const dx = children.map(item => item.geometry.x - prior[item.id].geometry.x);
            const dy = children.map(item => item.geometry.y - prior[item.id].geometry.y);
            passed = dx[0] > 40 && dy[0] > 20 && dx[0] === dx[1] && dy[0] === dy[1];
          }
        }
        if (passed) resolve(performance.now() - start);
        else if (performance.now() - start > 9000) reject(new Error('Task terminal was not reached'));
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }), { round, initial });
    recorder.catch(() => {});
    await id(first).click();
    if (!quick) {
      if (round === 38) await page.getByRole('button', { name: '组合', exact: true }).click();
      else await id(ids[round][1]).click();
    }
    if (round === 38) {
      const original = initial.find(item => item.id === 'target').geometry;
      const x = original.x + original.width / 2;
      const y = original.y + original.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 79, y + 46, { steps: 8 });
      await page.mouse.up();
    }
    const ms = await recorder;
    const final = await snapshot();
    if (round === 35) {
      const before = initial.find(item => item.id === 'target').connector;
      assert.deepEqual(final.find(item => item.id === 'target').connector, { ...before, type: 'elbow', route: undefined });
    }
    if (round === 36) assert.equal(final.length, 3);
    if (round === 37) assert.notDeepEqual(initial, final);
    assert.deepEqual(errors, []);
    if (capture && output) await page.screenshot({ path: join(output, `${mode}-${width}-r${round}.png`) });
    return { mode, width, round, attempt, success: true, elapsedMs: Math.round(ms * 10) / 10 };
  } catch (error) {
    return { mode, width, round, attempt, success: false, error: String(error).slice(0, 420), errors };
  } finally { await page.close(); }
}

async function main() {
  const browser = await chromium.launch();
  try {
    for (const round of [35, 36, 37, 38]) {
      const warm = await tryTask(browser, round, false, 0);
      if (!warm.success) console.error(JSON.stringify(warm));
      for (let attempt = 1; attempt <= runs; attempt++) {
        const result = await tryTask(browser, round, attempt === 1, attempt);
        console.log(JSON.stringify(result));
        if (!result.success) process.exitCode = 1;
      }
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
