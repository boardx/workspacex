import {test,expect,type Page,type Locator} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {boardLogin,canonicalBoardSnapshot,createAcceptanceBoard,object,createCommands,operate,selectAll} from './board-acceptance-support';
import {runtimeSourceIdentity,observeRuntimeChunks,verifyRuntimeIdentity} from './board-runtime-evidence';
import {deleteOwnedConnectorFixture} from './support/connector-acceptance-fixture';
import {expectBoardSynced} from './support/board-sync-status';
import {STICKY_COLOR_PRESETS} from '@repo/whiteboard-core';

const dock=['sticky','text','shape','draw','connector','more'];
const viewports=[{width:1440,height:900},{width:390,height:844}];

async function visibleMenuText(surface:Locator) {
 return surface.evaluate(element => {
  const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
  const range=document.createRange(),text:string[]=[];
  while(walker.nextNode()){
   const node=walker.currentNode,parent=node.parentElement,value=node.textContent?.trim();
   if(!value||!parent||parent.closest('svg,.sr-only,[hidden]')||getComputedStyle(parent).visibility!=='visible')continue;
   range.selectNodeContents(node);
   if([...range.getClientRects()].some(rect=>rect.width>1&&rect.height>1))text.push(value);
  }
  return text;
 });
}

async function checkCue(cue:Locator){
 await expect(cue).toBeVisible();
 const bounds=await cue.evaluate(el=>{
  const button=el.closest('button');if(!button)throw new Error('CUE_WITHOUT_BUTTON');
  const a=el.getBoundingClientRect(),b=button.getBoundingClientRect();
  const preview=button.querySelector('[data-board-drag-preview]');
  const p=preview?getComputedStyle(preview):null;
  return {width:a.width,height:a.height,inside:a.left>=b.left-.5&&a.top>=b.top-.5&&a.right<=b.right+.5&&a.bottom<=b.bottom+.5,
   inPreview:preview?.contains(el)??false,preview:p?{width:parseFloat(p.width),height:parseFloat(p.height)}:null};
 });
 expect(bounds.width).toBeCloseTo(8,1);expect(bounds.height).toBeCloseTo(8,1);
 expect(bounds.inside).toBe(true);expect(bounds.inPreview).toBe(false);
 if(bounds.preview)expect(bounds.preview).toEqual({width:24,height:24});
}
async function checkAllCues(page:Page){
 const cues=page.locator('button svg.submenu:visible');expect(await cues.count()).toBeGreaterThan(0);
 for(let i=0;i<await cues.count();i++)await checkCue(cues.nth(i));
}
async function select(page:Page,id:string){
 const row=page.getByTestId(`board-a11y-object-${id}`);await row.focus();await row.press('Enter');
 await expect(row).toHaveAttribute('aria-pressed','true');
 if(id!=='menu-edge'){
  await expect(page.getByTestId('board-thinking-editor')).toBeVisible();await page.keyboard.press('Escape');
  await expect(page.getByTestId('board-thinking-editor')).toBeHidden();
 }
}
async function checkPopover(page:Page,button:Locator,screenshot:string){
 const icons=()=>button.locator('svg:not(.submenu)').evaluateAll(elements=>elements.map(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height};}));
 const before=await icons();await button.click();
 const panel=page.getByTestId('board-tool-popover');await expect(panel).toBeVisible();
 const direction=await panel.getAttribute('data-board-popover-placement');
 await expect(button.locator('svg.submenu')).toHaveAttribute('data-direction',direction!);
 await checkAllCues(page);expect(await icons()).toEqual(before);
 await page.mouse.move(4,120);
 await page.screenshot({path:screenshot,animations:'disabled'});
 await page.keyboard.press('Escape');await expect(panel).toBeHidden();
}
for(const viewport of viewports){
 test(`#5668/#5667 actual Board menus ${viewport.width}px`,async({page,request:api},info)=>{
  test.setTimeout(180_000);await page.setViewportSize(viewport);
  const source=runtimeSourceIdentity(),chunks=observeRuntimeChunks(page),records:unknown[]=[];
  let token='',boardId='',primary:unknown;const secondary:unknown[]=[];
  const title=`#5668 Board menu ${viewport.width}`;
  try{
   let posts=0;page.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/auth/login')&&r.method()==='POST')posts++;});
   const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/auth/login')&&r.request().method()==='POST');
   token=await boardLogin(page);const login=await response;expect(login.status()).toBe(200);
   const actor=await login.json();expect(actor.userId).toBe(F.userId);expect(actor.sessionToken).toBe(token);expect(posts).toBe(1);
   boardId=await createAcceptanceBoard(api,token,title);
   await operate(api,token,boardId,createCommands([object('menu-a','sticky',100,180,'A',140,100),object('menu-b','sticky',420,180,'B',140,100),
    {...object('menu-edge','connector',240,230,'',180,1),connector:{from:'menu-a',to:'menu-b',fromAnchor:'right',toAnchor:'left',type:'straight',startStyle:'none',endStyle:'arrow'}}]));
   await page.goto(`/studio/board/${boardId}`);await expectBoardSynced(page,30_000);
   records.push({phase:'runtime-before',...await verifyRuntimeIdentity(api,source,await chunks())});
   const toolbar=page.getByTestId('board-creation-dock');
   await expect(toolbar.locator('button[aria-keyshortcuts]')).toHaveCount(8);
   expect(await visibleMenuText(toolbar)).toEqual([]);
   const editor=page.getByTestId('collaborative-editor');
   for(const [key,target] of [['H','board-tool-hand'],['V','board-tool-select'],['N','board-add-sticky'],['T','board-add-text'],['S','board-add-shape'],['P','board-add-draw'],['L','board-add-connector']]){
    await editor.press(key!);
    await expect(page.getByTestId(target!)).toHaveAttribute('aria-pressed','true');
   }
   await editor.press('Escape');
   await editor.press('I');
   await expect(page.getByTestId('board-image-upload-dialog')).toBeVisible();
   await page.screenshot({path:info.outputPath(`dock-image-${viewport.width}.png`),animations:'disabled'});
   await expect(page.getByTestId('board-image-input')).toHaveAttribute('multiple','');
   await page.getByTestId('board-image-close').click();
   await editor.press('Shift+N');
   await expect(page.getByTestId('board-bulk-text')).toBeFocused();
   await page.screenshot({path:info.outputPath(`dock-sticky-batch-${viewport.width}.png`),animations:'disabled'});
   await page.getByTestId('board-bulk-close').click();
   for(const kind of dock){
    const button=page.getByTestId(`board-add-${kind}`);await button.scrollIntoViewIfNeeded();
    await checkCue(page.getByTestId(`board-add-${kind}-submenu`));
    await button.click();await expect(button).toHaveAttribute('aria-expanded','true');
    await expect(page.getByTestId(`board-add-${kind}-submenu`)).toHaveAttribute('data-direction','above');
    const picker=page.getByTestId(kind==='draw'?'board-draw-tool-panel':'board-tool-picker');
    await expect(picker).toBeVisible();
    expect(await visibleMenuText(picker)).toEqual([]);
    if(kind==='draw'){
     const colors=picker.getByTestId('board-draw-color-list');
     const swatches=colors.getByRole('button');
     const first=swatches.first();
     const last=swatches.last();
     for(const swatch of [last,first]){
      await swatch.click();
      await expect(swatch).toHaveAttribute('aria-pressed','true');
      const clearance=await swatch.evaluate(node=>{
       const list=node.closest('[data-testid="board-draw-color-list"]')!;
       const box=node.getBoundingClientRect(), clip=list.getBoundingClientRect();
       return Math.min(box.left-clip.left,clip.right-box.right,box.top-clip.top,clip.bottom-box.bottom);
      });
      // 2px ring + 2px offset, with at least 4px breathing room inside the scroll area.
      expect(clearance).toBeGreaterThanOrEqual(8);
     }
     const rightInset=await colors.getByTestId('board-draw-color-custom').evaluate(node=>
      node.closest('[data-testid="board-draw-color-list"]')!.getBoundingClientRect().right-node.getBoundingClientRect().right);
     expect(rightInset).toBeGreaterThanOrEqual(8);
    }
    await checkAllCues(page);await page.mouse.move(4,120);
    await page.screenshot({path:info.outputPath(`dock-${kind}-${viewport.width}.png`),animations:'disabled'});
    await page.keyboard.press('Escape');await expect(button).toHaveAttribute('aria-expanded','false');
    await page.getByTestId('board-tool-select').click();
   }
   await select(page,'menu-a');
   // Every contextual trigger present for this selected sticky is exercised.
   const contextual=page.getByTestId('board-object-quick-actions').locator('button').filter({has:page.locator('svg.submenu')});
   expect(await contextual.count()).toBeGreaterThan(0);
   for(let i=0;i<await contextual.count();i++)await checkPopover(page,contextual.nth(i),info.outputPath(`sticky-context-${i+1}-${viewport.width}.png`));
   await page.getByTestId('board-inspector-expand').click();
   await expect(page.getByTestId('board-context-toolbar')).toHaveAttribute('data-expanded','true');
   await page.screenshot({path:info.outputPath(`sticky-inspector-${viewport.width}.png`),animations:'disabled'});
   await page.getByTestId('board-inspector-collapse').click();
   await select(page,'menu-edge');await expect(page.getByTestId('board-connector-toolbar')).toBeVisible();
   // Use the real, initially hidden portal. jsdom accepts focus while hidden.
   const pathButton = page.getByTestId('board-connector-path-open');
   await pathButton.focus();
   await page.keyboard.press('Enter');
   const straight = page.getByTestId('board-connector-straight');
   const elbow = page.getByTestId('board-connector-elbow');
   await expect(straight).toBeFocused();
   await page.keyboard.press('ArrowRight');
   await expect(elbow).toBeFocused();
   await expect(straight).toHaveAttribute('aria-pressed', 'true');
   await page.keyboard.press('Space');
   await expect(elbow).toHaveAttribute('aria-pressed', 'true');
   await page.keyboard.press('Escape');
   await expect(pathButton).toBeFocused();
   const connectorTriggers=page.getByTestId('board-connector-toolbar').locator('button').filter({has:page.locator('svg.submenu')});
   expect(await connectorTriggers.count()).toBeGreaterThanOrEqual(5);
   for(let i=0;i<await connectorTriggers.count();i++){
    const trigger=connectorTriggers.nth(i);
    const name=await trigger.getAttribute('data-testid');
    await checkPopover(page,trigger,info.outputPath(`connector-context-${name??i+1}-${viewport.width}.png`));
   }
   await page.getByTestId('board-connector-color-open').click();
   // Native color wells have no universal textbox role; select by stable accessible name and type.
   const input=page.locator('input[type="color"][aria-label="连接线颜色自定义"]');
   await expect(input).toHaveCount(1);
   const shape=await input.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.parentElement!.getBoundingClientRect();return{opacity:getComputedStyle(el).opacity,input:{x:a.x,y:a.y,w:a.width,h:a.height},label:{x:b.x,y:b.y,w:b.width,h:b.height}};});
   expect(shape.opacity).toBe('0');expect(shape.input).toEqual(shape.label);expect(shape.label.w).toBeCloseTo(36,3);expect(shape.label.h).toBeCloseTo(36,3);
   await input.focus();await expect(input).toBeFocused();await page.screenshot({path:info.outputPath(`custom-color-${viewport.width}.png`)});
   await input.fill('#123abc');await expectBoardSynced(page,30_000);
   await expect.poll(async()=> (await canonicalBoardSnapshot(api,token,boardId)).objects.find(o=>o.id==='menu-edge')?.style.stroke).toBe('#123ABC');
   await page.keyboard.press('Escape');await page.reload();await expectBoardSynced(page,30_000);
   expect((await canonicalBoardSnapshot(api,token,boardId)).objects.find(o=>o.id==='menu-edge')?.style.stroke).toBe('#123ABC');
   for(const height of [viewport.height,500]){
    await page.setViewportSize({width:viewport.width,height});
    await page.getByTestId('board-zoom-menu').click();const content=page.getByTestId('board-zoom-content');await expect(content).toBeVisible();
    const side=await content.getAttribute('data-side');
    if(side!=='top'&&side!=='bottom'&&side!=='left'&&side!=='right')throw new Error(`INVALID_ZOOM_MENU_SIDE:${side}`);
    const directions:Record<'top'|'bottom'|'left'|'right',string>={top:'above',bottom:'below',left:'left',right:'right'};
    const direction=directions[side];await expect(page.getByTestId('board-zoom-submenu-chevron')).toHaveAttribute('data-direction',direction);
    await checkAllCues(page);records.push({phase:'zoom-placement',viewport:{width:viewport.width,height},side,direction});
    await page.screenshot({path:info.outputPath(`zoom-${viewport.width}-${height}.png`)});
    await page.keyboard.press('Escape');await expect(content).toBeHidden();
   }
   expect(posts).toBe(1);records.push({phase:'runtime-after',...await verifyRuntimeIdentity(api,source,await chunks())});
  }catch(error){primary=error;try{await page.screenshot({path:info.outputPath('menu-primary-failure.png')});}catch(error){secondary.push(error);}}
  finally{
   if(boardId&&token)try{await deleteOwnedConnectorFixture(api,token,boardId,F.userId,title);}catch(error){secondary.push(error);}
   try{const path=info.outputPath('menu-layout.json');await writeFile(path,JSON.stringify({source,viewport,status:primary||secondary.length?'failed':'passed',records},null,2),{mode:0o600});await info.attach('menu-layout',{path,contentType:'application/json'});}catch(error){secondary.push(error);}
  }
  if(primary){if(secondary.length)throw new AggregateError([primary,...secondary],'MENU_PRIMARY_AND_CLEANUP_FAILURE');throw primary;}
  if(secondary.length)throw new AggregateError(secondary,'MENU_CLEANUP_FAILURE');
 });

 test(`actual Board shared sticky fill is atomic and durable at ${viewport.width}px`,async({page,request:api},info)=>{
  test.setTimeout(180_000);
  await page.setViewportSize(viewport);
  const source=runtimeSourceIdentity(),chunks=observeRuntimeChunks(page);
  const token=await boardLogin(page),title=`Shared sticky appearance ${viewport.width}`;
  const boardId=await createAcceptanceBoard(api,token,title);
  const notes=[
   {...object('shared-a','sticky',100,180,'Shared A',140,100),style:{fill:STICKY_COLOR_PRESETS.pink}},
   {...object('shared-b','sticky',310,180,'Shared B',140,100),style:{fill:STICKY_COLOR_PRESETS.blue}},
  ];
  const fillValues=async()=>{
   const snapshot=await canonicalBoardSnapshot(api,token,boardId);
   return notes.map(note=>snapshot.objects.find(item=>item.id===note.id)?.style.fill);
  };
  const originals=notes.map(note=>note.style.fill);
  const replacement=notes.map(()=>STICKY_COLOR_PRESETS.yellow);
  try{
   await operate(api,token,boardId,createCommands(notes));
   await page.goto(`/studio/board/${boardId}`);
   await expectBoardSynced(page,30_000);
   await verifyRuntimeIdentity(api,source,await chunks());
   await page.getByTestId('board-zoom-fit-board').click();
   await selectAll(page,2);
   await expect(page.getByTestId('board-layout-quick-align-left')).toBeVisible();
   const style=page.getByTestId('board-selection-shared-style');
   await expect(style).toBeEnabled();
   await style.click();
   const palette=page.getByTestId('board-selection-shared-fill');
   await expect(palette).toBeVisible();
   await expect(palette.locator('button[aria-pressed="true"]')).toHaveCount(0);
   const yellow=palette.locator('button[aria-pressed]').first();
   await expect(yellow).toHaveAccessibleName(new RegExp(STICKY_COLOR_PRESETS.yellow,'i'));
   await page.mouse.move(4,120);
   await page.screenshot({path:info.outputPath(`multi-sticky-mixed-${viewport.width}.png`),animations:'disabled'});
   expect(await fillValues()).toEqual(originals);
   await yellow.click();
   await expectBoardSynced(page,30_000);
   await expect.poll(fillValues).toEqual(replacement);
   await expect(page.getByTestId('board-a11y-selection-announcement')).toHaveText('已选择 2 个对象');
   await expect(yellow).toHaveAttribute('aria-pressed','true');
   await page.mouse.move(4,120);
   await page.screenshot({path:info.outputPath(`multi-sticky-updated-${viewport.width}.png`),animations:'disabled'});

   await page.keyboard.press('Escape');
   const commandKey=process.platform==='darwin'?'Meta':'Control';
   const editor=page.getByTestId('collaborative-editor');
   await editor.press(`${commandKey}+z`);
   await expectBoardSynced(page,30_000);
   await expect.poll(fillValues).toEqual(originals);
   await editor.press(`${commandKey}+Shift+z`);
   await expectBoardSynced(page,30_000);
   await expect.poll(fillValues).toEqual(replacement);
   await page.reload();
   await expectBoardSynced(page,30_000);
   await selectAll(page,2);
   await style.click();
   await expect(yellow).toHaveAttribute('aria-pressed','true');
   expect(await fillValues()).toEqual(replacement);
   const sharedShape=page.getByTestId('board-selection-shared-shape');
   const variants=async()=>{
    const {objects}=await canonicalBoardSnapshot(api,token,boardId);
    return notes.map(note=>{
     const value=objects.find(item=>item.id===note.id)!;
     const thinking=value.extensionData?.thinkingInput as {sticky?:{variant?:string}}|undefined;
     return {variant:thinking?.sticky?.variant??null,width:value.geometry.width,height:value.geometry.height};
    });
   };
   const originalVariants=await variants();
   await sharedShape.getByRole('button',{name:'圆形便利贴',exact:true}).click();
   await expectBoardSynced(page,30_000);
   await expect.poll(variants).toEqual(notes.map(()=>({variant:'circle',width:180,height:180})));
   await page.mouse.move(4,120);
   await page.screenshot({path:info.outputPath(`multi-sticky-rounded-${viewport.width}.png`),animations:'disabled'});
   await page.keyboard.press('Escape');
   await editor.press(`${commandKey}+z`);
   await expectBoardSynced(page,30_000);
   await expect.poll(variants).toEqual(originalVariants);
   expect(await fillValues()).toEqual(replacement);
   await page.getByTestId('board-selection-shared-text').click();
   await expect(page.getByTestId('board-tool-popover')).toBeVisible();
   await page.screenshot({path:info.outputPath(`multi-sticky-text-${viewport.width}.png`),animations:'disabled'});
   await page.keyboard.press('Escape');
   const identity=await verifyRuntimeIdentity(api,source,await chunks());
   const path=info.outputPath('shared-sticky.json');
   await writeFile(path,JSON.stringify({identity,viewport,originals,replacement,undoRestoredBoth:true,reloadRetainedBoth:true,sharedShapeUndoRestoredBoth:true},null,2),{mode:0o600});
   await info.attach('shared-sticky',{path,contentType:'application/json'});
  }finally{
   await deleteOwnedConnectorFixture(api,token,boardId,F.userId,title);
  }
 });
}
