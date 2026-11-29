const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const [mode = 'candidate', url = 'http://127.0.0.1:33755', widthInput = '1440'] = process.argv.slice(2);
const width = Number(widthInput);
const height = width === 1440 ? 900 : 844;
const output = process.env.BOARD_VISUAL_ROUNDS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'board-inspector-rounds-'));
const count = process.env.BOARD_VISUAL_ATTEMPTS ? Number(process.env.BOARD_VISUAL_ATTEMPTS) : 5;
const rounds = [63,64,65,66];
const budgetsMs = {63:1200,64:1800,65:1800,66:1800};
assert(['candidate','baseline'].includes(mode) && [390,1440].includes(width) && Number.isInteger(count) && count > 0);
fs.mkdirSync(output, {recursive:true});

async function selectShape(page, geometry) {
  const testId = id => page.getByTestId(id);
  await page.goto(new URL('/audit.html?kind=shape', url).toString());
  await testId('board-tool-select').waitFor();
  await testId('board-a11y-object-target').press('Enter');
  await testId('board-thinking-editor').press('Escape');
  await testId('board-thinking-editor').waitFor({state:'hidden'});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await testId('board-inspector-expand').click();
  if (geometry) await testId('board-inspector-geometry').locator('summary').click();
}

const snapshot = page => page.evaluate(() => window.feedbackSnapshot().find(object => object.id === 'target').geometry);
async function arm(page) {
  await page.evaluate(() => {
    window.inspectorStart = null;
    const start = event => {
      if (!event.isTrusted || window.inspectorStart !== null) return;
      window.inspectorStart = performance.now();
      for (const type of ['keydown','pointerdown','beforeinput']) document.removeEventListener(type, start, true);
    };
    for (const type of ['keydown','pointerdown','beforeinput']) document.addEventListener(type, start, true);
  });
}
async function latency(page) {
  return page.evaluate(() => window.inspectorStart === null ? null : Math.round((performance.now() - window.inspectorStart)*10)/10);
}

async function collectScreenshot(page, name) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({animations:'disabled',path:path.join(output,name+'.png')});
}

async function clearWidth(page, row) {
  const field = page.getByTestId('board-inspector-geometry-width');
  row.originalWidth = (await snapshot(page)).width;
  await field.focus();
  await arm(page);
  await field.press('ControlOrMeta+a');
  await field.press('Backspace');
  await field.press('Tab');
  row.actualWidth = (await snapshot(page)).width;
  row.displayWidth = Number(await field.inputValue());
  row.success = row.actualWidth === row.originalWidth && row.displayWidth === row.originalWidth;
}

async function commitRotation(page, row) {
  const field = page.getByTestId('board-inspector-geometry-rotation');
  await field.focus();
  await arm(page);
  await field.press('ControlOrMeta+a');
  await page.keyboard.type('-32.5');
  await field.press('Enter');
  row.committedRotation = (await snapshot(page)).rotation;
  row.focusAfterCommit = await field.evaluate(element => element === document.activeElement);
  await field.press('ControlOrMeta+a');
  await page.keyboard.type('60');
  await field.press('Escape');
  row.savedRotation = (await snapshot(page)).rotation;
  row.displayRotation = Number(await field.inputValue());
  row.success = row.committedRotation === -32.5 && row.savedRotation === -32.5 && row.displayRotation === -32.5 && row.focusAfterCommit;
}

async function restoreScroll(page, row, evidence) {
  const scroll = page.getByTestId('board-inspector-scroll-content');
  const collapsed = page.getByTestId('board-inspector-collapse');
  const geometry = page.getByTestId('board-inspector-geometry');
  row.beforeScroll = await scroll.evaluate(element => {
    element.scrollTop = element.scrollHeight;
    return element.scrollTop;
  });
  assert(row.beforeScroll > 0, 'Setup fixture must scroll');
  await arm(page);
  await collapsed.click();
  const object = await snapshot(page);
  row.centerExposed = await page.evaluate(({x,y,width,height}) => {
    const hit = document.elementFromPoint(x+width/2,y+height/2);
    return Boolean(hit && !hit.closest('[data-board-selected-object-panel]'));
  }, object);
  if (evidence) await collectScreenshot(page, '65-collapsed-' + evidence);
  await page.getByTestId('board-inspector-expand').click();
  row.afterScroll = await scroll.evaluate(element => element.scrollTop);
  row.isOpen = await geometry.evaluate(element => element.open);
  row.success = row.centerExposed && row.isOpen && Math.abs(row.afterScroll-row.beforeScroll) <= 2;
}

