const { chromium } = require('../../node_modules/playwright-core');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');

const boardId = '22222222-2222-4222-8222-222222222222';
const importId = '3ff5f305-719c-4c74-8f73-adc96aa4e779';
const rounds = [87, 88, 89, 90];
const attempts = 5;
const capMs = 1500;
const [origin, output, mode = 'candidate'] = process.argv.slice(2);
if (!origin || !output?.endsWith('.json') || !['baseline', 'candidate'].includes(mode)) {
  throw new Error('Usage: node rounds-87-90.cjs <origin> <output.json> [baseline|candidate]');
}

const members = ['Grace', 'Lee'].map(displayName => ({ displayName, userId: randomUUID() }));
const old = new Date('2026-11-29T10:00:00.000Z').toISOString();
const threads = ['target', 'second'].map(objectId => {
  const id = randomUUID();
  return { id, boardId, objectId, worldPosition: null, status: 'open', revision: 1,
    resolvedBy: null, resolvedAt: null, archivedAt: null,
    comments: [{ id: randomUUID(), threadId: id, boardId, objectId, worldPosition: null,
      parentCommentId: null, authorId: 'editor', body: `Existing discussion for ${objectId}`,
      mentions: [], createdAt: old, deletedAt: null }] };
});
const rows = ['success', 'success', 'success', 'downgraded', 'failed'].map((outcome, index) => ({
  sourceId: `item-${index + 1}`, sourceType: 'sticky', outcome,
  reasonCode: outcome === 'success' ? null : 'UNSUPPORTED_ITEM', detail: null,
}));
const preflight = {
  importId, counts: { discovered: 5, accepted: 4, unsupported: 1, assets: 0 }, issues: [], items: rows,
  exportFormat: 'workspacex.whiteboard-import-report.v1', executable: true,
};
const finished = { ...preflight, counts: { ...preflight.counts, accepted: 3 },
  items: rows.map(row => row.sourceId === 'item-4' ? { ...row, detail: 'Post-write reconciliation' } : row),
};

