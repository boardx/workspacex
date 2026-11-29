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
const cases = {
  55: 'arrange-layer',
  56: 'arrange-ungroup',
  57: 'editing-layout',
  58: 'arrange-label',
};

async function executeTrial(browser, round, run) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const byId = id => page.getByTestId(id);
  const state = () => page.evaluate(() => window.feedbackSnapshot());
  const initialUrl = new URL('/audit.html', source);
  initialUrl.searchParams.set('kind', cases[round]);
  const a11y = id => byId('board-a11y-object-' + id);
  const hoverPoint = async (id, offset = 0) => byId('board-fabric-surface').evaluate((host, { id, offset }) => {
    const object = JSON.parse(host.dataset.objectScenes).find(scene => scene.id === id);
    const canvas = host.querySelector('canvas[data-fabric="top"]').getBoundingClientRect();
    const zoom = Number(host.dataset.viewportZoom);
    return {
      x: canvas.left + Number(host.dataset.viewportPanX) + (object.left + object.width * .5 + offset) * zoom,
      y: canvas.top + Number(host.dataset.viewportPanY) + (object.top + object.height * .5) * zoom,
    };
  }, { id, offset });
  const clickScene = async (id, offset = 0, additive = false) => {
    const point = await hoverPoint(id, offset);
    if (additive) await page.keyboard.down('Shift');
    await page.mouse.click(point.x, point.y);
    if (additive) await page.keyboard.up('Shift');
  };
  const selectPair = async () => {
    await clickScene('left-item', -24);
    await clickScene('right-item', 24, true);
    await byId('board-selection-layout-toolbar').waitFor();
  };
  try {
    await page.goto(initialUrl.href);
    if (round === 55) {
      await byId('board-fabric-surface').waitFor();
      await selectPair();
      // Focus the canvas's input scope without making a selection gesture.
      await byId('board-fabric-surface').focus();
    }
    if (round === 56) {
      await a11y('target').press('Enter');
      await byId('board-inspector-actions').waitFor();
    }
    if (round === 57) {
      await byId('board-tool-select').focus();
      await page.keyboard.press('ControlOrMeta+a');
      await byId('board-inspector-layout').click();
      await byId('board-layout-gap').waitFor();
    }
    if (round === 58) {
      await a11y('target').press('Enter');
      await byId('board-connector-label-open').waitFor();
    }
    const initial = await state();
    if (output && run === 1) await page.screenshot({ path: join(output, `${mode}-${width}-r${round}-start.png`) });
    // Arm browser event timing before sending the first task action.
    await page.evaluate(({ round, initial }) => {
      let start;
      const mark = event => { start ??= event.timeStamp; };
      document.addEventListener('pointerdown', mark, { capture: true });
      document.addEventListener('keydown', mark, { capture: true });
      document.addEventListener('input', mark, { capture: true });
      const prior = Object.fromEntries(initial.map(item => [item.id, item]));
      const matches = list => {
        const current = Object.fromEntries(list.map(item => [item.id, item]));
        const rowGeometry = list.map(item => item.geometry).sort((a, b) => a.x - b.x);
        if (round === 55) {
          const { 'left-item': l, 'right-item': r, spectator } = current;
          return l.zIndex > spectator.zIndex && r.zIndex > l.zIndex;
        }
        if (round === 56) {
          const { 'left-item': l, 'right-item': r, target } = current;
          return !target && l.parentId === null && r.parentId === null && l.geometry.y === r.geometry.y
            && Math.abs(r.geometry.x - l.geometry.x - l.geometry.width - 24) < 1
            && JSON.stringify(current.spectator.geometry) === JSON.stringify(prior.spectator.geometry);
        }
        if (round === 57) {
          const [l, m, r] = rowGeometry;
          return l.y === m.y && m.y === r.y && m.x - l.x - l.width === 48 && r.x - m.x - m.width === 48;
        }
        const position = current.target.connector.labelPosition;
        return position?.t === .5 && position.normalOffset === 0;
      };
      window.boardRoundsTask = new Promise(resolve => {
        const frame = () => {
          if (start !== undefined && matches(window.feedbackSnapshot())) resolve(performance.now() - start);
          else if (start !== undefined && performance.now() - start > 8500) resolve(null);
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    }, { round, initial });
    if (round === 55) {
      if (after) await page.keyboard.press('ControlOrMeta+ArrowUp');
      else {
        await byId('board-inspector-actions').click();
        await page.getByRole('button', { name: '置于顶层', exact: true }).click();
      }
    }
    if (round === 56) {
      if (after) await byId('board-quick-ungroup').click();
      else {
        await byId('board-inspector-actions').click();
        await page.getByRole('button', { name: '取消组合', exact: true }).click();
        await selectPair();
      }
      await byId('board-layout-quick-grid').click();
    }
    if (round === 57) {
      await byId('board-layout-gap').fill('48');
      if (after) await byId('board-layout-gap-apply-row').click();
      else {
        await byId('board-layout-tab-arrange').click();
        await byId('board-layout-row').click();
      }
    }
    if (round === 58) {
      if (after && width >= 1024) await byId('board-connector-label-quick-center').click();
      else {
        await byId('board-connector-label-open').click();
        await byId('board-connector-label-center').click();
      }
    }
    const elapsed = await page.evaluate(() => Promise.race([
      window.boardRoundsTask,
      new Promise(resolve => setTimeout(() => resolve(null), 9000)),
    ]));
    assert.notEqual(elapsed, null, 'Expected a canonical task terminal');
    const final = await state();
    if (round === 55) {
      for (const item of final) assert.deepEqual(item.geometry, initial.find(source => source.id === item.id).geometry);
    }
    if (round === 56) assert.deepEqual(final.find(item => item.id === 'spectator'), initial.find(item => item.id === 'spectator'));
    if (round === 58) {
      const expected = { ...initial.find(item => item.id === 'target').connector, labelPosition: { t: .5, normalOffset: 0 } };
      assert.deepEqual(final.find(item => item.id === 'target').connector, expected);
    }
    assert.deepEqual(errors, []);
    if (output && run === 1) await page.screenshot({ path: join(output, `${mode}-${width}-r${round}.png`) });
    if (after && run === 1) {
      const canvas = byId('board-fabric-surface');
      await canvas.focus();
      await page.keyboard.press('ControlOrMeta+z');
      if (round === 56) await page.keyboard.press('ControlOrMeta+z');
      await page.waitForFunction(initial => {
        const current = window.feedbackSnapshot();
        const comparable = values => JSON.stringify(values.map(item => ({
          id: item.id, geometry: item.geometry, zIndex: item.zIndex ?? 0, parentId: item.parentId,
          connector: item.connector,
        })).sort((a, b) => a.id.localeCompare(b.id)));
        return comparable(current) === comparable(initial);
      }, initial, { timeout: 2500 });
    }
    return { mode, width, round, run, success: true, elapsedMs: Math.round(elapsed * 10) / 10 };
  } catch (error) {
    return { mode, width, round, run, success: false, error: String(error).slice(0, 490), errors };
  } finally { await page.close(); }
}

async function main() {
  const browser = await chromium.launch();
  const filter = Number(process.env.BOARD_ROUNDS_ONLY);
  try {
    for (const round of Object.keys(cases).map(Number).filter(round => !filter || round === filter)) {
      const prep = await executeTrial(browser, round, 0);
      if (!prep.success) console.error(JSON.stringify(prep));
      for (let run = 1; run <= runs; run++) {
        const row = await executeTrial(browser, round, run);
        console.log(JSON.stringify(row));
        if (!row.success) process.exitCode = 1;
      }
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
