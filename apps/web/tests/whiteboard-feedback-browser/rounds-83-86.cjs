const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const [mode = 'candidate', base = 'http://127.0.0.1:33755', widthArg = '1440'] = process.argv.slice(2);
const width = Number(widthArg);
const height = width === 1440 ? 900 : 844;
const attempts = Number(process.env.BOARD_VISUAL_ATTEMPTS || 5);
const output = process.env.BOARD_VISUAL_ROUNDS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'board-appearance-rounds-'));
const rounds = [83,84,85,86];
const budgetsMs = {83:1500,84:1800,85:1500,86:1500};
const kinds = {83:'shape',84:'appearance-mixed-drawing',85:'shape',86:'image'};
assert(['candidate','baseline'].includes(mode) && [390,1440].includes(width) && Number.isInteger(attempts) && attempts > 0);
fs.mkdirSync(output, {recursive:true});

const ready = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const content = page => page.evaluate(() => window.feedbackSnapshot().find(object => object.id === 'target').extensionData.contentObject);
async function select(page, round) {
  const kind = kinds[round];
  const byId = id => page.getByTestId(id);
  await page.goto(new URL('/audit.html?kind=' + kind, base).toString());
  await byId('board-tool-select').waitFor();
  await byId('board-a11y-object-target').press('Enter');
  if (kind === 'shape') {
    await byId('board-thinking-editor').press('Escape');
    await byId('board-thinking-editor').waitFor({state:'hidden'});
  }
  await ready(page);
  if (round === 86) await arm(page);
  await byId('board-inspector-expand').click();
}
async function capture(page, name) {
  await ready(page);
  await page.screenshot({animations:'disabled',path:path.join(output,name+'.png')});
}
async function arm(page) {
  await page.evaluate(() => {
    window.appearanceTaskStart = null;
    const start = event => {
      if (!event.isTrusted || window.appearanceTaskStart !== null) return;
      window.appearanceTaskStart = performance.now();
      for (const type of ['keydown','pointerdown','beforeinput']) document.removeEventListener(type,start,true);
    };
    for (const type of ['keydown','pointerdown','beforeinput']) document.addEventListener(type,start,true);
  });
}
const elapsed = page => page.evaluate(() => window.appearanceTaskStart === null ? null : Math.round((performance.now() - window.appearanceTaskStart)*10)/10);

async function enterPercent(page, field, percent) {
  await field.focus();
  await field.press('ControlOrMeta+a');
  await page.keyboard.type(String(percent));
  await field.press('Enter');
}
async function shapeOpacity(page, row) {
  const field = page.getByRole('spinbutton',{name:'形状透明度百分比',exact:true});
  const slider = page.getByRole('slider',{name:'形状透明度',exact:true});
  await (mode === 'candidate' ? field : slider).focus();
  await arm(page);
  if (mode === 'candidate') await enterPercent(page,field,67);
  else {
    // Nearest reachable old slider values with the existing 5-point steps.
    for (let press=0;press<7;press++) await slider.press('ArrowLeft');
    row.oldSliderStep = await slider.getAttribute('step');
  }
  row.opacity = (await content(page)).opacity;
  row.displayed = mode === 'candidate' ? Number(await field.inputValue()) : null;
  row.focusKept = mode === 'candidate' && await field.evaluate(input=>input===document.activeElement);
  row.success = row.opacity === .67 && row.displayed === 67 && row.focusKept;
}

async function mixedOpacity(page, row, evidence) {
  const field = page.getByRole('spinbutton',{name:'笔迹透明度百分比',exact:true});
  const slider = page.getByRole('slider',{name:'笔迹透明度',exact:true});
  const mixed = page.getByText('混合 · 调整后统一',{exact:true});
  row.seed = (await content(page)).strokes.map(stroke=>({id:stroke.id,opacity:stroke.opacity,tool:stroke.tool}));
  assert.deepEqual(row.seed.map(stroke=>stroke.opacity),[.25,.85,1],'fixture must have two visible strokes and an eraser');
  await (mode === 'candidate' ? field : slider).focus();
  await arm(page);
  if (evidence) await capture(page,'84-mixed-'+evidence);
  row.mixedReadout = await mixed.isVisible();
  row.mixedAccessible = (await slider.getAttribute('aria-valuetext')) === '混合';
  if (mode === 'candidate') await enterPercent(page,field,65);
  else {
    for (let press=0;press<8;press++) await slider.press('ArrowRight');
  }
  row.final = (await content(page)).strokes.map(stroke=>({id:stroke.id,opacity:stroke.opacity,tool:stroke.tool}));
  row.displayed = mode === 'candidate' ? Number(await field.inputValue()) : null;
  row.success = row.mixedReadout && row.mixedAccessible && row.displayed === 65 &&
    row.final.map(stroke=>stroke.opacity).every((opacity,index)=>opacity===[.65,.65,1][index]) &&
    row.final.map(stroke=>stroke.id).join(',') === row.seed.map(stroke=>stroke.id).join(',');
}