async function trial(browser, round, sample) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  const downloads = [];
  let writes = 0, requests = 0;
  let releaseExecution, releaseComment;
  const executionGate = new Promise(resolve => { releaseExecution = resolve; });
  const commentGate = new Promise(resolve => { releaseComment = resolve; });
  page.on('pageerror', error => errors.push(error.message));
  page.on('download', file => downloads.push(file));
  try {
    if (round === 87) {
      await page.route(`**/whiteboards/${boardId}/comments`, route => route.fulfill({ json: { items: threads } }));
      await page.route(`**/whiteboards/${boardId}/mentionable-members`, route => route.fulfill({ json: { items: members } }));
      await page.route(`**/whiteboards/${boardId}/comments/commands`, async route => {
        writes++;
        const command = route.request().postDataJSON();
        await commentGate;
        const thread = { ...threads[0], id: command.threadId, comments: [{
          ...threads[0].comments[0], id: command.commentId, threadId: command.threadId, body: command.body,
          mentions: command.mentions,
        }] };
        return route.fulfill({ json: { operationId: randomUUID(), replayed: false, threads: [thread], events: [] } });
      });
    } else if (round === 88) {
      await page.addInitScript(() => {
        window.copiedMarkdown = [];
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async text => { window.copiedMarkdown.push(text); } },
        });
      });
    } else {
      await page.route(`**/whiteboards/${boardId}/imports`, route => {
        requests++; return route.fulfill({ json: { importId } });
      });
      await page.route(`**/imports/${importId}/preflight`, route => {
        requests++; return route.fulfill({ json: preflight });
      });
      await page.route(`**/imports/${importId}/execute`, async route => {
        requests++;
        if (round === 90) await executionGate;
        return route.fulfill({ json: { status: { importId, stage: 'completed' }, report: finished, epoch: 1, seq: 1, replayed: false } });
      });
    }
    await page.goto(origin + (round === 87 ? '/audit.html?kind=multi' : round === 88 ? '/workflow-source-shell.html' : '/import-shell.html'));
    await page.evaluate(() => document.fonts.ready);

    const comments = page.getByTestId('board-comments-panel');
    const draft = comments.getByRole('textbox', { name: '评论内容' });
    const report = page.getByTestId('board-import-report');
    const status = page.getByTestId('board-import-progress');
    const dialog = page.getByRole('dialog', { name: '导出图形源码' });
    const submit = page.getByTestId('board-import-submit');
    async function openComments(id, waitForEditable = true) {
      const membersResponse = page.waitForResponse(response => response.url().endsWith('/mentionable-members'));
      await page.getByTestId(`board-comment-indicator-${id}`).click();
      await membersResponse;
      if (waitForEditable) await comments.locator('[aria-label="提及成员"]:enabled').waitFor();
    }
    async function closeComments() {
      await comments.getByRole('button', { name: '关闭', exact: true }).click();
      await comments.waitFor({ state: 'hidden' });
    }
    async function mention(name) {
      const input = comments.getByRole('combobox', { name: '提及成员' });
      await input.click();
      await input.fill(name);
      await comments.getByRole('option', { name }).waitFor();
      await input.press('Enter');
      await comments.getByRole('button', { name: `移除提及 ${name}` }).waitFor();
    }
    async function draftMatches(text, name) {
      return (await draft.inputValue()) === text &&
        await comments.getByRole('button', { name: `移除提及 ${name}` }).isVisible() &&
        await comments.getByRole('button', { name: /^移除提及/ }).count() === 1;
    }

    if (round === 87) {
      await openComments('target');
      await draft.fill('First object draft');
      await mention('Grace');
    } else if (round === 88) {
      await page.getByTestId('board-diagram-source-export').click();
      await dialog.waitFor();
    } else {
      await page.getByTestId('board-title-menu').click();
      await page.getByTestId('board-import-open').click();
      await page.getByTestId('board-import-file').setInputFiles({
        name: 'handoff.json', mimeType: 'application/json', buffer: Buffer.from('{"data":[]}'),
      });
      if (round === 89) {
        await submit.click();
        await status.filter({ hasText: /导入完成/ }).waitFor();
      }
    }

    await page.evaluate(() => {
      const start = event => {
        if (event.isTrusted && window.taskStart === undefined) window.taskStart = performance.now();
      };
      document.addEventListener('click', start, true);
      document.addEventListener('keydown', start, true);
    });
    let observed;
    let success;
    if (round === 87) {
      await closeComments();
      await openComments('second');
      const independent = (await draft.inputValue()) === '' && await comments.getByRole('button', { name: /^移除提及/ }).count() === 0;
      await draft.fill('Second object draft');
      await mention('Lee');
      await closeComments();
      await openComments('target');
      const keepsFirst = await draftMatches('First object draft', 'Grace');
      await closeComments();
      await openComments('second');
      const keepsSecond = await draftMatches('Second object draft', 'Lee');
      observed = { independent, keepsFirst, keepsSecond, writes };
      success = independent && keepsFirst && keepsSecond && writes === 0;
    } else if (round === 88) {
      const selector = dialog.getByRole('combobox', { name: '源图形' });
      await selector.press('t');
      const chosen = await selector.inputValue();
      const preview = await dialog.getByTestId('board-diagram-source').inputValue();
      const button = dialog.getByTestId('board-diagram-copy');
      if (await button.isVisible()) await button.click();
      const copied = await page.evaluate(() => window.copiedMarkdown);
      const statusUpdated = await dialog.getByRole('status').filter({ hasText: 'Markdown 源码已复制' }).isVisible();
      observed = { chosen, pickedSecond: preview.includes('Second handoff'),
        clipboardMatches: copied.length === 1 && copied[0] === preview && preview.startsWith('```mermaid\n'),
        statusUpdated, downloads: downloads.length };
      success = chosen === 'two' && observed.pickedSecond && observed.clipboardMatches && statusUpdated && !downloads.length;
    } else if (round === 89) {
      const toggle = report.getByTestId('board-import-report-attention');
      const table = report.getByTestId('board-import-report-rows');
      const initialRequests = requests;
      // Start from the report with a real keyboard navigation input on both versions.
      await page.keyboard.press('Tab');
      const allBefore = await report.locator('li').count();
      let issues = [], pressed = false, allAfter = 0;
      if (await toggle.isVisible()) {
        await toggle.click();
        pressed = await toggle.getAttribute('aria-pressed') === 'true' && (await toggle.innerText()).includes('(2)');
        issues = await table.locator('li').allTextContents();
        await toggle.click();
        allAfter = await table.locator('li').count();
      }
      observed = { allBefore, issueCount: issues.length, pressed, allAfter, newRequests: requests - initialRequests };
      success = allBefore === 5 && issues.length === 2 && issues.some(item => item.includes('downgraded')) &&
        issues.some(item => item.includes('failed')) && pressed && allAfter === 5 && requests === initialRequests;
    } else {
      await submit.click();
      const exportReport = report.getByTestId('board-import-report-download');
      await exportReport.waitFor();
      const preflightNamed = await report.getByText('预检报告', { exact: true }).isVisible();
      const [first] = await Promise.all([page.waitForEvent('download'), exportReport.click()]);
      releaseExecution();
      await status.filter({ hasText: /导入完成/ }).waitFor();
      const resultNamed = await report.getByText('导入结果', { exact: true }).isVisible();
      const [second] = await Promise.all([page.waitForEvent('download'), exportReport.click()]);
      const validPreflight = JSON.stringify(JSON.parse(fs.readFileSync(await first.path(), 'utf8'))) === JSON.stringify(preflight);
      const validResult = JSON.stringify(JSON.parse(fs.readFileSync(await second.path(), 'utf8'))) === JSON.stringify(finished);
      const previous = report.getByTestId('board-import-preflight-download');
      let priorPreflightPreserved = false;
      if (await previous.isVisible()) {
        const [third] = await Promise.all([page.waitForEvent('download'), previous.click()]);
        priorPreflightPreserved = third.suggestedFilename() === first.suggestedFilename() &&
          JSON.stringify(JSON.parse(fs.readFileSync(await third.path(), 'utf8'))) === JSON.stringify(preflight);
      }
      observed = { preflightNamed, resultNamed, firstName: first.suggestedFilename(), secondName: second.suggestedFilename(),
        validPreflight, validResult, priorPreflightPreserved, downloads: downloads.length };
      success = preflightNamed && resultNamed && observed.firstName.endsWith('-preflight.json') &&
        observed.secondName.endsWith('-result.json') && validPreflight && validResult && priorPreflightPreserved && downloads.length === 3;
    }
    const elapsedMs = await page.evaluate(() => window.taskStart === undefined ? null : Math.round(performance.now() - window.taskStart));
    if (sample === 1) await page.screenshot({ path: output.replace(/\.json$/, '') + '-' + round + '.png' });
    if (round === 87) {
      await closeComments();
      await openComments('target');
      await draft.fill('First object draft');
      if (!await comments.getByRole('button', { name: '移除提及 Grace' }).isVisible()) await mention('Grace');
      const request = page.waitForRequest(request => request.url().endsWith('/comments/commands'));
      await comments.getByRole('button', { name: '发布评论' }).click();
      await request;
      await draft.fill('New text added while first comment is pending');
      await closeComments();
      await openComments('second', false);
      releaseComment();
      await page.getByText(/评论已由服务器持久化并确认/).waitFor();
      const secondUnaffected = await draftMatches('Second object draft', 'Lee');
      await closeComments();
      await openComments('target');
      const editedFirstKeepsMention = await draftMatches('New text added while first comment is pending', 'Grace');
      observed.pendingWriteCheck = { secondUnaffected, editedFirstKeepsMention, commands: writes };
      success = success && secondUnaffected && editedFirstKeepsMention && writes === 1;
    }
    return { round, sample, capMs, success: success && !errors.length, elapsedMs, observed, errors };
  } catch (error) {
    return { round, sample, capMs, success: false, reason: error.message, errors };
  } finally {
    releaseExecution();
    releaseComment();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  try {
    for (let sample = 0; sample <= attempts; sample++) {
      for (const round of rounds) {
        const receipt = await trial(browser, round, sample);
        if (sample) { results.push(receipt); console.log(JSON.stringify(receipt)); }
      }
    }
    const valid = results.every(row => Number.isFinite(row.elapsedMs) && !row.errors.length);
    const passed = rounds.every(round => {
      const success = results.filter(row => row.round === round && row.success).map(row => row.elapsedMs).sort((a, b) => a - b);
      return success.length === attempts && success[2] <= capMs;
    });
    fs.writeFileSync(output, JSON.stringify({ mode, viewport: [1440, 900], browser: browser.version(), valid, passed, results }, null, 2) + '\n');
    if (!valid || (mode === 'candidate' && !passed)) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