async function resizeToBounds(page, row, evidence) {
  row.bounds = [];
  for (const [axis,id] of [['width','board-inspector-resize'],['height','board-inspector-resize-height']]) {
    const handle = page.getByTestId(id);
    const outputLabel = handle.locator('[data-board-inspector-size-value]');
    const min = Number(await handle.getAttribute('aria-valuemin'));
    const max = Number(await handle.getAttribute('aria-valuemax'));
    const offsets = [];
    await handle.focus();
    if (axis === 'width') await arm(page);
    for (const [key,expected] of [['End',max],['Home',min]]) {
      await handle.press(key);
      const actual = Number(await handle.getAttribute('aria-valuenow'));
      const badge = await outputLabel.count() ? await outputLabel.evaluate(element => {
        const {color,backgroundColor,visibility,opacity} = getComputedStyle(element);
        const luminance = rgb => (rgb.match(/[\d.]+/g)||[]).slice(0,3).map(Number).reduce((sum,v,i) => {
          const s = v / 255;
          return sum + [0.2126,0.7152,0.0722][i] * (s <= .04045 ? s/12.92 : ((s+.055)/1.055)**2.4);
        }, 0);
        const values = [luminance(color),luminance(backgroundColor)].sort((a,b)=>a-b);
        const {left,top,right,bottom,width,height} = element.getBoundingClientRect();
        return {
          text:element.textContent?.trim(),
          visible:visibility === 'visible' && Number(opacity) > .9 && width > 0 && height > 0 && left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight,
          contrast:(values[1]+.05)/(values[0]+.05),
        };
      }) : null;
      offsets.push({key,expected,actual,badge,ariaText:await handle.getAttribute('aria-valuetext')});
    }
    row.bounds.push({axis,offsets});
    if (evidence) await collectScreenshot(page, '66-' + axis + '-' + evidence);
  }
  row.heightGripSeparated = await page.getByTestId('board-inspector-resize-height').evaluate(handle => {
    const content = handle.parentElement?.querySelector('[data-testid="board-inspector-scroll-content"]');
    return Boolean(content && content.getBoundingClientRect().bottom <= handle.getBoundingClientRect().top + 1);
  });
  row.success = row.heightGripSeparated && row.bounds.every(({offsets}) => offsets.every(({expected,actual,badge,ariaText}) => expected === actual && badge?.visible && badge.text === `${actual} px` && badge.contrast >= 4.5 && ariaText?.includes(String(actual))));
}

const tasks = {63:clearWidth,64:commitRotation,65:restoreScroll,66:resizeToBounds};

(async()=>{
  const browser = await chromium.launch();
  const results = [];
  try {
    // Screenshots use untimed passes so screenshot encoding cannot affect any observation.
    for (let attempt=0;attempt<=count+1;attempt++) {
      const evidence = attempt === 0 ? 'light' : attempt > count ? 'dark' : null;
      const theme = evidence ?? (attempt % 2 === 1 ? 'dark' : 'light');
      for (const round of rounds) {
        const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'});
        page.setDefaultTimeout(6500);
        const row = {round,attempt,width,height,mode,theme,elapsedMs:null,errors:[]};
        page.on('pageerror',error=>row.errors.push(error.message));
        try {
          await selectShape(page, round !== 66);
          if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
          await tasks[round](page,row,evidence);
          row.elapsedMs = await latency(page);
          if (evidence && round !== 66) await collectScreenshot(page, round + '-' + evidence);
        } catch(error) {
          row.error = error.message;
        } finally {
          if (!evidence) results.push(row);
          else if (row.error || row.errors.length) console.error(JSON.stringify({event:'screenshot-failure',round,theme,error:row.error,pageErrors:row.errors}));
          await page.close();
        }
      }
      fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({browser:browser.version(),results},null,2));
    }
  } finally {await browser.close();}
  let accepted = true;
  for (const round of rounds) {
    const rows = results.filter(result=>result.round === round);
    const successes = rows.filter(result=>result.success && result.errors.length === 0 && result.elapsedMs !== null);
    const times = successes.map(result=>result.elapsedMs).sort((a,b)=>a-b);
    const medianMs = times.length ? times[Math.floor(times.length/2)] : null;
    const setupClean = rows.every(result=>result.errors.length === 0 && !result.error && Number.isFinite(result.elapsedMs));
    const passed = mode === 'baseline' ? setupClean && successes.length === 0 : setupClean && successes.length === count && medianMs <= budgetsMs[round];
    if (!passed) accepted = false;
    console.log(JSON.stringify({round,successes:successes.length,attempts:rows.length,medianMs,budgetMs:budgetsMs[round],setupClean,passed}));
  }
  console.log('Evidence saved to '+output);
  if (!accepted) process.exitCode = 1;
})().catch(error=>{console.error(error);process.exitCode=1;});
