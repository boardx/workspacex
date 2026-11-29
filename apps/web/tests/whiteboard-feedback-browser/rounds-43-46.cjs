const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('../../node_modules/playwright-core');
const phase = process.argv[2] || 'candidate';
assert(['baseline', 'candidate'].includes(phase), 'Usage: node rounds-43-46.cjs [baseline|candidate] [baseUrl] [rounds] [width]');
const base = process.argv[3] || process.env.BOARD_VISUAL_AUDIT_URL || 'http://127.0.0.1:33755';
const out = process.env.BOARD_VISUAL_AUDIT_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'board-visual-audit-'));
const modern = phase !== 'baseline';
const targetRounds = (process.argv[4] || '43,44,45,46').split(',').map(Number);
const width = process.argv[5] ? Number(process.argv[5]) : 1440;
const height = width === 1440 ? 900 : 844;
const fileName = 'Workshops-Facilitator-ReferencePack-中文共创材料与参与者反馈终稿-Iteration20261129-Review.png';
const kinds = {43:'text',44:'shape',45:'image',46:'shape'};
const str = (rows) => JSON.stringify(rows, null, 2);
fs.mkdirSync(out, {recursive:true});

async function select(p, kind) {
  const row = p.getByTestId('board-a11y-object-target');
  await row.press('Enter');
  if (kind === 'shape' || kind === 'text') {
    const edit = p.getByTestId('board-thinking-editor');
    await edit.waitFor();
    await edit.press('Escape');
    await edit.waitFor({state:'hidden'});
  }
  await p.getByTestId('board-context-toolbar').waitFor();
}

async function arm(p) {
  await p.evaluate(() => {
    window.visualStart = null;
    for (const name of ['pointerdown','keydown','input']) {
      document.addEventListener(name, (event) => {
        if (window.visualStart === null && event.isTrusted) window.visualStart = performance.now();
      }, {capture:true, once:true});
    }
  });
}

async function finish(p) {
  return p.evaluate(() => {
    if (window.visualStart === null) throw new Error('No browser input event registered');
    return Math.round((performance.now() - window.visualStart)*10)/10;
  });
}

async function snapshot(p) {
  return p.evaluate(() => window.feedbackSnapshot().find(o => o.id === 'target'));
}

async function title(p, row, shots) {
  if (modern) await p.getByTestId('board-inspector-text').click();
  else {
    await p.getByTestId('board-inspector-expand').click();
    await p.getByTestId('board-widget-advanced-format').locator('summary').click();
    await p.getByTestId('board-inspector-text').click();
  }
  const menu = modern ? p.getByTestId('board-text-format-controls') : p.getByTestId('board-tool-popover');
  const preset = menu.getByRole('combobox', {name:modern ? '样式预设' : '文字样式', exact:true});
  await preset.selectOption('title');
  row.title = (await snapshot(p)).extensionData?.thinkingInput?.text;
  assert.deepEqual([row.title.preset,row.title.fontSize,row.title.bold,row.title.lineHeight], ['title',48,true,1.15]);
  if (shots) await p.screenshot({path:path.join(out, '43-title.png')});
  await preset.selectOption('body');
  row.body = (await snapshot(p)).extensionData?.thinkingInput?.text;
  assert.deepEqual([row.body.preset,row.body.fontSize,row.body.bold,row.body.lineHeight], ['body',18,false,1.4]);
  row.elapsedMs = await finish(p);
  if (shots) await p.screenshot({path:path.join(out, '43-body.png')});
}

async function custom(p, row, shots) {
  await p.getByTestId('board-inspector-expand').click();
  const fill = p.getByTestId('board-shape-fill');
  const picker = fill.getByLabel('形状填充色自定义', {exact:true});
  // Set up a pre-existing custom fill through the real color control before timing inspection.
  await picker.fill('#269f72');
  const object = await snapshot(p);
  assert.equal(object.extensionData?.contentObject?.fill,'#269F72');
  row.canonicalFill = object.extensionData.contentObject.fill;
  await p.getByTestId('board-inspector-collapse').click();
  await arm(p);
  await p.getByTestId('board-inspector-expand').click();
  row.visibleValue = (await fill.textContent()).includes('#269F72');
  row.verified = await fill.evaluate(e => {
    const custom = e.querySelector('input[type=color]')?.closest('label');
    return Array.from(custom?.querySelectorAll('span') || []).some(s =>
      getComputedStyle(s).backgroundColor === 'rgb(38, 159, 114)' && s.getBoundingClientRect().width >= 20);
  });
  row.elapsedMs = await finish(p);
  if (shots) await p.screenshot({path:path.join(out, '44-custom-fill.png')});
  assert(row.visibleValue && row.verified,'Custom value is saved but lacks visible hex and swatch');
}

