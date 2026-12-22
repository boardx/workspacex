import { expect, test } from '@playwright/test';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {chatPublicShareThreadId} from './chat-public-share-fixture';
import {boardLogin} from './board-acceptance-support';
import {setShellLocale} from './shell-locale';
import { LOCALE_COOKIE } from '../lib/i18n/locale';
import {captureBoardLogin} from './support/board-login-capture.mjs';
// Browser rendering coverage with a deterministic API response. API persistence/revocation
// must be verified separately against the real database; this spec makes no such claim.
const token = 't'.repeat(43);
const answer = [
  '先看三张画布。',
  '```persona\n姓名: 小林\n## 用户描述\n- 实习求职者\n## 目标和需求\n- 整理个人作品集\n```',
  '```canvas\n模板: jtbd\n执行者: 学生\n## 情境触发\n- 校园招聘\n## 核心任务\n- 挑选代表作品\n```',
  '```canvas\n模板: maau\nMAAU 名称: 作品归档\n## 意图\n- 按主题整理作品\n## 闭环验证\n- 逐项核对来源\n```',
  '最后是代码示例。',
  '```typescript\nconst veryLongLine = "' + 'example'.repeat(80) + '";\n```',
  '<script>window.pwned=true</script>\n[恶意链接](javascript:alert(1))',
].join('\n\n');
const snapshot = { title: '朋友分享的对话', messages: [
  { authorKind: 'human', text: '## 问题\n请解释这段代码。', createdAt: '2026-10-13T00:00:00Z', attachments: [] },
  { authorKind: 'agent', text: answer, createdAt: '2026-10-13T00:00:01Z', attachments: [{ filename: '示例.png', mime: 'image/png', bytes: 68, imageData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1cAAAAASUVORK5CYII=' }] },
] };

// A mounted shell or a uniformly filled canvas alone does not prove that a template painted.
function hasPaintedContent(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) return false;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const colors = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    colors.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
    if (colors.size >= 3) return true;
  }
  return false;
}

for (const width of [375, 1440]) {
  test(`anonymous snapshot: read-only canvases, image, code and no page overflow at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const unexpectedRequests: string[] = [];
    await page.route(url => !url.pathname.startsWith('/_next/'), async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/chat/shares/' + token)) {
        expect(request.method()).toBe('GET');
        expect(request.headers()).not.toHaveProperty('authorization');
        return route.fulfill({ json: { snapshot, createdAt: '2026-10-13T00:00:02Z' } });
      }
      if (['fetch', 'xhr'].includes(request.resourceType()) || /^\/(api|chat)\//.test(path)) {
        unexpectedRequests.push(request.method() + ' ' + path);
        return route.abort();
      }
      return route.continue();
    });
    await page.goto('/share/chat/' + token);
    await expect(page.getByRole('heading', { name: snapshot.title })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('无需账号即可查看', { exact: false })).toBeVisible();
    await expect(page.getByText('先看三张画布。')).toBeVisible();
    await expect(page.getByText('最后是代码示例。')).toBeVisible();
    const cards = page.getByTestId('shared-chat-canvas');
    const keys = ['persona', 'jtbd', 'maau'];
    await expect(cards).toHaveCount(keys.length, { timeout: 60_000 });
    for (const [index, key] of keys.entries()) {
      const card = cards.nth(index);
      await card.scrollIntoViewIfNeeded();
      await expect(card).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
      await expect(card).toHaveAttribute('data-template-key', key);
      const canvas = card.locator('canvas').first();
      await expect(canvas).toBeVisible();
      await expect.poll(() => canvas.evaluate(hasPaintedContent)).toBe(true);
      const zoom = card.getByTestId('shared-canvas-zoom');
      await expect(zoom).toHaveAttribute('aria-pressed', 'false');
      await zoom.click();
      await expect(zoom).toHaveAttribute('aria-pressed', 'true');
      await expect(card.locator('textarea, [contenteditable="true"]')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await zoom.click();
      await expect(zoom).toHaveAttribute('aria-pressed', 'false');
    }
    await expect(page.getByTestId(/^(chat-canvas-(maximize|modal|save|tool-.*)|chat-diagram-insert-board)$/)).toHaveCount(0);
    const code = page.getByTestId('chat-code-fence');
    await expect(code).toHaveCount(1);
    await expect(code).toHaveAttribute('data-lang', 'typescript');
    await expect(code.locator('pre')).toContainText('const veryLongLine');
    await expect(code.getByTestId('chat-code-fence-copy')).toBeVisible();
    await code.getByTestId('chat-code-fence-toggle').click();
    await expect(code.locator('pre')).toHaveCount(0);
    await code.getByTestId('chat-code-fence-toggle').click();
    await expect(page.locator('[data-testid="shared-chat-message"] pre')).toBeVisible();
    const image = page.getByRole('img', { name: '示例.png' });
    await image.scrollIntoViewIfNeeded();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.evaluate(() => (window as typeof window & { pwned?: boolean }).pwned)).toBeUndefined();
    expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
    expect(unexpectedRequests).toEqual([]);
    await page.screenshot({ path: `test-results/chat-public-share-${width}.png`, fullPage: true });
  });
}
test('revoked or nonexistent anonymous link gives an actionable error', async ({ page }) => {
  await page.route('**/chat/shares/' + token, route => route.fulfill({ status: 404, json: { message: 'not found' } }));
  await page.goto('/share/chat/' + token);
  await expect(page.getByTestId('public-chat-share').getByRole('alert')).toHaveText('分享链接已失效或不存在。重试');
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible();
});

test('real owner publishes, anonymous friends read on phone/desktop, then owner revokes', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const explicitFixture=Boolean(process.env.CHAT_SHARE_E2E_PASSWORD);
  const login=await captureBoardLogin(page,()=>boardLogin(page,process.env.CHAT_SHARE_E2E_EMAIL??F.email,process.env.CHAT_SHARE_E2E_PASSWORD??F.password));
  expect(login.posts,'CHAT_SHARE_LOGIN_SINGLE_POST').toBe(1);
  expect(login.status,'CHAT_SHARE_LOGIN_HTTP_OK').toBe(200);
  expect(login.jsonParsed,'CHAT_SHARE_LOGIN_JSON').toBe(true);
  if(!explicitFixture){
    expect(login.body!==null&&typeof login.body==='object'&&'userId' in login.body&&login.body.userId===F.userId,'CHAT_SHARE_OWNER_ACTOR').toBe(true);
  }
  expect(typeof login.token==='string'&&login.token.length>0,'CHAT_SHARE_REAL_SESSION').toBe(true);
  const localeTab = await page.context().newPage();
  await localeTab.goto('/rec');
  await setShellLocale(localeTab, 'en');
  await page.goto('/chat/' + (process.env.CHAT_SHARE_E2E_THREAD??chatPublicShareThreadId(F.userId)));
  let sharePosts = 0;
  page.on('request', r => { if (r.method() === 'POST' && /\/shares(?:\?|$)/.test(r.url())) sharePosts++; });
  await page.getByTestId('chat-share-open').click();
  await expect(page.getByRole('heading', { name: 'Share conversation' })).toBeVisible();
  await expect(page.getByTestId('chat-share-preview').getByTestId('shared-chat-messages')).toBeVisible();
  await setShellLocale(localeTab, 'zh-CN');
  await expect(page.getByRole('heading', { name: '分享对话' })).toBeVisible();
  await setShellLocale(localeTab, 'en');
  await expect(page.getByRole('heading', { name: 'Share conversation' })).toBeVisible();
  expect(sharePosts).toBe(0);
  await page.getByTestId('chat-share-create').click();
  const link = await page.getByTestId('chat-share-url').inputValue();
  expect(link).toContain('/share/chat/');
  const linkHandle = await page.getByTestId('chat-share-url').elementHandle();
  await setShellLocale(localeTab, 'zh-CN');
  await expect(page.getByRole('heading', { name: '分享对话' })).toBeVisible();
  await setShellLocale(localeTab, 'en');
  await expect(page.getByRole('heading', { name: 'Share conversation' })).toBeVisible();
  expect(await page.getByTestId('chat-share-url').evaluate((node, previous) => node === previous, linkHandle)).toBe(true);
  await expect(page.getByTestId('chat-share-url')).toHaveValue(link);
  expect(sharePosts).toBe(1);
  await page.bringToFront();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTestId('chat-share-copy').click();
  await expect(page.getByTestId('chat-share-copy')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  for (const width of [375, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.addCookies([{ name: LOCALE_COOKIE, value: 'en', url: link }]);
    const reader = await context.newPage();
    let reads = 0;
    reader.on('request', request => { if (request.url().includes('/chat/shares/')) reads++; });
    const bearerLeaks: string[] = [];
    reader.on('request', request => { if (request.url().includes('/chat/shares/') && request.headers()['authorization']) bearerLeaks.push(request.url()); });
    await reader.goto(link);
    await expect(reader.getByRole('heading', { name: '与朋友分享的对话' })).toBeVisible();
    await expect(reader.getByTestId('shared-chat-messages')).toBeVisible();
    await expect(reader).toHaveTitle('Shared conversation');
    await expect(reader.getByText('Read-only snapshot · No account needed')).toBeVisible();
    const rawMessages = await reader.getByTestId('shared-chat-message').allTextContents();
    await reader.getByTestId('language-switcher').selectOption('zh-CN');
    await expect(reader.getByText('只读快照 · 无需账号即可查看')).toBeVisible();
    await expect(reader).toHaveTitle('共享对话');
    await reader.getByTestId('language-switcher').selectOption('en');
    await expect(reader.getByText('Read-only snapshot · No account needed')).toBeVisible();
    expect(await reader.getByTestId('shared-chat-message').allTextContents()).toEqual(rawMessages);
    expect(reads).toBe(1);
    await reader.reload();
    await expect(reader.getByText('Read-only snapshot · No account needed')).toBeVisible();
    await expect(reader).toHaveTitle('Shared conversation');
    const image = reader.getByRole('img').first();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(reader.locator('[data-testid="shared-chat-message"] pre').first()).toBeVisible();
    await expect(reader.getByTestId('chat-code-fence-copy').first()).toHaveText('Copy');
    await expect(reader.getByTestId('chat-code-fence-toggle').first()).toHaveText('Hide code');
    await expect(reader.getByTestId('chat-code-fence').first()).toContainText('2 lines');
    expect(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await reader.evaluate(() => localStorage.getItem('wsx.sessionToken'))).toBeNull();
    expect(bearerLeaks).toEqual([]);
    expect(await reader.evaluate(()=>(window as typeof window & {shareXss?:boolean}).shareXss)).toBeUndefined();
    expect(await reader.locator('a[href^="javascript:"]').count()).toBe(0);
    await reader.screenshot({ path: `test-results/chat-public-share-real-${width}.png`, fullPage: true });
    await context.close();
  }
  await page.getByTestId('chat-share-revoke').first().click();
  await expect(page.getByTestId('chat-share-url')).toHaveCount(0);
  const revoked = await browser.newContext();
  const reader = await revoked.newPage();
  const response = reader.waitForResponse(r => r.url().includes('/chat/shares/'));
  await reader.goto(link);
  expect((await response).status()).toBe(404);
  await expect(reader.getByTestId('public-chat-share').getByRole('alert')).toContainText('分享链接已失效或不存在');
  await reader.getByTestId('language-switcher').selectOption('en');
  await expect(reader.getByTestId('public-chat-share').getByRole('alert')).toContainText('expired or does not exist');
  await expect(reader.getByRole('button', { name: 'Retry' })).toBeVisible();
  await revoked.close();
  await localeTab.close();
});
