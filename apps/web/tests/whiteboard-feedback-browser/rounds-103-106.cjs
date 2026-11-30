const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('../../node_modules/playwright-core');

const [mode = 'candidate', base = 'http://127.0.0.1:33755'] = process.argv.slice(2);
const out = process.env.BOARD_CANVAS_PERF_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'board-canvas-perf-'));
const attempts = Number(process.env.BOARD_CANVAS_PERF_ATTEMPTS || 5);
const rounds = (process.env.BOARD_CANVAS_PERF_ROUNDS || '103,104,105,106').split(',').map(Number);
assert(['baseline','candidate'].includes(mode) && Number.isInteger(attempts) && attempts > 0);
fs.mkdirSync(out,{recursive:true});

const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function eraser(page) {
  return page.evaluate(() => {
    const repetitions = 5;
    const start = performance.now();
    const hits = Array.from({length:repetitions}, () => window.canvasPerf.eraser());
    return {hits, timeMs:(performance.now()-start)/repetitions};
  });
}
async function draw(page,screenshot) {
  const timeMs = await page.evaluate(() => {
    const canvas = document.querySelector('canvas.upper-canvas');
    const start = performance.now();
    const send = (type,x,y,buttons) => canvas.dispatchEvent(new MouseEvent(type,{clientX:x,clientY:y,bubbles:true,button:0,buttons}));
    send('mousedown',250,300,1);
    for (let index=1;index<=96;index++) send('mousemove',250+index*4,300+Math.sin(index/8)*25,1);
    return performance.now()-start;
  });
  await frames(page);
  const preview = await page.evaluate(() => {
    const surface = document.querySelector('[data-testid="board-fabric-surface"]');
    const canvas = document.querySelector('canvas.lower-canvas');
    const hasInk = [...canvas.getContext('2d').getImageData(245,264,395,74).data].some((value,index)=>index%4===3&&value!==0);
    return {previewObjects:window.canvasPerf.state.previewAdds,segments:Number(surface.dataset.drawingPreviewSegments),hasInk};
  });
  if (screenshot) await page.screenshot({path:path.join(out,'104-preview.png'),animations:'disabled'});
  await page.evaluate(() => document.querySelector('canvas.upper-canvas').dispatchEvent(new MouseEvent('mouseup',{clientX:634,clientY:287,button:0,buttons:0,bubbles:true})));
  await frames(page);
  const committed = await page.evaluate(() => {
    const state = window.canvasPerf.state;
    return {sampleCount:state.commit?.points.length,first:state.commit?.points[0],last:state.commit?.points.at(-1),appearance:state.commit?.appearance,
      visibleObjects:state.lastCanvas?.getObjects().filter(object => object.data?.boardObjectId === 'stroke').length};
  });
  return {timeMs,...preview,committed};
}
async function zoom(page) {
  await page.waitForFunction(() => window.canvasPerf.state.lastCanvas?.getActiveObject()?.data?.boardObjectId === 'shape-0');
  const started = await page.evaluate(() => {
    window.canvasPerf.state.controlSets=0;
    const start=performance.now();
    window.canvasPerf.setZoom(.3);
    return start;
  });
  await page.waitForFunction(() => document.querySelector('[data-testid="board-fabric-surface"]').dataset.viewportZoom==='0.3');
  await frames(page);
  const small = await page.evaluate(() => ({
    visits:window.canvasPerf.state.controlSets,
    controls:window.canvasPerf.state.lastCanvas.getActiveObject()?.hasControls,
    flag:document.querySelector('[data-testid="board-fabric-surface"]').dataset.objectControlsVisible,
    timeMs:performance.now(),
  }));
  await page.evaluate(() => { window.canvasPerf.state.controlSets=0; window.canvasPerf.setZoom(1); });
  await page.waitForFunction(() => document.querySelector('[data-testid="board-fabric-surface"]').dataset.viewportZoom==='1');
  await frames(page);
  const large = await page.evaluate(() => ({
    visits:window.canvasPerf.state.controlSets,
    controls:window.canvasPerf.state.lastCanvas.getActiveObject()?.hasControls,
    flag:document.querySelector('[data-testid="board-fabric-surface"]').dataset.objectControlsVisible,
  }));
  return {small,large,timeMs:small.timeMs-started};
}
async function cache(page) {
  return page.evaluate(() => {
    const start=performance.now();
    const dimensions=window.canvasPerf.cache();
    const timeMs=performance.now()-start;
    const canvas=document.querySelector('canvas.lower-canvas');
    const outside=canvas.getContext('2d').getImageData(360,374,5,6).data;
    return {centers:window.canvasPerf.state.cacheCenters,dimensions,timeMs,outsideInk:[...outside].some((value,index)=>index%4===3&&value!==0)};
  });
}
const tasks = {103:eraser,104:draw,105:zoom,106:cache};
function correct(round,row) {
  if (round===103) return row.hits.every(hits=>JSON.stringify(hits)==='["hit-rotated","hit-thick"]');
  if (round===104) return row.segments===96 && row.hasInk && row.committed.sampleCount===97 && row.committed.visibleObjects===1 && row.committed.appearance.opacity===.65;
  if (round===105) return row.small.controls===false && row.small.flag==='false' && row.large.controls===true && row.large.flag==='true';
  if (round===106) return row.dimensions.length===25 && row.dimensions.every(item=>item.width>0&&item.height>0) && row.outsideInk;
  return false;
}
(async()=>{
  const browser=await chromium.launch();
  const rows=[];
  try {
    for (const round of rounds) for(let attempt=0;attempt<=attempts;attempt++) {
      const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
      const row={round,attempt,mode,errors:[]};
      page.on('pageerror',error=>row.errors.push(error.message));
      try {
        await page.goto(new URL('/canvas-perf.html?round='+round,base).toString());
        await page.getByTestId('board-fabric-canvas').waitFor();
        await frames(page);
        Object.assign(row,await tasks[round](page,attempt===0));
        row.ok=correct(round,row)&&row.errors.length===0;
        if (attempt===0&&round!==104) await page.screenshot({path:path.join(out,round+'.png'),animations:'disabled'});
      } catch(error) { row.error=error.message; row.ok=false; }
      finally {
        if (attempt) rows.push(row);
        else if(!row.ok) console.error('Warm-up',JSON.stringify(row));
        await page.close();
      }
      fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({browser:browser.version(),width:1440,height:900,rows},null,2));
    }
  } finally {await browser.close();}
  for(const round of rounds) {
    const measured=rows.filter(row=>row.round===round);
    const valid=measured.filter(row=>row.ok);
    const times=valid.map(row=>row.timeMs).sort((a,b)=>a-b);
    console.log(JSON.stringify({round,successes:valid.length,trials:measured.length,medianMs:times.length?times[Math.floor(times.length/2)]:null}));
  }
  if(rows.some(row=>!row.ok)) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1});
