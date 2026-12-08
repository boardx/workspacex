import { test, expect, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { FULLSTACK_E2E as F } from './fullstack-smoke-fixture';
import { boardLogin, createAcceptanceBoard, operate, object, openBoard, boardHead, boardApi, apiOrigin, objectPoint } from './board-acceptance-support';
import { expectBoardSynced } from './support/board-sync-status';
import { deleteOwnedConnectorFixture } from './support/connector-acceptance-fixture';

test.describe.configure({ timeout: 180_000 });
async function pixels(page: Page, id: string) {
  const image = page.getByTestId(`board-thumbnail-${id}`).locator('img');
  await expect(image).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  return image.evaluate((element: HTMLImageElement) => {
    const canvas = document.createElement('canvas'); canvas.width = element.naturalWidth; canvas.height = element.naturalHeight;
    const ctx = canvas.getContext('2d')!; ctx.drawImage(element, 0, 0);
    const bytes = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let colored = 0, yellow = 0, magenta = 0, left = canvas.width, right = -1, top = canvas.height, bottom = -1; const points: number[] = [];
    for (let offset = 0; offset < bytes.length; offset += 4) {
      const r = bytes[offset]!, g = bytes[offset + 1]!, b = bytes[offset + 2]!;
      if (r < 240 || g < 240 || b < 240) { colored++; const pixel = offset / 4, x = pixel % canvas.width, y = Math.floor(pixel / canvas.width); left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
      if (r > 210 && g > 140 && g < 235 && b < 170) yellow++;
      if (r > 220 && b > 220 && g < 40) magenta++;
      if (offset % 128 === 0) points.push(r, g, b);
    }
    return { width: canvas.width, height: canvas.height, colored, yellow, magenta, left, right, top, bottom, digestBytes: points };
  });
}

test('Board library loads generated thumbnails, updates after ACK, and rejects unauthorized cached pixels', async ({ page, request, browser }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  let logins = 0;
  page.on('request', req => { if (req.method() === 'POST' && /\/auth\/login(?:\?|$)/.test(req.url())) logins++; });
  const token = await boardLogin(page), name = `Thumbnail acceptance ${randomUUID()}`;
  const populated = await createAcceptanceBoard(request, token, name), emptyName = `${name} empty`;
  const empty = await createAcceptanceBoard(request, token, emptyName), failures: unknown[] = [];
  const scrollFixtures: Array<[string, string]> = [];
  const personalized = page.getByTestId(`board-thumbnail-${populated}`);
  let headReads = 0, snapshotSockets = 0, thumbnailReads = 0;
  page.on('request', req => {
    if (req.method() !== 'GET') return;
    const path = new URL(req.url()).pathname;
    if (path.endsWith(`/v1/whiteboards/${populated}/head`)) headReads++;
    if (path.endsWith(`/whiteboards/${populated}/thumbnail`)) thumbnailReads++;
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname.endsWith(`/whiteboards/${populated}/sync`)) snapshotSockets++;
  });
  try {
    for (let index = 0; index < 12; index++) {
      const label = `${name} scroll fixture ${index}`;
      scrollFixtures.push([await createAcceptanceBoard(request, token, label), label]);
    }
    await boardApi(request, token, 'PATCH', `/whiteboards/${empty}`, { name: emptyName });
    await operate(request, token, populated, [
      { type: 'create', object: object('thumb-sticky', 'sticky', 0, 0, 'LEFT THUMBNAIL', 200, 160) },
      { type: 'create', object: object('thumb-text', 'text', 800, 400, 'RIGHT EDGE CONTENT', 220, 120) },
      { type: 'create', object: { ...object('thumb-edge', 'connector', 200, 80, '', 600, 380), connector: { from: 'thumb-sticky', to: 'thumb-text', fromAnchor: 'right', toAnchor: 'left', type: 'straight', endStyle: 'arrow' } } },
    ]);
    await openBoard(page, populated, 3);
    // Actual upload creates a durable authorized image; no public image URL or invented metadata.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 120; canvas.height = 80;
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#FF00FF'; ctx.fillRect(0, 0, 120, 80);
      return canvas.toDataURL('image/png').split(',')[1]!;
    });
    await page.getByTestId('board-add-image').click();
    await page.getByTestId('board-image-input').setInputFiles({ name: 'thumbnail-magenta.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.getByTestId('board-a11y-mirror').locator('li[data-object-id]')).toHaveCount(4);
    await expectBoardSynced(page, 30_000);
    const initialRevision = await boardHead(request, token, populated);
    await boardApi(request, token, 'PATCH', `/whiteboards/${populated}`, { name });
    await page.goto('/studio/board');
    headReads = 0; snapshotSockets = 0;
    const first = await pixels(page, populated);
    expect(first.width).toBe(640); expect(first.height).toBe(360);
    expect(first.left).toBeGreaterThan(0); expect(first.right).toBeLessThan(first.width - 1); expect(first.top).toBeGreaterThan(0); expect(first.bottom).toBeLessThan(first.height - 1);
    expect(first.colored).toBeGreaterThan(100); expect(first.yellow).toBeGreaterThan(20); expect(first.magenta).toBeGreaterThan(20);
    await expect(page.getByTestId(`board-thumbnail-empty-${empty}`)).toHaveText('空白白板');
    await page.screenshot({ path: info.outputPath('thumbnail-real-library.png') });

    const beforeScroll = { headReads, snapshotSockets, thumbnailReads, source: await personalized.locator('img').getAttribute('src') };
    expect(beforeScroll.headReads).toBe(0);
    expect(beforeScroll.snapshotSockets).toBe(0);
    expect(beforeScroll.thumbnailReads).toBeGreaterThan(0);
    await page.getByTestId(`board-card-${scrollFixtures[0]![0]}`).scrollIntoViewIfNeeded();
    await expect(personalized.locator('img')).toHaveCount(0);
    await personalized.scrollIntoViewIfNeeded();
    await expect(personalized.locator('img')).toHaveAttribute('src', beforeScroll.source!);
    expect({ headReads, snapshotSockets, thumbnailReads }).toEqual({ headReads: 0, snapshotSockets: 0, thumbnailReads: beforeScroll.thumbnailReads });

    const dialog = page.getByTestId('board-cover-dialog');
    const openCover = async () => {
      await page.getByTestId(`board-menu-${populated}`).click();
      await page.getByTestId(`board-action-cover-${populated}`).click();
      await expect(dialog.getByRole('button', { name: '保存封面' })).toBeEnabled();
    };
    const coverSaved = () => page.waitForResponse(response => response.request().method() === 'PUT'
      && new URL(response.url()).pathname.endsWith(`/whiteboards/${populated}/cover`));
    await openCover();
    await dialog.getByRole('slider', { name: '缩放' }).press('End');
    await dialog.getByRole('slider', { name: '水平位置' }).press('Home');
    await dialog.getByRole('slider', { name: '垂直位置' }).press('Home');
    const saving = coverSaved();
    await dialog.getByRole('button', { name: '保存封面' }).click();
    const saved = await saving;
    expect(saved.status()).toBe(200);
    expect((await saved.json()).coverRegion).toEqual(expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }));
    await expect(dialog).toBeHidden();
    const manuallyCropped = await pixels(page, populated);
    expect(manuallyCropped.digestBytes).not.toEqual(first.digestBytes);
    await page.screenshot({ path: info.outputPath('thumbnail-manual-cover.png') });
    await page.reload();
    expect((await pixels(page, populated)).digestBytes).toEqual(manuallyCropped.digestBytes);
    await openCover();
    const resetting = coverSaved();
    await dialog.getByRole('button', { name: '恢复自动取景' }).click();
    const reset = await resetting;
    expect(reset.status()).toBe(200);
    expect((await reset.json()).coverRegion ?? null).toBeNull();
    await expect(dialog).toBeHidden();
    expect((await pixels(page, populated)).digestBytes).toEqual(first.digestBytes);
    const autoThumbnail = await page.request.get(`${apiOrigin()}/whiteboards/${populated}/thumbnail`, { headers: { authorization: `Bearer ${token}` } });
    const savedEtag = autoThumbnail.headers().etag;
    expect(savedEtag).toBeTruthy();
    await openBoard(page, populated, 4);
    await page.getByTestId('board-tool-select').click();
    await page.getByTestId('board-zoom-fit-board').click();
    const stickyPoint=await objectPoint(page,'thumb-sticky');
    await page.mouse.dblclick(stickyPoint.x,stickyPoint.y);
    await expect(page.getByTestId('board-thinking-editor')).toBeFocused();
    await page.getByTestId('board-thinking-editor').fill('UPDATED THUMBNAIL CONTENT');
    await page.getByTestId('board-thinking-editor').press('ControlOrMeta+Enter');
    await expect(page.getByTestId('board-a11y-mirror').locator('li[data-object-id]')).toHaveCount(4);
    await expectBoardSynced(page, 30_000);
    const editedRevision = await boardHead(request, token, populated); expect(editedRevision.seq).toBeGreaterThan(initialRevision.seq);
    await expect.poll(async () => {
      const response = await page.request.get(`${apiOrigin()}/whiteboards/${populated}/thumbnail`, { headers: { authorization: `Bearer ${token}` } });
      return response.status() === 200 && response.headers().etag !== savedEtag;
    }, { timeout: 20_000 }).toBe(true);
    await page.goto('/studio/board'); const edited = await pixels(page, populated);
    expect(edited.digestBytes).not.toEqual(first.digestBytes); expect(edited.magenta).toBeGreaterThan(20);
    await page.reload(); const reloaded = await pixels(page, populated); expect(reloaded.digestBytes).toEqual(edited.digestBytes);
    // A real viewer reads authorized pixels; owner revokes only this disposable board membership.
    await boardApi(request, token, 'PUT', `/whiteboards/${populated}/members`, { userId: F.adminUserId, role: 'viewer' });
    const viewerContext = await browser.newContext({ baseURL: info.project.use.baseURL });
    try {
      const viewerPage = await viewerContext.newPage();
      const viewerToken = await boardLogin(viewerPage, F.adminEmail, F.adminPassword);
      await viewerPage.goto('/studio/board'); await pixels(viewerPage, populated);
      await viewerPage.getByTestId(`board-menu-${populated}`).click();
      await expect(viewerPage.getByTestId(`board-action-cover-${populated}`)).toHaveCount(0);
      await viewerPage.keyboard.press('Escape');
      const deniedCover = await request.put(`${apiOrigin()}/whiteboards/${populated}/cover`, {
        headers: { authorization: `Bearer ${viewerToken}` }, data: { region: null },
      });
      expect([403, 404]).toContain(deniedCover.status());
      await boardApi(request, token, 'DELETE', `/whiteboards/${populated}/members/${F.adminUserId}`);
      const denied = await request.get(`${apiOrigin()}/whiteboards/${populated}/thumbnail`, {
        headers: { authorization: `Bearer ${viewerToken}`, 'if-none-match': '*' },
      });
      expect(denied.status()).toBe(404);
      expect(denied.headers()['content-type']).not.toContain('image/png');
      const previousBlob=await viewerPage.getByTestId(`board-thumbnail-${populated}`).locator('img').getAttribute('src');
      expect(previousBlob).toMatch(/^blob:/);
      // Use a real list action: headless bringToFront does not reliably emit window focus.
      // This keeps the cached card mounted until the actual authorized list response excludes it.
      const refreshedList=viewerPage.waitForResponse(response=>response.request().method()==='GET'&&response.url().includes('/whiteboards?')&&new URL(response.url()).searchParams.get('query')===name);
      await viewerPage.getByTestId('board-search').fill(name);
      const listResponse=await refreshedList;expect(listResponse.status()).toBe(200);
      const deniedList=await listResponse.json()as{items:Array<{id:string}>};expect(Array.isArray(deniedList.items)).toBe(true);
      expect(deniedList.items.some(item=>item.id===populated)).toBe(false);
      await expect(viewerPage.getByTestId(`board-card-${populated}`)).toHaveCount(0);
      await expect(viewerPage.getByTestId(`board-thumbnail-${populated}`).locator('img')).toHaveCount(0);
      // Removal must revoke the captured private object URL, rather than leaving reusable pixels.
      await expect.poll(()=>viewerPage.evaluate(async source=>{try{const response=await fetch(source!);return response.ok;}catch{return false;}},previousBlob)).toBe(false);
    } finally { await viewerContext.close(); }
    expect(logins).toBe(1);
    await info.attach('thumbnail evidence', { body: JSON.stringify({ initialRevision, editedRevision, first: { ...first, digestBytes: createHash('sha256').update(JSON.stringify(first.digestBytes)).digest('hex') }, edited: { ...edited, digestBytes: createHash('sha256').update(JSON.stringify(edited.digestBytes)).digest('hex') }, logins, serverAclCoverage: true, scrollReturnHeadReads: 0, scrollReturnSnapshotSockets: 0, manualCoverPersistsAfterReload: true }), contentType: 'application/json' });
  } catch (error) { failures.push(error); }
  finally {
    for (const [id, ownedName] of [[populated, name], [empty, emptyName], ...scrollFixtures]) {
      try { await deleteOwnedConnectorFixture(request, token, id!, F.userId, ownedName!); } catch (error) { failures.push(error); }
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Thumbnail primary acceptance failure followed by any owned cleanup failures');
});

test('keeps empty and failed thumbnail previews distinct without resizing the card', async ({ page, request }) => {
  const token = await boardLogin(page);
  const name = `Thumbnail error acceptance ${randomUUID()}`;
  const empty = await createAcceptanceBoard(request, token, `${name} empty`);
  const broken = await createAcceptanceBoard(request, token, `${name} broken`);
  let releaseResponse!: () => void;
  const delayedResponse = new Promise<void>(resolve => { releaseResponse = resolve; });
  try {
    await page.route(`**/whiteboards/${broken}/thumbnail`, async route => {
      const original = await route.fetch();
      await delayedResponse;
      await route.fulfill({
        response: original,
        status: 200,
        contentType: 'image/png',
        body: 'invalid image bytes',
      });
    });

    await page.goto('/studio/board');
    await expect(page.getByTestId(`board-thumbnail-empty-${empty}`)).toHaveText('空白白板');
    const card = page.getByTestId(`board-thumbnail-${broken}`);
    const message = page.getByTestId(`board-thumbnail-empty-${broken}`);
    await expect(message).toHaveText('正在生成预览…');
    const loadingBox = await card.boundingBox();
    expect(loadingBox?.height).toBeGreaterThan(0);

    releaseResponse();
    await expect(message).toHaveText('预览暂时无法加载');
    await expect(card.locator('img')).toHaveCount(0);
    const errorBox = await card.boundingBox();
    expect(errorBox?.height).toBe(loadingBox?.height);
    expect(errorBox?.width).toBe(loadingBox?.width);
  } finally {
    releaseResponse();
    await Promise.all([
      deleteOwnedConnectorFixture(request, token, empty, F.userId, `${name} empty`),
      deleteOwnedConnectorFixture(request, token, broken, F.userId, `${name} broken`),
    ]);
  }
});
