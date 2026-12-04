import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { FULLSTACK_E2E } from './fullstack-smoke-fixture';
import { runtimeFixture } from '../tests/guided-runtime-fixture';
import { execFileSync } from 'node:child_process';

// Resolve API-only fixtures at test runtime so Next's web typecheck stays in the web project.
const requireApi = createRequire(resolve(process.cwd(), '../api/package.json'));
interface SeedClient { query(sql: string, parameters: readonly unknown[]): Promise<unknown> }
const evidenceUrl = 'https://example.org/evidence/grid-investment?region=asia';
const paragraphs = Array.from({ length: 180 }, (_, index) =>
  `样本记录${index + 1}：储能站的采购周期与电网需求同步核验。Field research confirms the portfolio assumptions.`);
const endMarker = '终稿索引 FINAL-CJK-180';
const title = '储能项目与电网调度研究';

test('large Deep Research report recovers lost submission and interrupted download', async ({ page }) => {
  test.setTimeout(180_000);
  const config = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    "import {appConfig} from '../api/src/infrastructure/db/pg-config.ts'; process.stdout.write(JSON.stringify(appConfig()));"], { encoding: 'utf8' }));
  if (!process.env.WORKSPACEX_ISOLATION_ID || !config.database.startsWith('wsx_')) throw new Error('isolated fullstack database required');
  await page.goto('/login');
  await page.getByTestId('login-email').fill(FULLSTACK_E2E.guidedResearchEmail);
  await page.getByTestId('login-password').fill(FULLSTACK_E2E.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/home$/u);
  const token = await page.evaluate(() => localStorage.getItem('wsx.sessionToken'));
  const headers = { authorization: `Bearer ${token}` };
  const state = runtimeFixture('report');
  const created = await page.request.post('/__fullstack_api/research/guided-sessions', {
    headers, data: { title, brief: state.brief, idempotencyKey: randomUUID() },
  });
  expect(created.ok()).toBe(true);
  const { sessionId } = await created.json() as { sessionId: string };
  const report = { ...state.report!, title, sections: [{ sectionId: 'o1', sourceIds: ['source1'],
    body: [...paragraphs, `[证据索引](${evidenceUrl})`, endMarker].join('\n\n') }] };
  const { PgDatabase } = requireApi('./src/infrastructure/db/pg-database.ts');
  const { AnydocAttachmentToMarkdown } = requireApi('./src/infrastructure/chat/anydoc-attachment-to-markdown.ts');
  const db = new PgDatabase(config);
  try {
    await db.withTenant(FULLSTACK_E2E.orgId, (client: SeedClient) => client.query(
      'INSERT INTO guided_research_runtime (org_id,session_id,state) VALUES ($1,$2,$3::jsonb) ON CONFLICT(org_id,session_id) DO UPDATE SET state=EXCLUDED.state',
      [FULLSTACK_E2E.orgId, sessionId, JSON.stringify({ ...state, sessionId, report, completed: true })]));
  } finally { await db.close(); }

  await page.goto(`/research/${sessionId}/report`);
  await expect(page.getByTestId('research-report')).toContainText(endMarker);
  const controls = page.getByTestId('report-file-actions');
  for (const [format, label] of [['pdf', 'PDF'], ['docx', 'Word']] as const) {
    let firstJobId: string | undefined;
    const posts: string[] = [];
    await page.route('**/report-files', async route => {
      const res = await route.fetch();
      expect(res.ok()).toBe(true);
      const job = await res.json();
      expect(job).toMatchObject({ format, source: { kind: 'research', id: sessionId } });
      posts.push(job.id);
      if (!firstJobId) {
        firstJobId = job.id;
        await route.abort('connectionreset');
      } else await route.fulfill({ response: res });
    });
    await controls.getByRole('button', { name: `生成 ${label}`, exact: true }).click();
    const retry = controls.getByRole('button', { name: `确认 ${label} 任务`, exact: true });
    await expect(retry).toBeEnabled();
    expect(firstJobId).toBeTruthy();
    const downloadPath = `**/report-files/${firstJobId}/download`;
    let downloadAttempts = 0;
    await page.route(downloadPath, async route => {
      downloadAttempts++;
      if (downloadAttempts === 1) await route.abort('connectionreset');
      else await route.continue();
    });
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), retry.click()]);
    expect(downloadAttempts).toBeGreaterThanOrEqual(2);
    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toMatch(new RegExp('\\.' + format + '$'));
    expect(posts).toEqual([firstJobId, firstJobId]);
    const bytes = await readFile((await download.path())!);
    const extraction = await new AnydocAttachmentToMarkdown().convert(bytes, format);
    if (!extraction.ok) throw new Error(`Unreadable recovered ${format}: ${extraction.code}`);
    const compact = extraction.markdown.replace(/\s/g, '');
    for (const text of [title, paragraphs[0]!, paragraphs[90]!, paragraphs[179]!, endMarker, evidenceUrl]) {
      expect(compact).toContain(text.replace(/\s/g, ''));
    }
    if (format === 'pdf') {
      const { PDFDocument } = requireApi('pdf-lib');
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(2);
    }
    await page.unroute('**/report-files');
  }
});
