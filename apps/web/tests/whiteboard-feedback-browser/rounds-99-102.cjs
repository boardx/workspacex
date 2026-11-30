const { chromium } = require('../../node_modules/playwright-core');
const { writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const url = process.env.BOARD_TEST_URL || 'http://127.0.0.1:33755';
const out = process.env.BOARD_TEST_OUT || join(tmpdir(), 'board-rounds-99-102.json');
const images = process.env.BOARD_SCREEN_DIR;
const before = process.env.BOARD_TEST_BASELINE === '1';
const attempts = Number(process.env.BOARD_TEST_COUNT || 5);
const rounds = process.env.BOARD_TEST_ROUNDS?.split(',').map(Number) || [99, 100, 101, 102];
const width = Number(process.env.BOARD_TEST_WIDTH || 1440);
const height = width < 500 ? 844 : 900;
const gates = {
  99: facts => facts.sendMs <= 16.7 && facts.peerMs <= 55 && facts.afterAckSendMs <= 16.7
    && !facts.escapedBeforeAck && facts.latestBurstDelivered && (facts.shortestGateMs ?? Infinity) >= 49
    && facts.durablePendingAfterAck === 0,
  100: facts => facts.firstAppliedMs <= 16.7 && facts.visibleNotifications === 2 && facts.receivedFrames === 11 && facts.latestCursor === 41,
  101: facts => facts.jsonDecodes === 40 && facts.applyP95Ms <= 16.7 && facts.appliedSeq === 40 && facts.objects === 40 && facts.expectedText,
  102: facts => facts.publishedSamples === 20 && facts.maximumFramePublications === 1 && facts.inputCpuP95Ms <= 16.7
    && facts.latestSampleCorrect && facts.leaveOnlyClears,
};

async function main() {
  if (images) mkdirSync(images, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  const results = [];
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  try {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const navigationErrors = pageErrors.length;
      await page.goto(url + '/rounds-99-102.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.getByTestId('board-tool-select').waitFor({ timeout: 12000 });
      if (pageErrors.length !== navigationErrors) throw Error(pageErrors.slice(navigationErrors).join('; '));
      for (const round of rounds) {
        const errorStart = pageErrors.length;
        const facts = await page.evaluate(number => window.boardPerformanceScenarios[number](), round);
        const errors = pageErrors.slice(errorStart);
        const success = !errors.length && gates[round](facts);
        results.push({ round, attempt, success, ...facts, pageErrors: errors });
        if (attempt === 1 && images) await page.screenshot({ path: join(images, `R${round}.png`) });
        writeFileSync(out, JSON.stringify({ device: process.platform, chromium: browser.version(), viewport: [width, height], results }, null, 2));
      }
    }
  } finally { await browser.close(); }
  process.exitCode = results.some(row => row.pageErrors.length || (!before && !row.success)) ? 1 : 0;
  console.log(`${results.filter(row => row.success).length}/${results.length} complete; ${out}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
