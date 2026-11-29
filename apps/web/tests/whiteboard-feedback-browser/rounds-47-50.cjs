const { chromium } = require('../../node_modules/playwright-core');
const fs = require('node:fs');
const id = '22222222-2222-4222-8222-222222222222';
const fileName = 'Workshop-copy.wbx.json';
const caps = { 47: 2000, 48: 1500, 49: 1500, 50: 1500 };
const attempts = 5;
const [origin, output, mode = 'candidate'] = process.argv.slice(2);
if (!origin || !output?.endsWith('.json') || !['baseline', 'candidate'].includes(mode)) {
  throw new Error('Usage: node rounds-47-50.cjs <fixture origin> <output.json> [baseline|candidate]');
}
const payload = Buffer.from('{"objects":[],"assets":[]}');

async function runTrial(browser, round, sample) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const error = [];
  const receipts = [];
  let links = 0;
  let success = false;
  let reason = '';
  let observed;
  try {
    page.setDefaultTimeout(10000);
    page.on('pageerror', err => error.push(err.message));
    await page.addInitScript(({ failClipboard }) => {
      window.auditClipboard = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async text => {
          if (failClipboard) throw new DOMException('Denied', 'NotAllowedError');
          window.auditClipboard.push(text);
        } },
        configurable: true,
      });
    }, { failClipboard: round === 48 });
    await page.route('**/whiteboards/' + id + '/share-links', route => route.fulfill({
      json: { token: 'fixture-' + (++links), expiresAt: '2099-01-01T00:00:00Z' },
    }));
    await page.route('**/whiteboards/' + id + '/portable/export', route => route.fulfill({
      json: { fileName, mime: 'application/json', contentBase64: payload.toString('base64'),
        sha256: require('node:crypto').createHash('sha256').update(payload).digest('hex'), sizeBytes: payload.length },
    }));
    await page.goto(origin + '/import-shell.html');
    await page.getByTestId('board-title-menu').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const share = page.getByTestId('board-share-open');
    const copy = page.getByTestId('board-share-copy');
    if (round < 49) await share.click();
    else {
      await page.getByTestId('board-title-menu').click();
      await page.getByTestId('board-import-open').click();
      await page.getByTestId('board-import-panel').waitFor();
    }
    if (round === 47) {
      await copy.click();
      await page.waitForFunction(() => window.auditClipboard.length === 1);
      await page.keyboard.press('Escape');
      await copy.waitFor({ state: 'hidden' });
    }
    // The clock lives in Chromium. Setup, inter-process queue before the first event,
    // screenshot and report generation are outside it.
    await page.evaluate(() => {
      function start(event) {
        if (event.isTrusted && window.auditStarted === undefined) window.auditStarted = performance.now();
      }
      document.addEventListener('click', start, true);
      document.addEventListener('change', start, true);
      document.addEventListener('keydown', start, true);
    });
    if (round === 47) {
      await share.click();
      await copy.click();
      await page.waitForFunction(() => window.auditClipboard.length === 2);
      const equal = await page.evaluate(() => window.auditClipboard[0] === window.auditClipboard[1]);
      observed = { links, sameUrl: equal };
      success = links === 1 && equal;
    } else if (round === 48) {
      await copy.click();
      await page.getByRole('alert').waitFor();
      observed = await page.evaluate(() => {
        const url = document.querySelector('[data-testid="board-share-dialog"] input[readonly]');
        return { focused: document.activeElement === url, selected: url?.selectionStart === 0 && url?.selectionEnd === url?.value.length };
      });
      success = observed.focused && observed.selected;
    } else if (round === 49) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('board-portable-export').click()]);
      const status = page.getByTestId('board-import-progress');
      const terminal = await status.innerText();
      observed = {
        downloadFilename: download.suggestedFilename(), visibleFilename: terminal.includes(fileName),
        bytesMatch: Buffer.from(fs.readFileSync(await download.path())).equals(payload),
      };
      success = observed.downloadFilename === fileName && observed.visibleFilename && observed.bytesMatch;
    } else {
      const source = page.getByTestId('board-import-source');
      const input = page.getByTestId('board-import-file');
      for (const keys of [['m'], ['Tab', 'Shift+Tab', 'w'], ['Tab', 'Shift+Tab', 'm']]) {
        for (const key of keys) await source.press(key);
        const selected = await source.inputValue();
        receipts.push(await input.evaluate((element, selectedSource) => {
          const description = (element.getAttribute('aria-describedby') || '').split(/\s+/)
            .map(id => id && document.getElementById(id)?.textContent).filter(Boolean).join(' ');
          return { source: selectedSource, description, accept: element.getAttribute('accept') };
        }, selected));
      }
      observed = { receipts };
      if (receipts.map(receipt => receipt.source).join(',') !== 'mural,workspacex,miro') {
        throw new Error('Native source selector did not commit the three expected values');
      }
      success = /Mural REST/.test(receipts[0].description) && !/Miro REST/.test(receipts[0].description) &&
        /可移植包/.test(receipts[1].description) && !/REST/.test(receipts[1].description) &&
        /Miro REST/.test(receipts[2].description) && !/Mural REST/.test(receipts[2].description) &&
        receipts[1].accept === '.json';
    }
    if (!success) reason = 'Observed endpoint did not meet preregistered outcome';
    const elapsedMs = await page.evaluate(() => window.auditStarted === undefined
      ? null : Math.round(performance.now() - window.auditStarted));
    if (elapsedMs === null) throw new Error('No trusted input event recorded');
    if (sample === 1) await page.screenshot({ path: output.replace(/\.json$/, '') + '-' + round + '.png' });
    return { round, sample, elapsedMs, success: success && error.length === 0, capMs: caps[round], observed, reason, error };
  } catch (fault) {
    return { round, sample, success: false, reason: fault.message, error, observed };
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch();
  const results = [];
  try {
    for (let sample = 0; sample <= attempts; sample++) {
      for (const round of [47, 48, 49, 50]) {
        const receipt = await runTrial(browser, round, sample);
        if (sample) {
          results.push(receipt);
          console.log(JSON.stringify(receipt));
        }
      }
    }
    const valid = results.every(receipt => Number.isFinite(receipt.elapsedMs) && !receipt.error.length);
    const passed = Object.entries(caps).every(([round, capMs]) => {
      const samples = results.filter(receipt => receipt.round === Number(round) && receipt.success)
        .map(receipt => receipt.elapsedMs).sort((a, b) => a - b);
      return samples.length === attempts && samples[Math.floor(samples.length / 2)] <= capMs;
    });
    fs.writeFileSync(output, JSON.stringify({ mode, viewport: [1440, 900], browser: browser.version(), valid, passed, results }, null, 2) + '\n');
    if (!valid || (mode === 'candidate' && !passed)) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(fault => { console.error(fault); process.exitCode = 1; });
