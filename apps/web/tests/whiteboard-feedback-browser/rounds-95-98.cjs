const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright-core');

const runMode = process.argv[2];
assert(['before', 'after', 'paired'].includes(runMode), 'Use before, after or paired');
const source = process.env.BOARD_ROUNDS_SOURCE_URL;
const comparison = process.env.BOARD_ROUNDS_COMPARE_URL;
assert(source && (runMode !== 'paired' || comparison), 'Set source URL, and comparison URL for paired runs');
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function trial(browser, round, attempt, mode, source) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const url = new URL(round === 96 ? '/audit.html' : '/rounds-95-98-geometry.html', source);
  if (round === 96) url.searchParams.set('kind', 'performance-selection');
  try {
    await page.goto(url.href, { timeout: 30000 });
    if (round === 96) {
      const canvas = page.getByTestId('board-fabric-surface');
      await canvas.waitFor({ timeout: 30000 });
      await page.locator('[data-testid="board-a11y-mirror"] li[data-object-id="object-1599"]').waitFor({ state: 'attached', timeout: 30000 });
      await canvas.focus();
      const before = await page.evaluate(() => window.feedbackSnapshot());
      assert.equal(before.length, 1600);
      const visibleIds = before.filter(item => !item.hidden).map(item => item.id).sort();
      await page.evaluate(expected => {
        window.boardSelectionMetric = new Promise(resolve => {
          document.addEventListener('keydown', event => {
            if (event.key.toLowerCase() !== 'a' || !(event.metaKey || event.ctrlKey)) return;
            const check = () => {
              const announcement = document.querySelector('[data-testid="board-a11y-selection-announcement"]');
              const toolbar = document.querySelector('[data-testid="board-selection-layout-toolbar"]');
              if (toolbar && announcement?.textContent.trim() === `已选择 ${expected} 个对象`) {
                resolve(performance.now() - event.timeStamp);
              } else if (performance.now() - event.timeStamp > 10000) resolve(null);
              else requestAnimationFrame(check);
            };
            requestAnimationFrame(check);
          }, { capture: true });
        });
      }, visibleIds.length);
      await page.keyboard.press('ControlOrMeta+a');
      const elapsedMs = await page.evaluate(() => Promise.race([window.boardSelectionMetric, new Promise(resolve => setTimeout(() => resolve(null), 11000))]));
      assert.notEqual(elapsedMs, null);
      const selected = await page.locator('[data-testid="board-a11y-mirror"] button[aria-pressed="true"]').evaluateAll(
        buttons => buttons.map(button => button.closest('li').dataset.objectId).sort(),
      );
      assert.deepEqual(selected, visibleIds);
      assert.deepEqual(await page.evaluate(() => window.feedbackSnapshot()), before);
      assert.deepEqual(errors, []);
      return { round, attempt, mode, success: true, elapsedMs, selectedCount: selected.length, signature: sha256(selected) };
    }
    const { samples, outputs } = await page.evaluate(async round => {
      const { measureWhiteboardGeometry } = await import('/rounds-95-98-harness.ts');
      measureWhiteboardGeometry(round); // Load and warm the exact synchronous path before recording.
      return measureWhiteboardGeometry(round);
    }, round);
    assert(samples.length >= 12);
    if (round === 95) {
      assert(outputs.every(item => item.geometry.x === 145 && item.measurements.length >= 2));
    } else if (round === 97) {
      assert(outputs.every(item => item.type === 'elbow' && item.route.waypoints.length >= 1));
    } else {
      assert(outputs.every(item => item.length > 500 && !item.some(entry => entry.id.startsWith('outside-'))));
    }
    assert.deepEqual(errors, []);
    return { round, attempt, mode, success: true, elapsedMs: median(samples), samples, signature: sha256(outputs) };
  } catch (error) {
    return { round, attempt, mode, success: false, error: String(error).slice(0, 500), errors };
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch();
  const rounds = process.env.BOARD_ROUNDS_ONLY?.split(',').map(Number) ?? [95, 96, 97, 98];
  try {
    for (const round of rounds) {
      const variants = runMode === 'paired' ? [['before', source], ['after', comparison]] : [[runMode, source]];
      for (const [mode, source] of variants) {
        const warm = await trial(browser, round, 0, mode, source);
        if (!warm.success) console.error(JSON.stringify(warm));
      }
      for (let attempt = 1; attempt <= 5; attempt++) {
        const sequence = runMode === 'paired' && attempt % 2 === 0 ? [...variants].reverse() : variants;
        for (const [mode, source] of sequence) {
          const row = await trial(browser, round, attempt, mode, source);
          console.log(JSON.stringify(row));
          if (!row.success) process.exitCode = 1;
        }
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
