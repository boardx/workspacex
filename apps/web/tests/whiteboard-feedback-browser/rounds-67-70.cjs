const { chromium } = require('../../node_modules/playwright-core');
const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');

const boardId = '22222222-2222-4222-8222-222222222222';
const importId = '3ff5f305-719c-4c74-8f73-adc96aa4e779';
const fixtureTime = new Date('2026-11-30T00:00:00Z');
const oldExpires = '2026-11-30T00:01:00Z';
const newExpires = '2026-12-07T00:00:00Z';
const filename = 'Review-board.wbx.json';
const payload = Buffer.from('{"objects":[],"assets":[]}');
const goodHash = createHash('sha256').update(payload).digest('hex');
const reportDetail = 'Unsupported archive entry workshop/notes.rtb';
const trialCount = 5;
const capMs = 1500;
const [origin, output, mode = 'candidate'] = process.argv.slice(2);
if (!origin || !output?.endsWith('.json') || !['baseline', 'candidate'].includes(mode)) {
  throw new Error('Usage: node rounds-67-70.cjs <fixture origin> <output.json> [baseline|candidate]');
}

function thread(status, index) {
  const id = randomUUID();
  return {
    id, boardId, objectId: 'target', worldPosition: null, status, revision: 1,
    resolvedBy: status === 'resolved' ? 'editor' : null,
    resolvedAt: status === 'resolved' ? fixtureTime.toISOString() : null,
    archivedAt: null,
    comments: [{
      id: randomUUID(), threadId: id, boardId, objectId: 'target', worldPosition: null,
      parentCommentId: null, authorId: 'editor', body: `${status}-${index}`, mentions: [],
      createdAt: fixtureTime.toISOString(), deletedAt: null,
    }],
  };
}

