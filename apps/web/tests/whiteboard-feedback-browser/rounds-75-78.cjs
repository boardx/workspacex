const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright-core');

const mode = process.argv[2];
if (!['before', 'after'].includes(mode)) throw new Error('Use before or after');
const source = process.env.BOARD_ROUNDS_SOURCE_URL;
if (!source) throw new Error('Set BOARD_ROUNDS_SOURCE_URL to the editor fixture URL');
const width = Number(process.env.BOARD_ROUNDS_WIDTH) || 1440;
const runs = width === 1440 ? 5 : 1;
const output = process.env.BOARD_ROUNDS_SHOT_DIR;
if (output) mkdirSync(output, { recursive: true });
const after = mode === 'after';

async function executeTrial(browser, round, run) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const byId = id => page.getByTestId(id);
  const state = () => page.evaluate(() => window.feedbackSnapshot());
  const layout = byId('board-inspector-layout');
  const canvas = byId('board-fabric-surface');
  const url = new URL('/audit.html', source);
  url.searchParams.set('kind', round === 76 ? 'editing-link' : 'editing-layout');
  if (round === 78) url.searchParams.set('mixedLock', '');
  let begun = false;
  try {
    await page.goto(url.href);
    await canvas.waitFor();
    if (round === 76) {
      // Fit puts both endpoints inside the narrow smoke viewport too.
      await byId('board-zoom-fit-board').click();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const objectCenter = id => canvas.evaluate((host, id) => {
        const item = JSON.parse(host.dataset.objectScenes).find(scene => scene.id === id);
        const area = host.querySelector('canvas[data-fabric="top"]').getBoundingClientRect();
        const zoom = Number(host.dataset.viewportZoom);
        return {
          x: area.left + Number(host.dataset.viewportPanX) + (item.left + item.width / 2) * zoom,
          y: area.top + Number(host.dataset.viewportPanY) + (item.top + item.height / 2) * zoom,
        };
      }, id);
      const left = await objectCenter('left-note');
      const right = await objectCenter('right-note');
      await page.mouse.click(left.x, left.y);
      await page.keyboard.down('Shift');
      await page.mouse.click(right.x, right.y);
      await page.keyboard.up('Shift');
      await canvas.focus();
    } else {
      await canvas.focus();
      await page.keyboard.press('ControlOrMeta+a');
    }
    await byId('board-selection-layout-toolbar').waitFor();
    if (round === 75) {
      await layout.click();
      await byId('board-layout-tab-smart').click();
      await byId('board-smart-grid').click();
      if (after) {
        await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'board-layout-preview-cancel');
      } else {
        await byId('board-layout-preview-cancel').focus();
      }
      assert(await byId('board-layout-quick-grid').isDisabled());
    }
    const initial = await state();
    if (round === 78) assert.equal(initial.filter(item => item.locked).length, 1);
    if (output && run === 1) await page.screenshot({ path: join(output, `${mode}-${width}-r${round}-start.png`) });

    await page.evaluate(({ round, initial }) => {
      let started;
      const mark = event => { started ??= event.timeStamp; };
      document.addEventListener('pointerdown', mark, { capture: true });
      document.addEventListener('keydown', mark, { capture: true });
      const prior = Object.fromEntries(initial.map(item => [item.id, item]));
      const matches = () => {
        const list = window.feedbackSnapshot();
        if (round === 75) {
          const launcher = document.querySelector('[data-testid="board-inspector-layout"]');
          return !document.querySelector('[data-testid="board-layout-preview"]')
            && !document.querySelector('[data-testid="board-layout-quick-grid"]').disabled
            && document.activeElement === launcher
            && JSON.stringify(list) === JSON.stringify(initial);
        }
        if (round === 76) {
          const notes = list.filter(item => item.kind === 'sticky');
          return notes.length === 2 && notes.every(item => item.geometry.x === prior[item.id].geometry.x + 10
            && item.geometry.y === prior[item.id].geometry.y);
        }
        if (round === 77) {
          return list.length === 3 && list.every(item => item.geometry.width === 136 && item.geometry.height === 100
            && item.geometry.x === prior[item.id].geometry.x && item.geometry.y === prior[item.id].geometry.y);
        }
        return list.length === 3 && list.every(item => !item.locked);
      };
      window.boardRoundsTask = new Promise(resolve => {
        const frame = () => {
          if (started !== undefined && matches()) resolve(performance.now() - started);
          else if (started !== undefined && performance.now() - started > 1400) resolve(null);
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    }, { round, initial });
    begun = true;
    let changesUnlockedMember = false;
    if (round === 75) await page.keyboard.press('Escape');
    if (round === 76) await page.keyboard.press('Shift+ArrowRight');
    if (round === 77) {
      if (after) await byId('board-layout-quick-equal-size').click();
      else {
        await layout.click();
        await byId('board-layout-equal-size').click();
      }
    }
    if (round === 78) {
      await byId('board-inspector-actions').click();
      if (after) await byId('board-selection-unlock-locked').click();
      else {
        await page.getByRole('button', { name: '锁定', exact: true }).click();
        changesUnlockedMember = (await state()).some(item => item.locked && !initial.find(old => old.id === item.id).locked);
        await page.getByRole('button', { name: '解锁', exact: true }).click();
      }
    }
    const elapsed = await page.evaluate(() => Promise.race([window.boardRoundsTask, new Promise(resolve => setTimeout(() => resolve(null), 1600))]));
    const updated = await state();
    assert.deepEqual(errors, []);
    if (elapsed === null) {
      if (!after && round <= 76) {
        assert.deepEqual(updated, initial);
        return { mode, width, round, run, success: false, expectedBaselineGap: true, detail: round === 75 ? 'preview remains open after Escape' : 'selection did not move after Shift-ArrowRight' };
      }
      throw new Error('Expected canonical and UI task terminal');
    }
    if (round === 76) {
      const prior = Object.fromEntries(initial.map(item => [item.id, item]));
      for (const item of updated) {
        if (item.kind === 'sticky') assert.deepEqual(item.geometry, { ...prior[item.id].geometry, x: prior[item.id].geometry.x + 10 });
        else {
          const expected = JSON.parse(JSON.stringify(prior[item.id].connector));
          assert.deepEqual(JSON.parse(JSON.stringify(item.connector)), expected);
        }
      }
    }
    if (output && run === 1) await page.screenshot({ path: join(output, `${mode}-${width}-r${round}.png`) });
    if (round === 78 && !after) {
      assert(changesUnlockedMember, 'The old mixed-selection command temporarily locks free members');
      return { mode, width, round, run, success: false, expectedBaselineGap: true, detail: 'two writes and free members were temporarily locked' };
    }
    if (round === 78) {
      for (const item of initial.filter(item => !item.locked)) assert.deepEqual(updated.find(object => object.id === item.id), item);
    }
    if (after && round !== 75) {
      await canvas.focus();
      await page.keyboard.press('ControlOrMeta+z');
      const comparable = list => list.map(item => ({ id: item.id, geometry: item.geometry, parentId: item.parentId,
        locked: Boolean(item.locked), connector: item.connector && JSON.parse(JSON.stringify(item.connector)),
      })).sort((a, b) => a.id.localeCompare(b.id));
      assert.deepEqual(comparable(await state()), comparable(initial));
    }
    return { mode, width, round, run, success: true, elapsedMs: Math.round(elapsed * 10) / 10 };
  } catch (error) {
    return { mode, width, round, run, success: false, setup: !begun, error: String(error).slice(0, 480), errors };
  } finally { await page.close(); }
}

async function main() {
  const browser = await chromium.launch();
  const filter = Number(process.env.BOARD_ROUNDS_ONLY);
  try {
    for (const round of [75, 76, 77, 78].filter(round => !filter || round === filter)) {
      const prep = await executeTrial(browser, round, 0);
      if (!prep.success && !prep.expectedBaselineGap) console.error(JSON.stringify(prep));
      for (let run = 1; run <= runs; run++) {
        const row = await executeTrial(browser, round, run);
        console.log(JSON.stringify(row));
        if (!row.success && !row.expectedBaselineGap) process.exitCode = 1;
      }
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
