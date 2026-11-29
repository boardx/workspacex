const { chromium } = require('../../node_modules/playwright-core');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const base = process.env.BOARD_TEST_URL || 'http://127.0.0.1:33755';
const out = process.env.BOARD_TEST_OUT || join(tmpdir(), 'rounds-79-82.json');
const images = process.env.BOARD_SCREEN_DIR;
const attempts = Number(process.env.BOARD_TEST_COUNT || 5);
const rounds = process.env.BOARD_TEST_ROUNDS?.split(',').map(Number) || [79, 80, 81, 82];
const width = Number(process.env.BOARD_TEST_WIDTH || 1440);
const height = width < 500 ? 844 : 900;
const budgetMs = 1000;
const tagName = '灵感';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  const cdp = await page.context().newCDPSession(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const results = [];
  const errors = [];
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(30000);
  page.on('pageerror', error => errors.push(error.message));
  if (images) mkdirSync(images, { recursive: true });
  await page.addInitScript(() => {
    window.__recovery = { armed: false, start: null, inputs: [] };
    for (const type of ['keydown', 'paste', 'compositionend']) {
      window.addEventListener(type, event => {
        const clock = window.__recovery;
        if (!clock.armed || !event.isTrusted) return;
        clock.start ??= performance.now();
        clock.inputs.push({ event: event.type, key: event.key ?? null, composing: event.isComposing ?? null });
      }, { capture: true });
    }
  });
  const arm = () => page.evaluate(() => { window.__recovery.armed = true; });
  const id = name => page.getByTestId(name);
  const press = key => page.keyboard.press(key);
  const raf = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const active = () => page.evaluate(() => document.activeElement?.dataset.testid || document.activeElement?.tagName);
  const waitFocus = name => page.waitForFunction(
    expected => document.activeElement?.dataset.testid === expected, name, { polling: 10, timeout: budgetMs },
  );
  const waitCount = count => page.waitForFunction(
    expected => window.feedbackSnapshot().length === expected, count, { polling: 10, timeout: budgetMs },
  );
  const objects = () => page.evaluate(() => window.feedbackSnapshot());
  const tags = async () => (await objects())[0]?.extensionData?.objectExperience?.tags || [];
  const imageModal = id('board-image-upload-dialog');
  const pasteModal = page.getByRole('dialog', { name: '如何放入这些内容？' });
  const canvas = id('collaborative-editor');
  const openMetadata = async () => {
    await id('board-inspector-expand').press('Enter');
    await id('board-inspector-scroll-content').waitFor();
    await id('board-widget-advanced-format').locator('summary').press('Enter');
    await id('board-inspector-metadata').press('Enter');
    await page.getByLabel('新标签', { exact: true }).waitFor();
  };
  const select = async () => {
    await id('board-a11y-object-target').press('Enter');
    await id('board-thinking-editor').waitFor();
    await waitFocus('board-thinking-editor');
    await press('Escape');
    await id('board-thinking-editor').waitFor({ state: 'hidden' });
    await id('board-context-toolbar').waitFor();
  };
  const capture = async (name, locator) => {
    if (!images) return;
    if (locator) {
      await locator.evaluate(element => Promise.all(element.getAnimations({ subtree: true })
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {}))));
      await raf();
      const rect = await locator.boundingBox();
      if (!rect || rect.x < -1 || rect.y < -1 || rect.x + rect.width > width + 1 || rect.y + rect.height > height + 1) {
        throw Error(`Panel overflowed viewport: ${JSON.stringify(rect)}`);
      }
    }
    await page.screenshot({ path: join(images, name + '.png') });
  };
  const composition = () => cdp.send('Input.imeSetComposition', {
    text: tagName, selectionStart: tagName.length, selectionEnd: tagName.length,
  });
  const imeEnter = async () => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await cdp.send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: 13, key: 'Enter', code: 'Enter' });
    }
  };

  try {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      for (const round of rounds) {
        const beforeError = errors.length;
        let phase = 'setup';
        let facts;
        await page.goto(base + (round === 79 ? '/import-shell.html' : '/audit.html'), { waitUntil: 'domcontentloaded' });
        await id('board-tool-select').waitFor();
        await raf();
        try {
          if (round === 79) {
            await id('board-title-menu').click();
            await id('board-import-open').click();
            await page.getByRole('menu').waitFor({ state: 'hidden' });
            await waitFocus('board-title-menu');
            const foreign = id('board-import-panel').getByRole('button', { name: '关闭', exact: true });
            await foreign.focus();
            if (!await foreign.evaluate(button => document.activeElement === button)) throw Error('External control could not receive focus');
            await arm();
            phase = 'I inside external import pane must not open the image dialog';
            await press('i');
            await raf();
            if (await imageModal.isVisible()) throw Error('Image dialog opened with focus outside the board');
            phase = 'I must still open image dialog when the board has focus';
            await canvas.focus();
            await press('i');
            await imageModal.waitFor({ timeout: budgetMs });
            facts = { ignoredOutsideBoard: true, acceptedInsideBoard: true };
          } else if (round === 80) {
            await page.evaluate(() => navigator.clipboard.writeText('一号任务\n二号任务'));
            const initial = JSON.stringify(await objects());
            await canvas.focus();
            await press('ControlOrMeta+v');
            await pasteModal.waitFor();
            if (attempt === 1) await capture('R80-open', pasteModal);
            await arm();
            phase = 'Escape returns focus to the original paste location without writing';
            await press('Escape');
            await pasteModal.waitFor({ state: 'hidden', timeout: budgetMs });
            await waitFocus('collaborative-editor');
            if (JSON.stringify(await objects()) !== initial) throw Error('Cancelling changed the whiteboard');
            facts = { anchorFocus: await active(), retainedCanonicalState: true };
          } else if (round === 81) {
            await select();
            await openMetadata();
            const field = page.getByLabel('新标签', { exact: true });
            await field.focus();
            await composition();
            if (await field.inputValue() !== tagName) throw Error('The IME did not put candidate text in the field');
            if (attempt === 1) await capture('R81-open', id('board-tool-popover'));
            await arm();
            phase = 'composing Enter does not commit the candidate tag';
            await imeEnter();
            const inputs = await page.evaluate(() => window.__recovery.inputs);
            if (!inputs.some(event => event.key === 'Enter' && event.composing)) throw Error('First Enter was not a composing native event');
            if ((await tags()).includes(tagName)) throw Error('The candidate became a tag while still composing');
            await cdp.send('Input.insertText', { text: tagName });
            phase = 'plain Enter commits exactly one finished IME tag';
            await press('Enter');
            const savedTags = await tags();
            if (savedTags.length !== 1 || savedTags[0] !== tagName) throw Error('The completed tag was not saved exactly once');
            facts = { candidateProtected: true, savedTags };
          } else if (round === 82) {
            await select();
            const [original] = await objects();
            await page.getByRole('button', { name: '删除对象', exact: true }).focus();
            await arm();
            phase = 'deleting the selected object returns focus to the board';
            await press('Enter');
            await waitCount(0);
            await waitFocus('collaborative-editor');
            phase = 'undo restores the same object after the toolbar disappears';
            await press('ControlOrMeta+z');
            await waitCount(1);
            const [restored] = await objects();
            if (restored.id !== original.id || restored.text !== original.text) throw Error('Undo did not restore the original object and text');
            facts = { canvasFocused: true, originalIdRestored: true };
          }
          const clock = await page.evaluate(() => ({ ...window.__recovery, elapsed: performance.now() - window.__recovery.start }));
          if (clock.start === null || clock.elapsed > budgetMs) throw Error('Task did not complete within its measured budget');
          if (errors.length !== beforeError) throw Error('Page error during task');
          results.push({ round, attempt, success: true, budgetMs, elapsedMs: Math.round(clock.elapsed * 10) / 10, actions: clock.inputs, ...facts });
        } catch (error) {
          const clock = await page.evaluate(() => window.__recovery);
          results.push({
            round, attempt, success: false, budgetMs, elapsedMs: null, phase, reason: error.message.split('\n')[0],
            started: clock.start !== null, actions: clock.inputs, focus: await active(), pageErrors: errors.slice(beforeError),
          });
        }
        if (attempt === 1) await capture('R' + round);
        writeFileSync(out, JSON.stringify({ device: process.platform, chromium: browser.version(), viewport: [width, height], results }, null, 2));
      }
    }
  } finally { await browser.close(); }

  const failed = results.filter(row => !row.success);
  const baseline = process.env.BOARD_TEST_BASELINE === '1';
  process.exitCode = failed.some(row => !baseline || !row.started || row.pageErrors.length) ? 1 : 0;
  console.log(`${results.length - failed.length}/${results.length} complete; ${out}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
