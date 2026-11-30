const { chromium } = require('../../node_modules/playwright-core');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { once } = require('node:events');
const boardId = '22222222-2222-4222-8222-222222222222';
const importId = '3ff5f305-719c-4c74-8f73-adc96aa4e779';
const [origin, output, selection] = process.argv.slice(2);
if (!origin || !output?.endsWith('.json')) throw new Error('Usage: node rounds-107-110.cjs <fixture origin> <output.json> [107,108,109,110]');
const rounds = selection ? selection.split(',').map(Number) : [107, 108, 109, 110];
const trials = Number(process.env.WORKFLOW_TRIALS || 5);
const binaryRounds = rounds.some(round => round === 107 || round === 108);
const sizeMiB = Number(process.env.BOARD_PORTABLE_SIZE_MIB || 32);
if (!Number.isInteger(sizeMiB) || sizeMiB < 1 || sizeMiB > 32) throw new Error('BOARD_PORTABLE_SIZE_MIB must be 1–32');
const bytes = sizeMiB * 1024 * 1024;
const objects = [{
  id: 'benchmark-note', schemaVersion: 1, kind: 'sticky', text: 'Large-workflow fixture',
  geometry: { x: 0, y: 0, width: 120, height: 100, rotation: 0 },
  style: {}, parentId: null, orderKey: 'a',
}];
const objectPayload = Buffer.from(JSON.stringify(objects));
const encodedBundle = Buffer.from(JSON.stringify({
  format: 'workspacex.board.bundle.v1', revision: { epoch: 1, seq: 0 },
  objects: {
    path: 'objects.json', content: objects, sizeBytes: objectPayload.length,
    sha256: createHash('sha256').update(objectPayload).digest('hex'),
  }, media: [],
}));
const payload = binaryRounds ? Buffer.alloc(bytes, 32) : Buffer.alloc(0);
if (binaryRounds) encodedBundle.copy(payload);
const sha256 = createHash('sha256').update(payload).digest('hex');
const issueDetail = index => `Archive entry #${index} cannot be imported. ${'Long representative detail. '.repeat(25)}`;
const importReport = {
  importId, executable: false, counts: { discovered: 200, accepted: 0, unsupported: 200, assets: 0 },
  issues: Array.from({ length: 1000 }, (_, index) => ({
    code: 'FILE_SKIPPED', sourceId: null, sourceType: null, detail: issueDetail(index + 1),
  })),
  items: Array.from({ length: 200 }, (_, index) => ({
    sourceId: `object-${index + 1}`, sourceType: 'unknown', outcome: 'skipped', reasonCode: 'UNSUPPORTED_ITEM', detail: 'Fixture object',
  })),
  exportFormat: 'workspacex.whiteboard-import-report.v1',
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const exportHeader = JSON.stringify({ mime: 'application/json', fileName: 'stress-board.json',
  sizeBytes: payload.length, sha256 }).slice(0, -1) + ',"contentBase64":"';
const exportTail = '"}';
const exportSize = Buffer.byteLength(exportHeader) + 4 * Math.ceil(payload.length / 3) + exportTail.length;
const fixtures = new Map();

async function binaryServer() {
  const server = createServer(async (request, response) => {
    const key = new URL(request.url, 'http://127.0.0.1').searchParams.get('fixture');
    const fixture = fixtures.get(key);
    if (!fixture) { response.writeHead(404).end(); return; }
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Timing-Allow-Origin': origin,
      'Content-Type': 'application/json',
    };
    if (request.method === 'OPTIONS') { response.writeHead(204, headers).end(); return; }
    fixture.requests++;
    if (fixture.round === 107) {
      let prefix = '', remainder = '', declared, byteCount = 0, endReceived = false;
      const actual = createHash('sha256');
      const field = '"contentBase64":"';
      try {
        for await (const chunk of request) {
          let text = chunk.toString('ascii');
          if (!declared) {
            prefix += text;
            const start = prefix.indexOf(field);
            if (start < 0) {
              if (prefix.length > 8192) throw new Error('Missing file field');
              continue;
            }
            declared = JSON.parse(prefix.slice(0, start) + '"contentBase64":""}}').file;
            text = prefix.slice(start + field.length);
            prefix = '';
          }
          if (endReceived) continue;
          const end = text.indexOf('"');
          if (end >= 0) { text = text.slice(0, end); endReceived = true; }
          const encoded = remainder + text;
          const boundary = endReceived ? encoded.length : encoded.length - (encoded.length % 4);
          const decoded = Buffer.from(encoded.slice(0, boundary), 'base64');
          remainder = encoded.slice(boundary);
          byteCount += decoded.length;
          actual.update(decoded);
        }
        fixture.verified = endReceived && declared?.sizeBytes === payload.length && byteCount === payload.length &&
          declared.sha256 === sha256 && actual.digest('hex') === sha256;
      } catch {
        fixture.verified = false;
      }
      await sleep(160);
      response.writeHead(fixture.verified ? 200 : 422, headers)
        .end(JSON.stringify({ epoch: 1, seq: 1, replayed: false, objectCount: 1, assetCount: 0 }));
    } else {
      await sleep(160);
      response.writeHead(200, { ...headers, 'Content-Length': exportSize });
      try {
        response.write(exportHeader);
        const chunkSize = 96 * 1024;
        for (let start = 0; start < payload.length; start += chunkSize) {
          if (!response.write(payload.subarray(start, start + chunkSize).toString('base64'))) {
            await once(response, 'drain');
          }
        }
        response.end(exportTail);
      } catch {
        response.destroy();
      }
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

async function trial(browser, round, sample, servicePort, inputFile) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(12000);
  const errors = [];
  const downloaded = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('download', record => downloaded.push(record));
  let requests = 0, concurrent = 0, maxConcurrent = 0, verified = false;
  let observed;
  let releaseGate;
  const gate = new Promise(resolve => { releaseGate = resolve; });
  try {
    const fixtureKey = `${round}-${sample}`;
    const binary = { round, requests: 0, verified: false };
    if (round <= 108) {
      fixtures.set(fixtureKey, binary);
      const operation = round === 107 ? 'import' : 'export';
      const endpoint = `/whiteboards/${boardId}/portable/${operation}`;
      await page.route(`**${endpoint}`, route => route.continue({
        url: `http://127.0.0.1:${servicePort}${endpoint}?fixture=${fixtureKey}`,
      }));
    }
    if (round === 109) {
      await page.route(`**/whiteboards/${boardId}/imports`, route => route.fulfill({ json: { importId } }));
      await page.route(`**/imports/${importId}/preflight`, async route => {
        requests++;
        await sleep(160);
        await page.evaluate(() => { window.workflowMark('serverReply'); });
        return route.fulfill({ json: importReport });
      });
      await page.route(`**/imports/${importId}/execute`, route => {
        requests++;
        return route.fulfill({ status: 500, json: {} });
      });
    }
    if (round === 110) {
      await page.route(`**/whiteboards/${boardId}/comments`, async route => {
        const request = ++requests;
        concurrent++;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await gate;
        await sleep(request === 1 ? 1300 : 1900);
        if (request === 1) {
          await page.evaluate(() => { window.workflowMark('serverReply'); });
        }
        concurrent--;
        const threadId = '9195b3f3-c5b0-4142-8c69-c24a4fa49377';
        return route.fulfill({ json: { items: [{
          id: threadId, boardId, objectId: 'target', worldPosition: null, status: 'open', revision: 1,
          resolvedBy: null, resolvedAt: null, archivedAt: null,
          comments: [{ id: '71797f06-63a9-4015-a894-78b52dfbf707', threadId, boardId, objectId: 'target',
            worldPosition: null, parentCommentId: null, authorId: 'editor', body: 'Loaded authoritative discussion',
            mentions: [], createdAt: '2026-11-30T00:00:00Z', deletedAt: null }],
        }] } }).catch(() => {});
      });
      await page.route(`**/whiteboards/${boardId}/mentionable-members`, route => route.fulfill({ json: { items: [] } }));
    }

    await page.goto(origin + (round === 110 ? '/audit.html?kind=shape' : '/import-shell.html'), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    const status = page.getByTestId('board-import-progress');
    const report = page.getByTestId('board-import-report');
    const comments = page.getByTestId('board-comments-panel');
    const draft = comments.getByRole('textbox', { name: '评论内容' });
    if (round === 110) {
      const row = page.getByTestId('board-a11y-object-target');
      await row.focus();
      await row.press('Enter');
      const inline = page.getByTestId('board-thinking-editor');
      await inline.press('Escape');
      await inline.waitFor({ state: 'hidden' });
      await page.getByTestId('board-context-toolbar').getByRole('button', { name: '评论', exact: true }).click();
      await draft.waitFor();
      await draft.click();
    } else {
      await page.getByTestId('board-title-menu').click();
      await page.getByTestId('board-import-open').click();
      if (round === 107) {
        await page.getByTestId('board-import-source').selectOption('workspacex');
        await page.getByTestId('board-import-file').setInputFiles(inputFile);
      } else if (round === 109) {
        await page.getByTestId('board-import-file').setInputFiles({
          name: 'stress-board.zip', mimeType: 'application/zip', buffer: Buffer.from('Preflight archive input fixture'),
        });
      }
    }
    await page.evaluate(round => {
      const markers = {};
      const frames = [];
      const longTasks = [];
      let running = true;
      window.workflowMark = key => { markers[key] = performance.now(); };
      const tracked = { 107: '/portable/import', 108: '/portable/export', 109: '/preflight', 110: '/comments' }[round];
      const nativeFetch = window.fetch;
      window.fetch = async (...args) => {
        const url = args[0] instanceof Request ? args[0].url : String(args[0]);
        if (!new URL(url, location.href).pathname.endsWith(tracked)) return nativeFetch(...args);
        if (markers.fetchCall === undefined) window.workflowMark('fetchCall');
        const response = await nativeFetch(...args);
        if (markers.headers === undefined) window.workflowMark('headers');
        const readText = response.text.bind(response);
        response.text = async () => {
          const text = await readText();
          if (markers.bodyReady === undefined) window.workflowMark('bodyReady');
          return text;
        };
        return response;
      };
      const frame = time => { frames.push(time); if (running) requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      const observer = new PerformanceObserver(list => list.getEntries().forEach(entry => {
        longTasks.push({ time: entry.startTime, duration: entry.duration });
      }));
      observer.observe({ entryTypes: ['longtask'] });
      function start(event) {
        if (!event.isTrusted || markers.start !== undefined) return;
        window.workflowMark('start');
        requestAnimationFrame(() => window.workflowMark('firstFrame'));
      }
      document.addEventListener('click', start, true);
      document.addEventListener('keydown', start, true);
      const feedback = new MutationObserver(() => {
        if (markers.start === undefined) return;
        const status = document.querySelector('[data-testid="board-import-progress"]');
        if (markers.feedback === undefined && status?.textContent?.match(/正在/)) window.workflowMark('feedback');
        if (markers.report === undefined && document.querySelector('[data-testid="board-import-report"]')) window.workflowMark('report');
        if (markers.completed === undefined && status?.textContent?.includes('导入完成')) window.workflowMark('completed');
        if (markers.download === undefined && status?.textContent?.includes('stress-board.json') && status.textContent.includes('下载')) window.workflowMark('download');
        if (markers.comments === undefined && document.querySelector('[data-testid="board-comments-panel"] article')) window.workflowMark('comments');
      });
      feedback.observe(document.body, { childList: true, subtree: true, characterData: true });
      window.workflowStop = () => {
        window.workflowMark('end');
        running = false;
        observer.disconnect();
        feedback.disconnect();
        const resources = performance.getEntriesByType('resource').filter(entry =>
          /\/(portable\/import|portable\/export|preflight|comments)$/.test(new URL(entry.name).pathname))
          .map(entry => ({ path: new URL(entry.name).pathname, startTime: entry.startTime, responseEnd: entry.responseEnd }));
        return { markers, frames, longTasks, resources };
      };
    }, round);
    if (round === 107) {
      await page.getByTestId('board-import-submit').click();
      await status.filter({ hasText: /导入完成/ }).waitFor();
      observed = { requests: binary.requests, verified: binary.verified, completionVisible: true };
    } else if (round === 108) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('board-portable-export').click()]);
      await status.filter({ hasText: /stress-board.json/ }).waitFor();
      verified = createHash('sha256').update(fs.readFileSync(await download.path())).digest('hex') === sha256;
      observed = { requests: binary.requests, verified, filename: download.suggestedFilename(), downloads: downloaded.length };
    } else if (round === 109) {
      await page.getByTestId('board-import-submit').click();
      await report.waitFor();
      const firstPaintRows = await report.locator('li').count();
      const last = report.getByTestId('board-import-report-issues-last');
      if (await last.isVisible()) await last.click();
      const lastIssue = report.getByText(/Archive entry #1000 cannot/);
      if (await lastIssue.isVisible()) await lastIssue.scrollIntoViewIfNeeded();
      const itemBounds = await lastIssue.boundingBox();
      const listBounds = await report.getByTestId('board-import-report-issues').boundingBox();
      const lastIssueReachable = !!itemBounds && !!listBounds &&
        Math.min(itemBounds.y + itemBounds.height, listBounds.y + listBounds.height) >
          Math.max(itemBounds.y, listBounds.y);
      const exportButton = report.getByTestId('board-import-report-download');
      const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
      const archived = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
      observed = { requests, firstPaintRows, lastIssueReachable, fullExport: archived.issues.length === 1000 && archived.items.length === 200 };
    } else {
      releaseGate();
      await page.keyboard.type('Review while waiting');
      await comments.getByText(/Loaded authoritative discussion/).waitFor();
      observed = { requests, maxConcurrent, preservedDraft: await draft.inputValue() === 'Review while waiting' };
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const performance = await page.evaluate(() => window.workflowStop());
    if (sample === 1) await page.screenshot({ path: output.replace(/\.json$/, '') + '-' + round + '.png' });
    const { markers, frames, longTasks, resources } = performance;
    const firstInputToFrameMs = markers.firstFrame - markers.start;
    const response = resources.find(entry => entry.path.endsWith('/' + ({ 107: 'portable/import', 108: 'portable/export', 109: 'preflight', 110: 'comments' })[round]));
    const responseEnd = markers.bodyReady ?? response?.responseEnd ?? markers.serverReply;
    const localStart = round === 108 || round === 109 ? responseEnd : markers.start;
    const localEnd = ({ 107: markers.fetchCall ?? response?.startTime,
      108: markers.download, 109: markers.report,
      110: markers.comments,
    })[round];
    const maxFrameGapMs = Math.max(0, ...frames.slice(1).map((time, index) => (
      time >= localStart && frames[index] <= localEnd ? time - frames[index] : 0)));
    const maxLongTaskMs = Math.max(0, ...longTasks.filter(task => task.time <= localEnd && task.time + task.duration >= localStart).map(task => task.duration));
    const timings = {
      firstInputToFrameMs, maxFrameGapMs, maxLongTaskMs,
      localMs: round === 110 ? markers.comments - responseEnd : localEnd - localStart,
      fixtureReplyMs: Number.isFinite(responseEnd) ? responseEnd - markers.start : null,
      interactionToOutcomeMs: ({ 107: markers.completed, 108: markers.download, 109: markers.report, 110: markers.comments })[round] - markers.start,
      responseToOutcomeMs: ({ 107: markers.completed, 108: markers.download, 109: markers.report, 110: markers.comments })[round] - responseEnd,
    };
    const success = ({
      107: observed.requests === 1 && observed.verified && observed.completionVisible,
      108: observed.requests === 1 && observed.verified && observed.downloads === 1,
      109: observed.requests === 1 && observed.firstPaintRows <= 64 && observed.lastIssueReachable && observed.fullExport,
      110: observed.maxConcurrent === 1 && observed.preservedDraft,
    })[round] && !errors.length;
    return { round, sample, success, observed, timings, performance, errors };
  } catch (error) {
    return { round, sample, error: error.message, observed, errors };
  } finally {
    fixtures.delete(`${round}-${sample}`);
    releaseGate();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.close();
  }
}

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-board-performance-'));
  const inputFile = path.join(temporary, 'stress-board.json');
  fs.writeFileSync(inputFile, payload);
  const server = binaryRounds ? await binaryServer() : null;
  const browser = await chromium.launch({ args: ['--disable-background-timer-throttling'] });
  const results = [];
  try {
    for (let sample = 0; sample <= trials; sample++) {
      for (const round of rounds) {
        const receipt = await trial(browser, round, sample, server?.address().port, inputFile);
        if (sample) { results.push(receipt); console.log(JSON.stringify({ ...receipt, performance: receipt.performance?.markers })); }
        else if (receipt.error) console.error(JSON.stringify(receipt));
      }
    }
    const valid = results.every(row => row.performance && Number.isFinite(row.performance.markers.start) && !row.errors.length);
    fs.writeFileSync(output, JSON.stringify({ viewport: [1440, 900], browser: browser.version(), fixtureBytes: payload.length, valid, results }, null, 2) + '\n');
    if (!valid) process.exitCode = 1;
  } finally {
    await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(temporary, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