async function fullName(p, row, shots) {
  await p.getByTestId('board-inspector-expand').click();
  const inspector = p.getByTestId('board-image-properties');
  const caption = inspector.getByRole('heading',{name:fileName,exact:true});
  const replace = inspector.getByRole('button',{name:'替换',exact:true});
  await caption.waitFor();
  row.fullName = await caption.evaluate(e => {
    const range = new Range();
    range.selectNodeContents(e);
    const r = range.getBoundingClientRect();
    const b = e.getBoundingClientRect();
    return r.width <= b.width + 1 && r.bottom <= b.bottom + 1 && r.right <= b.right + 1;
  });
  row.replaceWidth = (await replace.boundingBox())?.width;
  row.elapsedMs = await finish(p);
  if (shots) await p.screenshot({path:path.join(out, '45-image-name.png')});
  assert(row.fullName && row.replaceWidth >= 44,'Full file name or replace action is clipped');
  await replace.click();
  await p.getByTestId('board-image-upload-dialog').waitFor();
}

async function contrast(p, row, shots) {
  await p.getByTestId('board-inspector-expand').click();
  row.swatches = [];
  for (const [theme,color] of [['light','#F4F4F5'],['dark','#18181B']]) {
    await p.evaluate(theme => document.documentElement.classList.toggle('dark',theme === 'dark'), theme);
    const option = p.getByRole('button',{name:'形状文字颜色 '+color,exact:true});
    await option.press('Enter');
    if (shots) await option.screenshot({path:path.join(out, '46-swatch-'+theme+'.png')});
    const visual = await option.evaluate(e => {
      const input = e.querySelector('span');
      const check = input?.querySelector('svg');
      const luminance = rgb => {
        const vals = (rgb.match(/[\d.]+/g)||[]).slice(0,3).map(n=>Number(n)/255);
        return vals.reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
      };
      if (!input || !check) throw new Error('Swatch lacks check');
      const [min,max] = [luminance(getComputedStyle(input).backgroundColor),luminance(getComputedStyle(check).color)].sort((a,b)=>a-b);
      return {ratio:(max+.05)/(min+.05),selected:e.getAttribute('aria-pressed')==='true',focus:e.matches(':focus-visible')};
    });
    const object = await snapshot(p);
    row.swatches.push({theme,color,textColor:object.extensionData?.contentObject?.textColor,...visual});
  }
  row.elapsedMs = await finish(p);
  assert(row.swatches.every(x => x.ratio>=3 && x.textColor === x.color && x.selected && x.focus), 'Swatch needs high contrast, keyboard focus and pressed state in both themes');
}

(async()=>{
  const browser = await chromium.launch();
  const rows = [];
  try {
    for (let attempt=0;attempt<=Number(process.env.VISUAL_ATTEMPTS || 5);attempt++) {
      for (const round of targetRounds) {
        const p = await browser.newPage({viewport:{width,height}, deviceScaleFactor:1});
        p.setDefaultTimeout(8000);
        const row = {round,attempt,width,height,phase,elapsedMs:null,errors:[]};
        p.on('pageerror', error=>row.errors.push(error.message));
        try {
          await p.goto(base+'/audit.html?kind='+kinds[round]+'&fileName='+encodeURIComponent(fileName));
          await p.getByTestId('board-tool-select').waitFor();
          await select(p,kinds[round]);
          await arm(p);
          await ({43:title,44:custom,45:fullName,46:contrast})[round](p,row,attempt===0);
          row.ok = row.errors.length===0;
        } catch(e) {
          row.ok=false;
          row.error=e.message;
          if (row.elapsedMs===null) row.elapsedMs=await finish(p).catch(()=>null);
        } finally {
          if (attempt>0) rows.push(row);
          fs.writeFileSync(path.join(out,'report.json'),str({browser:browser.version(),rows}));
          await p.close();
        }
      }
    }
  } finally {await browser.close();}
  for (const round of targetRounds) {
    const group=rows.filter(r=>r.round===round), successes=group.filter(r=>r.ok), times=successes.map(r=>r.elapsedMs).sort((a,b)=>a-b);
    console.log(JSON.stringify({round,success:successes.length,total:group.length,medianMs:times.length?times[Math.floor(times.length/2)]:null,errors:[...new Set(group.filter(r=>!r.ok).map(r=>r.error))]}));
  }
  console.log('Evidence saved to ' + out);
  const expectedBaselineEvidence = {
    44: 'Custom value is saved but lacks visible hex and swatch',
    45: 'Full file name or replace action is clipped',
    46: 'Swatch needs high contrast, keyboard focus and pressed state in both themes',
  };
  const invalid = rows.some(row => {
    if (row.errors.length || row.elapsedMs === null) return true;
    if (modern || row.round === 43) return !row.ok || row.elapsedMs > 10000;
    return row.ok || row.error !== expectedBaselineEvidence[row.round];
  });
  if (invalid) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
