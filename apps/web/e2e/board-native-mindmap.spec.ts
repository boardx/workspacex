import { test, expect, type Page } from '@playwright/test';
import { FULLSTACK_E2E as F } from './fullstack-smoke-fixture';
import { boardLogin, boardApi, canonicalBoardSnapshot, createAcceptanceBoard } from './board-acceptance-support';
import { runtimeSourceIdentity, observeRuntimeChunks, verifyRuntimeIdentity } from './board-runtime-evidence';
import { deleteOwnedConnectorFixture } from './support/connector-acceptance-fixture';
import { expectBoardSynced } from './support/board-sync-status';

test('native mindmap root child sibling collapse reparent undo redo source and peer refresh',async({page,browser,request:api},info)=>{
  test.setTimeout(240_000);
  const source=runtimeSourceIdentity(),chunks=observeRuntimeChunks(page);
  const token=await boardLogin(page),title=`Native mindmap ${info.project.name}`,id=await createAcceptanceBoard(api,token,title);
  const peerContext=await browser.newContext({viewport:{width:1440,height:900}}),peer=await peerContext.newPage();
  let firstError:unknown;const cleanupErrors:unknown[]=[];
  const synced=async(target:Page)=>expectBoardSynced(target,30_000);
  const snapshot=()=>canonicalBoardSnapshot(api,token,id);
  const selectCanvas=async(target:Page,objectId:string)=>{
    const state=await snapshot(),object=state.objects.find(object=>object.id===objectId)!;
    const surface=target.getByTestId('board-fabric-surface'),bounds=await surface.boundingBox();expect(bounds).not.toBeNull();
    const zoom=Number(await surface.getAttribute('data-viewport-zoom')),panX=Number(await surface.getAttribute('data-viewport-pan-x')),panY=Number(await surface.getAttribute('data-viewport-pan-y'));
    const x=bounds!.x+panX+(object.geometry.x+object.geometry.width/2)*zoom,y=bounds!.y+panY+(object.geometry.y+object.geometry.height/2)*zoom;
    expect(await target.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName==='CANVAS',{x,y})).toBe(true);
    await target.mouse.click(x,y);await expect(target.getByTestId(`board-a11y-object-${objectId}`)).toHaveAttribute('aria-pressed','true');await surface.focus();
  };
  const menu=async()=>{const child=page.getByTestId('board-mindmap-create-root');if(!await child.isVisible())await page.getByTestId('board-mindmap-menu').click();await expect(child).toBeVisible({timeout:5000});};
  try{
    await boardApi(api,token,'PUT',`/whiteboards/${id}/members`,{userId:F.adminUserId,role:'editor'});
    await page.setViewportSize({width:1440,height:900});await page.goto(`/studio/board/${id}`);await synced(page);
    const before=await snapshot();await menu();await page.getByTestId('board-mindmap-create-root').click();
    await expect.poll(async()=>(await snapshot()).objects.length).toBe(1);await synced(page);
    const rootState=await snapshot(),root=rootState.objects[0]!;
    await expect(page.getByRole('textbox',{name:'主题文字'})).toBeFocused();
    await page.keyboard.press('Escape');
    expect(rootState.revision.seq).toBe(before.revision.seq+1);expect(root.extensionData?.mindmap).toEqual({version:1,role:'node',treeId:root.id,collapsed:false});
    await selectCanvas(page,root.id);
    const editor=page.getByTestId('collaborative-editor');
    await expect(editor).toHaveAttribute('data-board-editing-mode','mindmap');
    await page.keyboard.press('n');
    await expect(editor).toHaveAttribute('data-board-editing-mode','mindmap');
    await expect(page.getByTestId('board-mindmap-quick-child')).toBeVisible();
    await expect(page.getByTestId('board-mindmap-quick-sibling')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox',{name:'主题文字'})).toBeFocused();
    const dockSurface = page.getByTestId('board-tool-select').locator('..');
    const dockBackground = await dockSurface.evaluate(element => getComputedStyle(element).backgroundColor);
    let releaseSave!: () => void;
    const saveGate = new Promise<void>(resolve => { releaseSave = resolve; });
    let attempted = 0;
    const operations = '**/whiteboards/*/operations';
    await page.route(operations, async route => {
      if (route.request().method() === 'POST') {
        attempted++;
        await saveGate;
      }
      await route.continue();
    });
    const textbox = page.getByRole('textbox', { name: '主题文字' });
    const selectedTopics = page.getByTestId('board-a11y-mirror').getByRole('button', { pressed: true });
    let childTestId: string | null, siblingTestId: string | null;
    try {
      await page.keyboard.press('Tab'); // Create a child from the focused root title.
      await expect(textbox).toBeFocused();
      await expect(page.getByTestId('board-mindmap-topic-toolbar')).toBeVisible();
      await expect(page.getByTestId('board-mindmap-quick-child')).toBeEnabled();
      childTestId = await selectedTopics.getAttribute('data-testid');
      expect(childTestId).not.toBe(`board-a11y-object-${root.id}`);
      await expect.poll(() => attempted).toBe(1);
      await expect(dockSurface).toHaveCSS('background-color', dockBackground);
      await expect(page.getByTestId('board-add-text')).toBeDisabled();
      await page.keyboard.press('Enter'); // Commit the focused title and queue its sibling.
      await expect(textbox).toBeFocused();
      await expect(page.getByTestId('board-mindmap-topic-toolbar')).toBeVisible();
      await expect(page.getByTestId('board-mindmap-quick-sibling')).toBeEnabled();
      siblingTestId = await selectedTopics.getAttribute('data-testid');
      expect(siblingTestId).not.toBe(childTestId);
      expect(attempted).toBe(1);
      expect(await snapshot()).toEqual(rootState);
    } finally {
      releaseSave();
    }
    await expect.poll(async () => (await snapshot()).objects.length).toBe(5);
    await synced(page);
    await page.unroute(operations);
    expect(attempted).toBe(2);
    await expect(textbox).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Enter');
    const siblingState = await snapshot();
    const child = siblingState.objects.find(object => `board-a11y-object-${object.id}` === childTestId)!;
    const sibling = siblingState.objects.find(object => `board-a11y-object-${object.id}` === siblingTestId)!;
    expect(child.kind).toBe('sticky');
    expect(sibling.kind).toBe('sticky');
    expect(siblingState.revision.seq).toBe(rootState.revision.seq + 2);
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId(`board-a11y-object-${root.id}`)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId(childTestId!)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowDown');
    // Ordinary multi-delete and duplicate must fail before a raw Yjs write.
    // The authoritative sync receipt can precede the mindmap hook's final
    // selection/focus reconciliation. Wait for its actual editable UI boundary.
    await expect(page.getByTestId('board-mindmap-quick-child')).toBeEnabled();
    await expect(page.getByTestId(`board-a11y-object-${sibling.id}`)).toHaveAttribute('aria-pressed','true');
    const surface=page.getByTestId('board-fabric-surface');await surface.focus();await expect(surface).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.getByTestId('board-a11y-mirror').getByRole('button',{pressed:true})).toHaveCount(5);
    await surface.focus();await expect(surface).toBeFocused();
    await page.keyboard.press('Delete');await expect(page.getByText(/选择或区域包含思维导图/)).toBeVisible();
    expect(await snapshot()).toEqual(siblingState);await synced(page);
    await page.keyboard.press('ControlOrMeta+d');await expect(page.getByText(/暂不支持复制思维导图/)).toBeVisible();
    expect(await snapshot()).toEqual(siblingState);await page.reload();await synced(page);
    expect(await snapshot()).toEqual(siblingState);await expect(page.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(5);
    const peerToken=await boardLogin(peer,F.adminEmail,F.adminPassword);expect(peerToken).toBeTruthy();await peer.goto(`/studio/board/${id}`);await synced(peer);await expect(peer.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(5);
    await selectCanvas(page,root.id);await menu();await page.getByTestId('board-mindmap-collapse').click();await expect.poll(async()=>{const object=(await snapshot()).objects.find(object=>object.id===root.id)!;return(object.extensionData?.mindmap as{collapsed:boolean}).collapsed;}).toBe(true);await synced(page);
    const collapsed=await snapshot();expect(collapsed.objects).toHaveLength(5);await expect(page.getByTestId('board-mindmap-quick-collapse')).toHaveAccessibleName('展开分支（2 个主题）');await expect(page.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(1);await expect(peer.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(1);
    await page.reload();await synced(page);await expect(page.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(1);
    await selectCanvas(page,root.id);await menu();await page.getByTestId('board-mindmap-export').click();const sourceText=await page.getByTestId('board-mindmap-source').inputValue();expect(sourceText).toContain('中心主题');expect(sourceText.match(/新主题/g)).toHaveLength(2);expect(sourceText).not.toMatch(/geometry|width|height|rotation/);await page.keyboard.press('Escape');
    await menu();await page.getByTestId('board-mindmap-collapse').click();await expect(page.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(5);await synced(page);
    await test.step('打开父菜单内的重挂目标列表并保存父关系',async()=>{
      await selectCanvas(page,child.id);await menu();
      const toggle=page.getByTestId('board-mindmap-reparent-toggle');await expect(toggle).toBeVisible({timeout:5000});await toggle.click();
      await expect(page.getByTestId('board-mindmap-reparent-targets')).toBeVisible({timeout:5000});
      await expect(page.getByTestId('board-mindmap-create-root')).toBeVisible();
      const target=page.getByTestId(`board-mindmap-reparent-${sibling.id}`);await expect(target).toBeVisible({timeout:5000});await expect(target).toBeEnabled();await target.click({timeout:5000});
      await expect.poll(async()=> (await snapshot()).objects.find(object=>object.connector?.to===child.id)!.connector!.from).toBe(sibling.id);await synced(page);
    });
    const reparented=await snapshot();expect(reparented.objects.map(object=>object.id).sort()).toEqual(siblingState.objects.map(object=>object.id).sort());
    await test.step('保存后的立即撤销和重做保持原对象身份并走权威历史接口',async()=>{
      const undoResponse=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/undo')&&response.request().method()==='POST');
      await page.getByTestId('board-fabric-surface').focus();await page.keyboard.press('ControlOrMeta+z');expect((await undoResponse).status()).toBe(201);
      await expect.poll(async()=> (await snapshot()).objects.find(object=>object.connector?.to===child.id)!.connector!.from).toBe(root.id);await synced(page);
      expect((await snapshot()).objects.map(object=>object.id).sort()).toEqual(reparented.objects.map(object=>object.id).sort());
      const redoResponse=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/undo')&&response.request().method()==='POST');
      await page.keyboard.press('ControlOrMeta+Shift+z');expect((await redoResponse).status()).toBe(201);
      await expect.poll(async()=> (await snapshot()).objects.find(object=>object.connector?.to===child.id)!.connector!.from).toBe(sibling.id);await synced(page);
      expect((await snapshot()).objects.map(object=>object.id).sort()).toEqual(reparented.objects.map(object=>object.id).sort());
    });await peer.reload();await synced(peer);await expect(peer.getByTestId('board-a11y-mirror').getByRole('button')).toHaveCount(5);
    await page.screenshot({path:info.outputPath('native-mindmap.png'),fullPage:true});await info.attach('runtime-source',{body:JSON.stringify(await verifyRuntimeIdentity(api,source,await chunks()),null,2),contentType:'application/json'});
    // Import the actual exported source through the real Mermaid parser/dialog.
    await menu();await page.getByTestId('board-mindmap-import').click();await page.getByTestId('board-mindmap-import-source').fill(sourceText);await page.getByTestId('board-mindmap-import-apply').click();await expect.poll(async()=>(await snapshot()).objects.length).toBe(10);await synced(page);
    const imported=await snapshot();expect(imported.objects.filter(object=>object.kind==='sticky'&&(object.extensionData?.mindmap as{treeId:string})?.treeId!==root.id)).toHaveLength(3);
    // Delete the imported root through the server-authoritative subtree command.
    const importedRoot=imported.objects.find(object=>object.kind==='sticky'&&(object.extensionData?.mindmap as{treeId:string})?.treeId===object.id&&object.id!==root.id)!;
    expect(imported.objects.find(object=>object.id===root.id)!.geometry).toEqual(reparented.objects.find(object=>object.id===root.id)!.geometry);
    for(const old of reparented.objects.filter(object=>object.kind==='sticky'))expect(importedRoot.geometry.y).toBeGreaterThan(old.geometry.y+old.geometry.height);
    // The product reveals the new root after its authoritative revision arrives.
    await expect(page.getByTestId(`board-a11y-object-${importedRoot.id}`)).toHaveAttribute('aria-pressed','true');
    await selectCanvas(page,importedRoot.id);await page.getByTestId('board-fabric-surface').focus();await page.keyboard.press('Delete');await expect.poll(async()=>(await snapshot()).objects.length).toBe(5);await synced(page);
  }catch(error){firstError=error;}
  finally{try{await peerContext.close();}catch(error){cleanupErrors.push(error);}try{await deleteOwnedConnectorFixture(api,token,id,F.userId,title);}catch(error){cleanupErrors.push(error);}if(cleanupErrors.length)await info.attach('cleanup-errors',{body:cleanupErrors.map(error=>String(error)).join('\n'),contentType:'text/plain'});}
  if(firstError)throw firstError;if(cleanupErrors.length)throw new AggregateError(cleanupErrors,'Mindmap owned fixture cleanup failed');
});

test('native mindmap continues from focused titles while saving', async ({ page, request }, info) => {
  test.setTimeout(90_000);
  const source = runtimeSourceIdentity(), chunks = observeRuntimeChunks(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const token = await boardLogin(page);
  const title = `Mindmap focused shortcuts ${info.project.name}`;
  const id = await createAcceptanceBoard(request, token, title);
  const snapshot = () => canonicalBoardSnapshot(request, token, id);
  const synced = () => expectBoardSynced(page, 60_000);
  let holdTitleUpdate = false;
  let titleAckSequence: number | undefined;
  const heldFrames: Array<() => void> = [];
  const releaseTitleUpdate = () => {
    holdTitleUpdate = false;
    for (const forward of heldFrames.splice(0)) forward();
  };
  await page.routeWebSocket(url => url.pathname === `/whiteboards/${id}/sync`, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => server.send(message));
    server.onMessage(message => {
      const frame = JSON.parse(String(message)) as { type: string; seq?: number };
      if (holdTitleUpdate && frame.type === 'ack') titleAckSequence = frame.seq;
      const forward = () => socket.send(message);
      if (holdTitleUpdate && (heldFrames.length || (frame.type === 'update' &&
        titleAckSequence !== undefined && (frame.seq ?? 0) >= titleAckSequence))) heldFrames.push(forward);
      else forward();
    });
  });
  try {
    await page.goto('/studio/board/' + id);
    await synced();
    await page.getByTestId('board-mindmap-menu').click();
    await page.getByTestId('board-mindmap-create-root').click();
    const textbox = page.getByRole('textbox', { name: '主题文字' });
    const toolbar = page.getByTestId('board-mindmap-topic-toolbar');
    const selection = page.getByTestId('board-a11y-mirror').getByRole('button', { pressed: true });
    await expect(textbox).toBeFocused({ timeout: 30000 });
    await expect(toolbar).toBeVisible();
    await synced();
    expect((await snapshot()).objects).toHaveLength(1);
    const dock = page.getByTestId('board-tool-select').locator('..');
    const color = await dock.evaluate(element => getComputedStyle(element).backgroundColor);
    let unblock!: () => void;
    const gate = new Promise<void>(resolve => { unblock = resolve; });
    let attempted = 0;
    await page.route('**/whiteboards/*/operations', async route => {
      if (route.request().method() === 'POST') {
        attempted++;
        await gate;
      }
      await route.continue();
    });
    try {
      holdTitleUpdate = true;
      await textbox.fill('已编辑的中心主题');
      await page.keyboard.press('Tab');
      await expect(textbox).toBeFocused();
      await expect(toolbar).toBeVisible();
      await expect(page.getByTestId('board-mindmap-quick-child')).toBeEnabled();
      await expect.poll(() => heldFrames.length).toBeGreaterThan(0);
      await expect(page.getByTestId('board-sync-status')).toHaveAttribute('data-sync-phase', 'pending');
      const before = await snapshot();
      expect(before.objects.map(object => object.text)).toEqual(['已编辑的中心主题']);
      expect(attempted).toBe(0);
      releaseTitleUpdate();
      await expect.poll(() => attempted).toBe(1);
      await expect(dock).toHaveCSS('background-color', color);
      await textbox.fill('即时创建的子主题');
      await page.keyboard.press('Enter');
      await expect(textbox).toBeFocused();
      await expect(toolbar).toBeVisible();
      await expect(page.getByTestId('board-mindmap-quick-sibling')).toBeEnabled();
      await page.screenshot({ path: info.outputPath('mindmap-shortcuts-pending.png') });
      await textbox.fill('即时创建的同级主题');
      await page.keyboard.press('Tab');
      await expect(textbox).toBeFocused();
      await expect(toolbar).toBeVisible();
      await textbox.fill('连续创建的下一级');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(textbox).toHaveCount(0);
      await expect(selection).toHaveAccessibleName('图形：连续创建的下一级');
      expect(attempted).toBe(1);
      expect(await snapshot()).toEqual(before);
    } finally {
      releaseTitleUpdate();
      unblock();
    }
    await expect.poll(async () => (await snapshot()).objects.filter(object => object.kind === 'sticky').map(object => object.text).sort()).toEqual(['已编辑的中心主题', '即时创建的同级主题', '即时创建的子主题', '连续创建的下一级'].sort());
    await synced();
    await page.reload();
    await synced();
    const saved = await snapshot();
    expect(saved.objects).toHaveLength(7);
    const ids = new Map(saved.objects.filter(object => object.kind === 'sticky').map(object => [object.text, object.id]));
    expect(saved.objects.flatMap(object => object.connector ? [[object.connector.from, object.connector.to]] : [])).toEqual(expect.arrayContaining([
      [ids.get('已编辑的中心主题'), ids.get('即时创建的子主题')],
      [ids.get('已编辑的中心主题'), ids.get('即时创建的同级主题')],
      [ids.get('即时创建的同级主题'), ids.get('连续创建的下一级')],
    ]));
    await info.attach('runtime-source', { body: JSON.stringify(await verifyRuntimeIdentity(request, source, await chunks())), contentType: 'application/json' });
  } finally {
    await deleteOwnedConnectorFixture(request, token, id, F.userId, title);
  }
});
