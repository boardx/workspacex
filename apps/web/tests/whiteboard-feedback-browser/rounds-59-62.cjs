const { chromium } = require('../../node_modules/playwright-core');
const { mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const base = process.env.BOARD_TEST_URL || 'http://127.0.0.1:33755';
const out = process.env.BOARD_TEST_OUT || join(tmpdir(), 'rounds-59-62.json');
const screenDir = process.env.BOARD_SCREEN_DIR;
const attempts = Number(process.env.BOARD_TEST_COUNT || 5);
const rounds = process.env.BOARD_TEST_ROUNDS?.split(',').map(Number) || [59, 60, 61, 62];
const width = Number(process.env.BOARD_TEST_WIDTH || 1440);
const height = width < 500 ? 844 : 900;

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(4000);
  const errors = [];
  const requests = [];
  const results = [];
  const id = name => page.getByTestId(name);
  const focus = (testid, timeout) => page.waitForFunction(
    expected => document.activeElement?.dataset.testid === expected,
    testid,
    { polling: 10, timeout },
  );
  const active = () => page.evaluate(() => document.activeElement?.dataset.testid || document.activeElement?.tagName);
  if (screenDir) mkdirSync(screenDir, { recursive: true });
  page.on('pageerror', error => errors.push(String(error.message)));
  await page.addInitScript(() => {
    window.__recoveryTime = { armed: false, start: null, inputs: [] };
    for (const key of ['pointerdown', 'keydown']) {
      window.addEventListener(key, event => {
        const clock = window.__recoveryTime;
        if (!clock.armed || !event.isTrusted) return;
        clock.start ??= performance.now();
        clock.inputs.push(event.key ?? event.type);
      }, { capture: true });
    }
  });
  await page.route('**/whiteboards/*/portable/import', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
      } });
    }
    requests.push(request.postDataJSON());
    if (requests.length === 1) {
      await new Promise(resolve => setTimeout(resolve, 75));
      return route.fulfill({ status: 503, json: { message: '暂时不可用，请重试' } });
    }
    return route.fulfill({ json: { epoch: 1, seq: 1, replayed: false, objectCount: 1, assetCount: 0 } });
  });
  const start = () => page.evaluate(() => { window.__recoveryTime.armed = true; });
  const key = name => page.keyboard.press(name);
  async function captureOpen(round, attempt, selector) {
    if (attempt !== 1 || !screenDir) return;
    const panel = id(selector);
    const bounds = await panel.boundingBox();
    if (!bounds || bounds.x < -1 || bounds.y < -1 || bounds.x + bounds.width > width + 1 || bounds.y + bounds.height > height + 1) {
      throw Error(`Panel overflowed the ${width}×${height} viewport: ${JSON.stringify(bounds)}`);
    }
    await page.screenshot({ path: join(screenDir, `R${round}-open.png`) });
  }

  try {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      for (const round of rounds) {
        const errorStart = errors.length;
        let phase = 'setup';
        const budgetMs = round === 62 ? 3000 : 1000;
        let facts;
        requests.length = 0;
        await page.goto(base + (round === 62 ? '/import-shell.html' : '/audit.html'));
        await id('board-tool-select').waitFor();
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const initialCount = round === 62 ? 0 : await page.evaluate(() => window.feedbackSnapshot().length);
        try {
          if (round === 59) {
            await id('board-a11y-object-target').press('Enter');
            await id('board-thinking-editor').waitFor();
            await id('board-thinking-editor').press('Escape');
            await page.getByRole('button', { name: '复制对象', exact: true }).click();
            await page.waitForFunction(() => window.feedbackSnapshot().length === 2);
            await page.getByRole('button', { name: '撤销', exact: true }).focus();
            await start();
            phase = 'Space activates Undo without switching to Hand';
            await key('Space');
            await page.waitForFunction(() => window.feedbackSnapshot().length === 1, undefined, { timeout: budgetMs, polling: 10 });
            const hand = await id('board-tool-hand').getAttribute('aria-pressed');
            if (hand !== 'false') throw Error('Undo should not switch to Hand');
            facts = { handPressed: hand, duplicationUndone: true };
          } else if (round === 60) {
            await id('board-add-draw').click();
            await id('board-draw-pen').focus();
            await captureOpen(round, attempt, 'board-draw-tool-panel');
            await start();
            phase = 'Escape closes drawing and returns to its dock button';
            await key('Escape');
            await id('board-draw-tool-panel').waitFor({ state: 'hidden', timeout: budgetMs });
            await focus('board-add-draw', budgetMs);
            if (await id('board-tool-select').getAttribute('aria-pressed') !== 'true') throw Error('Select tool did not resume');
            facts = { drawingClosed: true, returnedFocus: await active(), selectPressed: true };
          } else if (round === 61) {
            const image = id('board-add-image');
            await image.focus();
            await key('Enter');
            await id('board-image-upload-dialog').waitFor();
            await id('board-image-url').fill('https://example.com/unsent.png');
            await captureOpen(round, attempt, 'board-image-upload-dialog');
            await start();
            phase = 'Escape closes image dialog, returns focus, and leaves no object';
            await key('Escape');
            await id('board-image-upload-dialog').waitFor({ state: 'hidden', timeout: budgetMs });
            await focus('board-add-image', budgetMs);
            const finalCount = await page.evaluate(() => window.feedbackSnapshot().length);
            if (finalCount !== initialCount) throw Error('Unsubmitted URL changed the whiteboard');
            facts = { dialogClosed: true, returnedFocus: await active(), objectCount: finalCount };
          } else {
            await id('board-title-menu').click();
            await id('board-import-open').click();
            await page.getByRole('menu').waitFor({ state: 'hidden' });
            await focus('board-title-menu', 2000);
            await id('board-import-source').selectOption('workspacex');
            await id('board-import-file').setInputFiles({ name: 'recovery.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
            const submit = id('board-import-submit');
            await submit.focus();
            await focus('board-import-submit', 1000);
            await captureOpen(round, attempt, 'board-import-panel');
            await start();
            phase = 'transient import failure returns focus to enabled retry';
            await key('Enter');
            await id('board-import-panel').getByRole('alert').waitFor({ timeout: budgetMs });
            await focus('board-import-submit', budgetMs);
            phase = 'Enter retries same request and confirms one imported object';
            await key('Enter');
            await page.waitForFunction(() => /导入完成 · 1 个对象/.test(document.querySelector('[data-testid="board-import-progress"]')?.textContent || ''), undefined, { timeout: budgetMs, polling: 10 });
            if (requests.length !== 2 || typeof requests[0].requestId !== 'string' || requests[0].requestId !== requests[1].requestId) throw new Error('Import retry did not reuse the original request identity');
            facts = { requests: requests.length, sameRequestId: true, confirmedObjects: 1 };
          }
          const clock = await page.evaluate(() => ({ ...window.__recoveryTime, elapsed: performance.now() - window.__recoveryTime.start }));
          if (clock.start === null || clock.elapsed > budgetMs) throw Error('Task exceeded the time budget');
          if (errors.length !== errorStart) throw Error('Page error');
          results.push({ round, attempt, success: true, budgetMs, elapsedMs: Math.round(clock.elapsed * 10) / 10, actions: clock.inputs, ...facts });
        } catch (error) {
          const clock = await page.evaluate(() => window.__recoveryTime);
          results.push({
            round, attempt, success: false, budgetMs, elapsedMs: null, started: clock.start !== null,
            phase, reason: error.message.split('\n')[0], actions: clock.inputs, focus: await active(),
            handPressed: await id('board-tool-hand').getAttribute('aria-pressed').catch(() => null),
            requests: requests.length, pageErrors: errors.slice(errorStart),
          });
        }
        if (attempt === 1 && screenDir) await page.screenshot({ path: join(screenDir, `R${round}.png`) });
        writeFileSync(out, JSON.stringify({ device: process.platform, chromium: browser.version(), viewport: [width, height], results }, null, 2));
      }
    }
  } finally {
    await browser.close();
  }
  const failures = results.filter(row => !row.success);
  const baseline = process.env.BOARD_TEST_BASELINE === '1';
  process.exitCode = failures.some(row => !baseline || !row.started || row.pageErrors.length) ? 1 : 0;
  console.log(`${results.length - failures.length}/${results.length} complete; ${out}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