async function trial(browser, round, sample) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  const errors = [];
  const downloads = [];
  let posts = 0, executions = 0, exports = 0, writes = 0;
  let observed;
  page.on('pageerror', error => errors.push(error.message));
  page.on('download', download => downloads.push(download));

  try {
    if (round === 68) {
      await page.clock.setFixedTime(fixtureTime);
      await page.addInitScript(() => {
        window.clipboardCopies = [];
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async text => { window.clipboardCopies.push(text); } },
        });
      });
      await page.route(`**/whiteboards/${boardId}/share-links`, route => route.fulfill({
        json: { token: `fixture-${++posts}`, expiresAt: posts === 1 ? oldExpires : newExpires },
      }));
    }
    if (round === 67) {
      await page.route(`**/whiteboards/${boardId}/comments`, route => route.fulfill({
        json: { items: [thread('open', 1), thread('resolved', 1), thread('open', 2), thread('resolved', 2)] },
      }));
      await page.route(`**/whiteboards/${boardId}/comments/commands`, route => {
        writes++;
        return route.fulfill({ status: 500, json: {} });
      });
    }
    if (round === 69) {
      await page.route(`**/whiteboards/${boardId}/imports`, route => route.fulfill({ json: { importId } }));
      await page.route(`**/imports/${importId}/preflight`, route => route.fulfill({ json: {
        importId, executable: false, counts: { discovered: 0, accepted: 0, unsupported: 0, assets: 0 },
        issues: [{ code: 'FILE_SKIPPED', sourceId: null, sourceType: null, detail: reportDetail }], items: [],
        exportFormat: 'workspacex.whiteboard-import-report.v1',
      } }));
      await page.route(`**/imports/${importId}/execute`, route => {
        executions++;
        return route.fulfill({ status: 500, json: {} });
      });
    }
    if (round === 70) {
      await page.route(`**/whiteboards/${boardId}/portable/export`, route => route.fulfill({ json: {
        sizeBytes: payload.length, contentBase64: payload.toString('base64'), mime: 'application/json',
        sha256: ++exports === 1 ? '0'.repeat(64) : goodHash, fileName: filename,
      } }));
    }

    await page.goto(origin + (round === 67 ? '/audit.html' : '/import-shell.html'));
    await page.getByTestId('board-title-menu').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const share = page.getByTestId('board-share-open');
    const copy = page.getByTestId('board-share-copy');
    const panel = page.getByTestId('board-comments-panel');
    const draft = panel.getByRole('textbox', { name: '评论内容' });
    const picker = page.getByTestId('board-import-file');
    if (round === 67) {
      await page.getByTestId('board-comment-indicator-target').click();
      await panel.locator('article').nth(3).waitFor();
      await draft.fill('保留这一段交接草稿');
    } else if (round === 68) {
      await share.click();
      await copy.click();
      await page.waitForFunction(() => window.clipboardCopies.length === 1);
      await page.keyboard.press('Escape');
      await copy.waitFor({ state: 'hidden' });
      await page.clock.setFixedTime(new Date('2026-11-30T00:02:00Z'));
    } else {
      await page.getByTestId('board-title-menu').click();
      await page.getByTestId('board-import-open').click();
      await picker.waitFor();
      if (round === 69) await picker.setInputFiles({
        name: 'workshop.zip', mimeType: 'application/zip', buffer: Buffer.from('preflight archive fixture'),
      });
    }

    await page.evaluate(() => {
      const start = event => {
        if (event.isTrusted && window.taskStart === undefined) window.taskStart = performance.now();
      };
      document.addEventListener('click', start, true);
      document.addEventListener('keydown', start, true);
    });
    let success;
    if (round === 67) {
      await draft.press('Tab');
      const open = panel.getByTestId('board-comment-filter-open');
      const resolved = panel.getByTestId('board-comment-filter-resolved');
      const countBefore = await panel.locator('article').count();
      let openCount = 0, resolvedCount = 0, pressed = false;
      if (await open.isVisible()) {
        await open.click();
        openCount = await panel.locator('article').filter({ hasText: /open-[12]/ }).count();
        const hiddenResolved = await panel.locator('article').filter({ hasText: /resolved-[12]/ }).count() === 0;
        pressed = hiddenResolved && await open.getAttribute('aria-pressed') === 'true';
        await resolved.click();
        resolvedCount = await panel.locator('article').filter({ hasText: /resolved-[12]/ }).count();
        pressed = pressed && await resolved.getAttribute('aria-pressed') === 'true' &&
          await panel.locator('article').filter({ hasText: /open-[12]/ }).count() === 0;
      }
      observed = { countBefore, openCount, resolvedCount, pressed, writes, draft: await draft.inputValue() };
      success = observed.openCount === 2 && observed.resolvedCount === 2 && pressed && !writes &&
        observed.draft === '保留这一段交接草稿';
    } else if (round === 68) {
      await share.click();
      const dialog = page.getByTestId('board-share-dialog');
      await dialog.waitFor();
      const mentionedExpiry = await dialog.getByText('此链接已到期，请生成新链接。').isVisible();
      const oldCopyDisabled = await copy.isDisabled();
      const oldFieldHidden = await dialog.getByRole('textbox').count() === 0;
      await dialog.getByRole('button', { name: '生成并复制新链接' }).click();
      await page.waitForFunction(() => window.clipboardCopies.length === 2);
      const fresh = await page.evaluate(() => window.clipboardCopies[1] !== window.clipboardCopies[0]);
      observed = { mentionedExpiry, oldCopyDisabled, oldFieldHidden, posts, fresh };
      success = mentionedExpiry && oldCopyDisabled && oldFieldHidden && posts === 2 && fresh;
    } else if (round === 69) {
      await page.getByTestId('board-import-submit').click();
      const status = page.getByTestId('board-import-progress');
      await status.filter({ hasText: /当前文件无法导入/ }).waitFor();
      const report = page.getByTestId('board-import-report');
      observed = { detail: await report.getByText(reportDetail, { exact: true }).isVisible(),
        preserved: await picker.evaluate(element => element.files?.[0]?.name === 'workshop.zip'), executions };
      success = observed.detail && observed.preserved && observed.executions === 0;
    } else {
      const exportButton = page.getByTestId('board-portable-export');
      const status = page.getByTestId('board-import-progress');
      await exportButton.click();
      await status.filter({ hasText: /已下载|导出失败/ }).waitFor();
      const integrityAlert = await page.getByRole('alert').filter({ hasText: /校验失败/ }).isVisible();
      // The first custom-protocol click, if issued, has already entered Chromium's download pipeline.
      const firstDownloadCount = downloads.length;
      const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
      await status.filter({ hasText: filename }).waitFor();
      const checksum = createHash('sha256').update(fs.readFileSync(await download.path())).digest('hex');
      observed = { integrityAlert, firstDownloadCount, exports, totalDownloads: downloads.length,
        filename: download.suggestedFilename(), checksumMatches: checksum === goodHash };
      success = integrityAlert && firstDownloadCount === 0 && exports === 2 && downloads.length === 1 &&
        observed.filename === filename && observed.checksumMatches;
    }
    const elapsedMs = await page.evaluate(() => window.taskStart === undefined ? null : Math.round(performance.now() - window.taskStart));
    if (sample === 1) await page.screenshot({ path: output.replace(/\.json$/, '') + '-' + round + '.png' });
    return { round, sample, capMs, elapsedMs, success: success && !errors.length, observed, errors };
  } catch (error) {
    return { round, sample, capMs, success: false, reason: error.message, observed, errors };
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  const rounds = [67, 68, 69, 70];
  const requested = process.env.BOARD_WORKFLOW_ROUND ? [Number(process.env.BOARD_WORKFLOW_ROUND)] : rounds;
  const results = [];
  try {
    for (let sample = 0; sample <= trialCount; sample++) {
      for (const round of requested) {
        const receipt = await trial(browser, round, sample);
        if (sample) {
          results.push(receipt);
          console.log(JSON.stringify(receipt));
        }
      }
    }
    const valid = results.every(row => Number.isFinite(row.elapsedMs) && !row.errors.length);
    const passed = requested.every(round => {
      const samples = results.filter(row => row.round === round && row.success).map(row => row.elapsedMs).sort((a, b) => a - b);
      return samples.length === trialCount && samples[2] <= capMs;
    });
    fs.writeFileSync(output, JSON.stringify({ mode, viewport: [1440, 900], browser: browser.version(), valid, passed, results }, null, 2) + '\n');
    if (!valid || (mode === 'candidate' && !passed)) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