async function removeBorder(page,row) {
  const group = page.getByRole('group',{name:'形状边框粗细',exact:true});
  const action = group.getByRole('button',{name:mode==='candidate'?'形状边框粗细 无边框':'形状边框粗细 0px',exact:true});
  const previous = await content(page);
  await action.focus();
  await arm(page);
  await action.press('Enter');
  const current = await content(page);
  row.borderWidth = current.borderWidth;
  row.actionText = (await action.innerText()).trim();
  row.selected = (await action.getAttribute('aria-pressed'))==='true';
  row.otherStylesPreserved = current.fill === previous.fill && current.borderColor === previous.borderColor && current.borderStyle === previous.borderStyle;
  row.success = row.borderWidth === 0 && row.actionText === '无边框' && row.selected && row.otherStylesPreserved;
}

async function replaceFailedImage(page,row,evidence) {
  const properties = page.getByTestId('board-image-properties');
  const replacement = properties.getByRole('button',{name:'替换',exact:true});
  const state = page.getByTestId('board-image-transfer-status');
  const dimensions = page.getByTestId('board-image-dimensions');
  await replacement.focus();
  row.failureShown = await state.isVisible() && (await state.textContent()).trim()==='上传失败';
  row.dimensionsShown = await dimensions.count() ? (await dimensions.textContent()).trim() : null;
  row.oldZeroDimensions = (await properties.textContent()).includes('0 × 0');
  if (evidence) await capture(page,'86-image-state-'+evidence);
  await replacement.press('Enter');
  const dialog = page.getByTestId('board-image-upload-dialog');
  await dialog.waitFor();
  row.dialogOpened = await dialog.isVisible();
  row.success = row.failureShown && row.dimensionsShown === '尺寸未知' && !row.oldZeroDimensions && row.dialogOpened;
}

const tasks = {83:shapeOpacity,84:mixedOpacity,85:removeBorder,86:replaceFailedImage};
(async()=>{
  const browser = await chromium.launch();
  const results = [];
  try {
    for (let attempt=0;attempt<=attempts+1;attempt++) {
      const evidence = attempt === 0 ? 'light' : attempt > attempts ? 'dark' : null;
      const theme = evidence ?? (attempt % 2 === 1 ? 'dark' : 'light');
      for (const round of rounds) {
        const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'});
        page.setDefaultTimeout(6500);
        const row = {round,attempt,width,height,mode,theme,elapsedMs:null,errors:[]};
        page.on('pageerror',error=>row.errors.push(error.message));
        try {
          await select(page,round);
          if (theme === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark'));
          await tasks[round](page,row,evidence);
          row.elapsedMs = await elapsed(page);
          if (evidence && round !== 86) await capture(page, round + '-' + evidence);
        } catch(error) {
          row.error = error.message;
          if (evidence) console.error(JSON.stringify({event:'screenshot-failure',round,theme,error:row.error}));
        } finally {
          if (!evidence) results.push(row);
          await page.close();
        }
      }
      fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({browser:browser.version(),results},null,2));
    }
  } finally {await browser.close();}
  let accepted = true;
  for (const round of rounds) {
    const trials = results.filter(result=>result.round===round);
    const successes = trials.filter(result=>result.success && result.errors.length===0 && !result.error && result.elapsedMs!==null);
    const times = successes.map(result=>result.elapsedMs).sort((a,b)=>a-b);
    const medianMs = times.length ? times[Math.floor(times.length/2)] : null;
    const setupClean = trials.every(result=>result.errors.length===0 && !result.error && Number.isFinite(result.elapsedMs));
    const passed = mode==='baseline' ? setupClean && successes.length===0 : setupClean && successes.length===attempts && medianMs<=budgetsMs[round];
    if (!passed) accepted = false;
    console.log(JSON.stringify({round,successes:successes.length,attempts:trials.length,medianMs,budgetMs:budgetsMs[round],setupClean,passed}));
  }
  console.log('Evidence saved to '+output);
  if (!accepted) process.exitCode = 1;
})().catch(error=>{console.error(error);process.exitCode=1;});
