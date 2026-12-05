import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { createOwnedSurvey, createSurveyOrganization, ownedSurveyApi, ownedSurveyIdentity, surveyAccountFixture, switchSurveyOrganization } from "./support/survey-owned-organization";

const TEMPLATE_TITLE = "会议反馈调查";

test("题目原位编辑后真实保存并在刷新后恢复显示", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  await page.setViewportSize({ width: 1586, height: 992 });
  await page.goto("/studio/survey?tab=modules");
  const template = page.locator("article").filter({ has: page.getByRole("heading", { name: TEMPLATE_TITLE, exact: true }) });
  await template.getByRole("button", { name: "使用并创建问卷" }).click();
  const canvas = page.getByRole("region", { name: "问卷设计画布" });
  const titleButton = canvas.getByRole("button", { name: "编辑第 1 题：会议名称" });
  await expect(titleButton).toBeVisible();
  await expect(canvas.getByRole("textbox", { name: "问题内容", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "单选", exact: true })).not.toHaveCSS("background-color", "rgb(32, 31, 29)");
  for (const area of [page.getByRole("navigation", { name: "问卷工作流" }), page.getByTestId("survey-designer-toolbox"), page.getByTestId("survey-designer-settings")]) {
    for (const button of await area.getByRole("button").all()) {
      await expect(button).not.toHaveCSS("background-color", "rgb(32, 31, 29)");
    }
  }
  await expect(page.getByRole("button", { name: "试填问卷", exact: true })).not.toHaveCSS("background-color", "rgb(32, 31, 29)");
  const number = titleButton.locator("..").locator("span").last();
  const numberBounds = await number.boundingBox();
  const titleBounds = await titleButton.boundingBox();
  expect(numberBounds && titleBounds && Math.abs(numberBounds.y - titleBounds.y)).toBeLessThan(12);
  await titleButton.click();
  const title = canvas.getByRole("textbox", { name: "问题内容", exact: true });
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute("rows", "1");
  expect((await title.boundingBox())?.height).toBeLessThan(44);
  const saved = page.waitForResponse(response => response.url().endsWith("/source") && response.request().method() === "PUT");
  await title.fill("本次会议名称");
  await page.getByLabel("问卷名称", { exact: true }).click();
  await expect(canvas.getByRole("textbox", { name: "问题内容", exact: true })).toHaveCount(0);
  expect((await saved).ok()).toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath("survey-paper-reading.png"), fullPage: true });
  await page.reload();
  await expect(canvas.getByRole("button", { name: "编辑第 1 题：本次会议名称" })).toBeVisible();
  await canvas.getByRole("button", { name: "编辑第 1 题：本次会议名称" }).click();
  await page.screenshot({ path: testInfo.outputPath("survey-paper-editing.png"), fullPage: true });
  await title.fill("请描述本次会议中目标达成、团队沟通与行动落实的具体情况。".repeat(8));
  for (const width of [768, 375]) {
    await page.setViewportSize({ width, height: 992 });
    await expect(canvas.getByRole("textbox", { name: "问题内容", exact: true })).toBeVisible();
    await expect.poll(() => title.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    const editBounds = await title.boundingBox();
    const narrowNumberBounds = await title.locator("..").locator("span").last().boundingBox();
    expect(narrowNumberBounds && editBounds && Math.abs(narrowNumberBounds.y - editBounds.y)).toBeLessThan(12);
    await expect(page.getByRole("button", { name: "发布回收", exact: true })).toBeVisible();
    const documentWidth = await page.locator("body").evaluate(element => element.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`survey-paper-${width}.png`), fullPage: true });
  }
  const mobileHeight = (await title.boundingBox())!.height;
  await page.setViewportSize({ width: 1586, height: 992 });
  await expect.poll(async () => (await title.boundingBox())!.height).toBeLessThan(mobileHeight);
  await expect.poll(() => title.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
});

test('AI 提案先校对再应用并保存为 Markdown',async({page},testInfo)=>{
 test.setTimeout(120000);await loginAsAdmin(page);await page.goto('/studio/survey');
 await page.getByTestId('survey-create-primary').click();
 await page.getByLabel('问卷名称').fill('AI 校对验收');
 await page.getByLabel('添加标签',{exact:true}).fill('客户调研');await page.getByLabel('添加标签',{exact:true}).press('Enter');
 await page.getByRole('radio',{name:/AI智能创建/}).check();
 await page.screenshot({path:testInfo.outputPath('survey-create-dialog.png'),fullPage:true});
 await page.getByRole('button',{name:'下一步',exact:true}).click();
 await expect(page).toHaveURL(/\/studio\/survey\/new\/import\?draft=/);
 const composer=page.getByTestId('survey-intake-composer');
 await expect(composer.getByLabel('问卷需求')).toBeVisible();
 await expect(composer.getByRole('button',{name:'添加文件',exact:true})).toBeVisible();
 await expect(composer.getByRole('button',{name:'语音输入',exact:true})).toBeVisible();
 await expect(composer.getByRole('button',{name:'选择已保存录音',exact:true})).toBeVisible();
 await expect(page.getByText(/可直接在本页语音输入/)).toHaveCount(0);
 await page.getByLabel('问卷需求').fill('调查客户最近一次使用体验');
 for(const width of [1280,768,375]){
   await page.setViewportSize({width,height:width===375?812:1000});
   const input=composer.getByRole('textbox',{name:'问卷需求'});
   await input.focus();
   await expect(input).toBeFocused();
   expect(await composer.evaluate(el=>getComputedStyle(el).boxShadow)).toContain('inset');
   expect(await input.evaluate(el=>getComputedStyle(el).boxShadow)).toMatch(/0px 0px 0px 0px/);
   const bounds=await composer.boundingBox();expect(bounds).not.toBeNull();
   for(const label of ['添加文件','语音输入','选择已保存录音']){
     const action=await composer.getByRole('button',{name:label,exact:true}).boundingBox();expect(action).not.toBeNull();
     expect(action!.x).toBeGreaterThanOrEqual(bounds!.x);expect(action!.x+action!.width).toBeLessThanOrEqual(bounds!.x+bounds!.width+1);
     expect(action!.y+action!.height).toBeLessThanOrEqual(bounds!.y+bounds!.height+1);
   }
   if(width===375){
     const generate=page.getByRole('button',{name:'生成问卷',exact:true});
     await generate.scrollIntoViewIfNeeded();
     const action=await generate.boundingBox();
     const mobileNav=await page.getByRole('navigation',{name:'主导航（移动端）'}).boundingBox();
     expect(action&&mobileNav&&action.y+action.height<=mobileNav.y).toBeTruthy();
   }
   expect(await page.locator('body').evaluate(element=>element.scrollWidth)).toBeLessThanOrEqual(width);
   await page.screenshot({path:testInfo.outputPath(`survey-intake-${width}.png`),fullPage:true});
   const fileButton=composer.getByRole('button',{name:'添加文件',exact:true});
   await fileButton.focus();await expect(fileButton).toBeFocused();
   await page.screenshot({path:testInfo.outputPath(`survey-toolbar-focus-${width}.png`),fullPage:true});
   await fileButton.evaluate(el=>(el as HTMLElement).blur());
   await expect(input).not.toBeFocused();
   await page.screenshot({path:testInfo.outputPath(`survey-blurred-${width}.png`),fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});
 await composer.getByRole('button',{name:'添加文件',exact:true}).focus();
 await expect(composer.getByRole('button',{name:'添加文件',exact:true})).toBeFocused();
 await page.screenshot({path:testInfo.outputPath('survey-ai-import-step.png'),fullPage:true});
 await page.getByLabel('问卷需求').fill('调查客户最近一次使用体验');
 // Real browser capture + deterministic loopback ASR: this is not human/provider evidence.
 const importUrl=page.url();
 await page.evaluate(()=>{
   const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   (window as unknown as {surveyMicTracks:MediaStreamTrack[]}).surveyMicTracks=[];
   navigator.mediaDevices.getUserMedia=async constraints=>{
     const stream=await capture(constraints);
     (window as unknown as {surveyMicTracks:MediaStreamTrack[]}).surveyMicTracks.push(...stream.getTracks());
     return stream;
   };
 });
 await expect(page.getByRole('link',{name:'开始录音'})).toHaveCount(0);
 await page.getByRole('button',{name:'语音输入',exact:true}).click();
 await expect(page.getByRole('button',{name:'停止并追加文字'})).toBeVisible();
 await expect(page.getByRole('button',{name:'生成问卷',exact:true})).toBeDisabled();
 await expect.poll(()=>page.getByLabel('问卷需求').inputValue()).toContain(FULLSTACK_E2E.asrTranscriptPrefix);
 expect(page.url()).toBe(importUrl);
 await page.screenshot({path:testInfo.outputPath('survey-inline-recording.png'),fullPage:true});
 await page.getByRole('button',{name:'停止并追加文字'}).click();
 await expect(page.getByRole('button',{name:'生成问卷',exact:true})).toBeEnabled({timeout:30000});
 await expect.poll(()=>page.evaluate(()=>{
   const tracks=(window as unknown as {surveyMicTracks:MediaStreamTrack[]}).surveyMicTracks;
   return tracks.length>0&&tracks.every(track=>track.readyState==='ended');
 })).toBe(true);
 const settled=await page.getByLabel('问卷需求').inputValue();
 expect(settled).toContain('调查客户最近一次使用体验');
 expect(settled).toContain(FULLSTACK_E2E.asrTranscriptPrefix);
 expect(page.url()).toBe(importUrl);
 await page.getByLabel('问卷需求').fill(settled+'\n补充关注易用性');

 const fileChooser=page.waitForEvent('filechooser');
 await composer.getByRole('button',{name:'添加文件',exact:true}).press('Enter');
 await (await fileChooser).setFiles({name:'研究目标.md',mimeType:'text/markdown',buffer:Buffer.from('研究软件用户近期的真实产品体验')});
 await expect(page.getByText(/研究目标.md/)).toBeVisible();
 await page.getByRole('button',{name:'生成问卷',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Markdown 预览与校对'});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByLabel('AI 提案 Markdown')).toHaveValue(/#/);
 await dialog.getByLabel('AI 提案 Markdown').fill('# AI 校对验收\n\n## feedback [open]\n请描述具体建议\n');
 const savedSource=page.waitForResponse(response=>response.url().endsWith('/source')&&response.request().method()==='PUT');
 await dialog.getByRole('button',{name:'应用到问卷',exact:true}).click();
 await expect(page.getByRole('region',{name:'问卷设计画布'})).toContainText('请描述具体建议');
 await expect(page.getByLabel('问卷 Markdown',{exact:true})).toHaveCount(0);
 await page.screenshot({path:testInfo.outputPath('survey-ai-applied-designer.png'),fullPage:true});
 expect((await savedSource).ok()).toBeTruthy();
 await page.reload();await expect(page.getByRole('region',{name:'问卷设计画布'})).toContainText('请描述具体建议');
});

test('问卷 inline 语音权限拒绝与设备缺失保留原文可重试',async({page})=>{
 test.setTimeout(120000);await loginAsAdmin(page);
 const draft=encodeURIComponent(JSON.stringify({name:'语音失败恢复',tags:[]}));
 for(const failure of [{name:'NotAllowedError',message:'麦克风权限被拒绝'},{name:'NotFoundError',message:'没有找到可用的麦克风设备'}]){
   await page.goto('/studio/survey/new/import?draft='+draft);
   const url=page.url();await page.getByLabel('问卷需求').fill('保留手动输入');
   // Explicit browser fault injection: not evidence of real denied hardware.
   await page.evaluate(name=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('controlled capture failure',name);};},failure.name);
   await page.getByRole('button',{name:'语音输入',exact:true}).click();
   await expect(page.getByTestId('itv-voice-input').getByRole('alert')).toContainText(failure.message,{timeout:30000});
   await expect(page.getByLabel('问卷需求')).toHaveValue('保留手动输入');
   await expect(page.getByRole('button',{name:'生成问卷',exact:true})).toBeEnabled();
   await expect(page.getByRole('button',{name:'语音输入',exact:true})).toBeEnabled();
   expect(page.url()).toBe(url);
 }
});

test('紧凑问卷输入与发布设置在桌面平板手机保持可操作',async({page},testInfo)=>{
 test.setTimeout(120000);await loginAsAdmin(page);
 const draft=encodeURIComponent(JSON.stringify({name:'紧凑布局验收',tags:[]}));
 await page.goto('/studio/survey/new/import?draft='+draft);
 await page.getByLabel('问卷需求').fill('调查客户最近一次使用体验，关注易用性与改进机会。');
 for(const width of [1280,768,375]){
   await page.setViewportSize({width,height:width===375?812:1000});
   const input=page.getByRole('textbox',{name:'问卷需求'});await input.focus();await expect(input).toBeFocused();
   const composer=page.getByTestId('survey-intake-composer');
   expect(await composer.evaluate(el=>getComputedStyle(el).boxShadow)).toContain('inset');
   const generate=page.getByRole('button',{name:'生成问卷',exact:true});await expect(generate).toBeEnabled();
   await generate.scrollIntoViewIfNeeded();
   if(width===375){
     const action=await generate.boundingBox();const bar=await generate.locator('..').boundingBox();
     expect(action&&bar&&Math.abs(action.width-bar.width)<=1).toBeTruthy();
     const nav=await page.getByRole('navigation',{name:'主导航（移动端）'}).boundingBox();
     expect(action&&nav&&action.y+action.height<=nav.y).toBeTruthy();
   }else{
     const primary=page.getByRole('button',{name:'生成问卷',exact:true});
     const action=await primary.boundingBox();const bar=await primary.locator('..').boundingBox();
     expect(action&&bar&&action.width<bar.width).toBeTruthy();
   }
   expect(await page.locator('body').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(width);
   await page.screenshot({path:testInfo.outputPath(`survey-compact-input-${width}.png`),fullPage:true});
 }
 await page.setViewportSize({width:1280,height:1000});await page.goto('/studio/survey?tab=modules');
 const template=page.locator('article').filter({has:page.getByRole('heading',{name:TEMPLATE_TITLE,exact:true})});
 await template.getByRole('button',{name:'使用并创建问卷'}).click();
 await expect(page.getByRole('region',{name:'问卷设计画布'})).toBeVisible();
 await page.locator('header').getByRole('button',{name:'发布回收',exact:true}).click();
 await expect(page.getByRole('heading',{name:'发布与回收',exact:true})).toBeVisible();
 for(const width of [1280,768,375]){
   await page.setViewportSize({width,height:width===375?812:1000});
   const start=page.getByRole('button',{name:'开始回收',exact:true});await expect(start).toBeEnabled();await start.scrollIntoViewIfNeeded();
   await expect(page.getByLabel('匿名填写',{exact:true})).toBeChecked();
   if(width===375){
     const action=await start.boundingBox();const bar=await start.locator('..').boundingBox();
     expect(action&&bar&&Math.abs(action.width-bar.width)<=1).toBeTruthy();
     const nav=await page.getByRole('navigation',{name:'主导航（移动端）'}).boundingBox();
     expect(action&&nav&&action.y+action.height<=nav.y).toBeTruthy();
   }else{
     const action=await start.boundingBox();const bar=await start.locator('..').boundingBox();
     expect(action&&bar&&action.width<bar.width).toBeTruthy();
   }
   expect(await page.locator('body').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(width);
   await page.screenshot({path:testInfo.outputPath(`survey-compact-publish-${width}.png`),fullPage:true});
 }
});

test('R1 问卷体验：空列表单一主入口与创建键盘校验',async({page},testInfo)=>{
 test.setTimeout(120000);
 const fixture=surveyAccountFixture();
 try {
 const account=fixture.seed();
 const identityResponse=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/identity/me')&&response.request().method()==='GET');
 await page.goto('/login');
 await page.getByTestId('login-email').fill(account.email);
 await page.getByTestId('login-password').fill(account.password);
 await page.getByTestId('login-submit').click();
 await expect(page).toHaveURL(/\/home$/);
 // Read a fresh authenticated response after login navigation; Chromium may release
 // response bodies from the old document during that navigation.
 const identityUrl=(await identityResponse).url(),api=ownedSurveyApi(page,identityUrl);
 const authenticated=await ownedSurveyIdentity(page,identityUrl,account.orgId) as {org:{id:string};orgRole:string};
 expect(authenticated.org.id).toBe(account.orgId);expect(authenticated.orgRole).toBe('admin');
 // Never delete the shared org's surveys: another worker may be publishing them.
 // Keep a foreign sentinel, and exercise the real delete UI on our own survey only.
 const foreign=await createOwnedSurvey(page,identityUrl,`R1 foreign sentinel ${testInfo.testId}`);
 const foreignBefore=await api(`/surveys/${foreign.id}`);
 const ownedOrg=await createSurveyOrganization(page,identityUrl);
 expect(ownedOrg).not.toBe(authenticated.org.id);
 const ownedIdentity=await ownedSurveyIdentity(page,identityUrl,ownedOrg);
 expect(ownedIdentity.org.id).toBe(ownedOrg);expect(ownedIdentity.orgRole).toBe('admin');
 const owned=await createOwnedSurvey(page,identityUrl,'R1 owned deletion fixture');
 const loaded=page.waitForResponse(response=>/\/surveys$/.test(response.url())&&response.request().method()==='GET');
 await page.goto('/studio/survey');const response=await loaded;expect(response.ok()).toBeTruthy();
 // The observed GET can belong to the document replaced by goto. Read its URL
 // through the authenticated request context, whose body survives navigation.
 const surveys=await api('/surveys') as {id:string}[];
 expect(surveys.map(survey=>survey.id)).toEqual([owned.id]);
 for(const survey of surveys){
   const card=page.getByTestId(`survey-card-${survey.id}`);await card.getByRole('button',{name:/更多操作：/}).click();
   page.once('dialog',dialog=>dialog.accept());
   const removed=page.waitForResponse(result=>result.url().includes(`/surveys/${survey.id}`)&&result.request().method()==='DELETE');
   await page.getByRole('menuitem',{name:'删除问卷',exact:true}).click();expect((await removed).ok()).toBeTruthy();await expect(card).toHaveCount(0);
 }
 await expect(page.getByRole('heading',{name:'还没有问卷',exact:true})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('r1-empty-list.png'),fullPage:true});
 await expect(page.getByRole('button',{name:'新建问卷',exact:true})).toHaveCount(1);
 const create=page.getByTestId('survey-create-primary');await create.focus();await create.press('Enter');
 const dialog=page.getByRole('dialog',{name:'新建问卷',exact:true});
 await expect(dialog.getByLabel('问卷名称',{exact:true})).toBeFocused();
 await expect(dialog.getByRole('button',{name:'下一步',exact:true})).toBeDisabled();
 await dialog.getByLabel('问卷名称',{exact:true}).fill('R1 合成问卷');
 await expect(dialog.getByRole('button',{name:'下一步',exact:true})).toBeEnabled();
 await dialog.getByRole('button',{name:'取消',exact:true}).click();await expect(dialog).toHaveCount(0);
 await expect(create).toBeFocused();
 await page.screenshot({path:testInfo.outputPath('r1-cancel-focus.png'),fullPage:true});
 await create.press('Enter');await dialog.getByLabel('问卷名称',{exact:true}).press('Escape');
 await expect(dialog).toHaveCount(0);await expect(create).toBeFocused();
 await create.press('Enter');await dialog.getByLabel('问卷名称',{exact:true}).fill('R1 成功导航');
 await dialog.getByRole('radio',{name:/AI智能创建/}).check();
 await dialog.getByRole('button',{name:'下一步',exact:true}).click();
 await expect(page).toHaveURL(/\/studio\/survey\/new\/import\?draft=/);
 await expect(page.getByLabel('问卷需求')).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('r1-created-ai-entry.png'),fullPage:true});
 await switchSurveyOrganization(page,identityUrl,authenticated.org.id);
 expect(await api(`/surveys/${foreign.id}`)).toEqual(foreignBefore);
 } finally { try { await page.close(); } finally { fixture.cleanup(); } }
});

test('R1 问卷体验：读取失败后直接重选同一文件保留原文',async({page},testInfo)=>{
 test.setTimeout(120000);await loginAsAdmin(page);
 await page.goto('/studio/survey/new/import?draft='+encodeURIComponent(JSON.stringify({name:'R1 文件重试',tags:[]})));
 await page.getByLabel('问卷需求').fill('保留手动输入的研究目标');
 await page.evaluate(()=>{
   const read=FileReader.prototype.readAsDataURL;let attempts=0;
   FileReader.prototype.readAsDataURL=function(blob:Blob){
     attempts++;if(attempts===1){setTimeout(()=>this.dispatchEvent(new ProgressEvent('error')),0);return;}
     return read.call(this,blob);
   };
 });
 const source=testInfo.outputPath('r1-source.md');await mkdir(dirname(source),{recursive:true});await writeFile(source,'合成研究资料：关注最近一次使用体验。');
 const select=async()=>{const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'添加文件',exact:true}).click();await(await chooser).setFiles(source);};
 await select();await expect(page.getByRole('region',{name:'AI 问卷生成'}).getByRole('alert')).toHaveText('文件读取失败，请重新选择。');
 await page.screenshot({path:testInfo.outputPath('r1-file-read-error.png'),fullPage:true});
 await select();await expect(page.getByRole('button',{name:'移除文件 r1-source.md',exact:true})).toBeVisible();
 await expect(page.getByLabel('问卷需求')).toHaveValue('保留手动输入的研究目标');
 await expect(page.getByRole('region',{name:'AI 问卷生成'}).getByRole('alert')).toHaveCount(0);
 await page.screenshot({path:testInfo.outputPath('r1-file-reselected.png'),fullPage:true});
});

test('R2 问卷体验：自动保存保留标题焦点并可刷新恢复',async({page},testInfo)=>{
 test.setTimeout(120000);await loginAsAdmin(page);await page.request.get('/studio/survey/ux-route-warmup/design');await page.goto('/studio/survey?tab=modules');
 const template=page.locator('article').filter({has:page.getByRole('heading',{name:TEMPLATE_TITLE,exact:true})});
 await template.getByRole('button',{name:'使用并创建问卷'}).click();
 const title=page.getByRole('textbox',{name:'问卷名称',exact:true});await expect(title).toBeVisible();
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/surveys/*/source',async route=>{
   if(route.request().method()!=='PUT'){await route.continue();return;}
   const response=await route.fetch();await gate;await route.fulfill({response});
 });
 try{
   await title.fill('R2 自动保存后恢复的问卷');await expect(page.getByText('正在自动保存…',{exact:true})).toBeVisible();
   await expect(title).toBeFocused();await page.screenshot({path:testInfo.outputPath('r2-saving-focus.png'),fullPage:true});
 }finally{release();}
 await expect(page.getByText('正在自动保存…',{exact:true})).toHaveCount(0);await expect(title).toBeFocused();
 await page.unroute('**/surveys/*/source');await page.reload();
 await expect(page.getByRole('textbox',{name:'问卷名称',exact:true})).toHaveValue('R2 自动保存后恢复的问卷');
 await page.screenshot({path:testInfo.outputPath('r2-refreshed-title.png'),fullPage:true});
});

test('R3 问卷体验：生成失败重试与取消保留原文且未应用提案',async({page},testInfo)=>{
 test.setTimeout(120000);await loginAsAdmin(page);
 await page.goto('/studio/survey/new/import?draft='+encodeURIComponent(JSON.stringify({name:'R3 异常恢复',tags:[]})));
 const input=page.getByLabel('问卷需求');const original='保留原文：了解最近一次会议的改进机会';await input.fill(original);
 let attempts=0;let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 let finished!:()=>void;const lateFinished=new Promise<void>(resolve=>{finished=resolve;});
 await page.route('**/surveys/markdown-proposals',async route=>{
   attempts++;if(attempts===1){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'controlled unavailable'})});return;}
   const delayed=attempts===2;if(delayed)await gate;
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({markdown:'# R3 合成提案\n\n## recent [open]\n请描述最近一次体验\n',execution:{id:'85f6e172-8b43-4a75-a917-0e91742d1e8c',provider:'controlled-test',modelId:'synthetic',generatedAt:'2026-09-28T00:00:00.000Z'},source:{kind:'text',sha256:'a'.repeat(64)}})}).catch(()=>{});if(delayed)finished();
 });
 const generate=page.getByRole('button',{name:'生成问卷',exact:true});await generate.click();
 await expect(page.getByRole('region',{name:'AI 问卷生成'}).getByRole('alert')).toContainText('生成失败');await expect(input).toHaveValue(original);
 await page.screenshot({path:testInfo.outputPath('r3-generation-error.png'),fullPage:true});
 try{await generate.click();await expect(page.getByRole('button',{name:'正在生成…',exact:true})).toBeDisabled();
 await expect.poll(()=>attempts).toBe(2);await page.getByRole('button',{name:'取消生成',exact:true}).click();await expect(generate).toBeEnabled();await expect(input).toHaveValue(original);
 }finally{release();}
 await lateFinished;await expect(page.getByRole('dialog',{name:'Markdown 预览与校对'})).toHaveCount(0);
 await generate.click();const preview=page.getByRole('dialog',{name:'Markdown 预览与校对'});await expect(preview).toBeVisible();
 await expect(page).toHaveURL(/\/new\/import/);await preview.getByRole('button',{name:'返回输入',exact:true}).click();
 await expect(preview).toHaveCount(0);await expect(input).toHaveValue(original);
 await page.screenshot({path:testInfo.outputPath('r3-recovered-input.png'),fullPage:true});
});

test('R4 问卷体验：长需求在手机平板桌面保持单层输入与键盘工具入口',async({page},testInfo)=>{
 test.setTimeout(120000);await loginAsAdmin(page);
 await page.goto('/studio/survey/new/import?draft='+encodeURIComponent(JSON.stringify({name:'R4 长内容',tags:[]})));
 const text='了解用户最近一次使用体验、主要困难与下一步改进建议。'.repeat(240);
 const input=page.getByRole('textbox',{name:'问卷需求'});await input.fill(text);
 for(const width of [375,768,1280]){
   await page.setViewportSize({width,height:width===375?812:1000});await input.focus();await expect(input).toBeFocused();
   await expect(input).toHaveValue(text);await expect(input).toHaveCSS('border-top-width','0px');
   await input.press('Tab');await expect(page.getByRole('button',{name:'添加文件',exact:true})).toBeFocused();
   const composer=page.getByTestId('survey-intake-composer');
   for(const label of ['添加文件','语音输入','选择已保存录音'])await expect(composer.getByRole('button',{name:label,exact:true})).toBeVisible();
   const generate=page.getByRole('button',{name:'生成问卷',exact:true});await expect(generate).toBeEnabled();await generate.scrollIntoViewIfNeeded();
   expect(await page.locator('body').evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(width);
   if(width===375){const action=await generate.boundingBox();const nav=await page.getByRole('navigation',{name:'主导航（移动端）'}).boundingBox();expect(action&&nav&&action.y+action.height<=nav.y).toBeTruthy();}
   await page.screenshot({path:testInfo.outputPath(`r4-long-input-${width}.png`),fullPage:true});
 }
});

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.adminEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.adminPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

function question(page: Page, title: string): Locator {
  return page.getByRole("group", { name: title });
}

async function answerPublishedSurvey(page: Page) {
  await expect(page.getByRole("heading", { name: TEMPLATE_TITLE })).toBeVisible();
  await page.getByRole("textbox", { name: "会议名称" }).fill("季度产品复盘会");
  await page.getByLabel("会议日期").fill("2026-09-21");

  for (const title of [
    "会议目标和议程清晰。",
    "会议内容与我的工作相关。",
    "参会者有足够机会表达意见。",
    "会后行动项、负责人和时间明确。",
  ]) {
    await question(page, title).getByRole("radio").nth(3).check();
  }
  await question(page, "会议时长是否合适？")
    .getByLabel("合适", { exact: true })
    .check();
  await page
    .getByRole("textbox", { name: "下次会议最值得改进的地方是什么？" })
    .fill("减少状态同步，预留更多决策时间。");

  await page.getByRole("button", { name: "提交答卷" }).click();
  await expect(page.getByRole("status")).toHaveText("提交成功，感谢您的参与。");
}

test("用户可从模板完整走通创建、发布、答题、查看答卷和正式报告", async ({
  page,
  browser,
},testInfo) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  await page.setViewportSize({ width: 1586, height: 992 });

  await page.goto("/studio/survey");
  await expect(page.getByRole("heading", { name: "问卷", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "问卷二级导航" })).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("survey-home-desktop.png"),fullPage:true});
  await page.getByRole("link", { name: "问卷模板", exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/survey\?tab=modules$/);
  await page.screenshot({path:testInfo.outputPath("survey-template-library.png"),fullPage:true});

  const template = page.locator("article").filter({
    has: page.getByRole("heading", { name: TEMPLATE_TITLE, exact: true }),
  });
  await expect(template).toContainText("8 道题目");
  await template.getByRole("button", { name: "使用并创建问卷" }).click();
  await expect(page).toHaveURL(/\/studio\/survey\/[0-9a-f-]+\/design$/);
  const createdSurveyId = new URL(page.url()).pathname.split("/")[3];

  await expect(page.getByLabel("问卷名称")).toHaveValue(TEMPLATE_TITLE);
  await page.getByRole("button", { name: "题目大纲", exact: true }).click();
  const outline = page.getByRole("dialog", { name: "题目大纲" });
  await expect(outline.getByText("题目目录 · 8")).toBeVisible();
  await expect(outline.getByText("1. 会议名称", { exact: true })).toBeVisible();
  await expect(outline.getByText("2. 会议日期", { exact: true })).toBeVisible();
  await expect(outline.getByText("8. 下次会议最值得改进的地方是什么？", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(outline).toBeHidden();
  await page.screenshot({path:testInfo.outputPath("survey-designer-desktop.png"),fullPage:true});

  await expect(page.getByRole('heading',{name:'AI 智能生成问卷'})).toHaveCount(0);
  await expect(page.getByLabel('问卷 Markdown',{exact:true})).toHaveCount(0);

  await expect(page.getByRole('button',{name:'保存修改',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'使用问卷模板',exact:true})).toHaveCount(0);
  await expect(page.getByText('管理模板库',{exact:true})).toHaveCount(0);
  await expect(page.getByText('所有修改已保存',{exact:true})).toHaveCount(0);
  const publishAction=page.locator('header').getByRole('button',{name:'发布回收',exact:true});
  await expect(publishAction).toBeEnabled();
  await publishAction.hover();
  await expect(publishAction).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.getByLabel('问卷名称').hover();
  // Enabled primary confirmation actions use the shared black/white contrast rule.
  // Becoming enabled can precede Button's color transition completing. Keep
  // both exact final colors in one observation, using the default assertion budget.
  await expect.poll(()=>publishAction.evaluate(element=>({background:getComputedStyle(element).backgroundColor,color:getComputedStyle(element).color})))
    .toEqual({background:'rgb(0, 0, 0)',color:'rgb(255, 255, 255)'});
  // Check the resting paint after moving away from the newly positioned canvas.
  await page.getByLabel('问卷名称').hover();
  await expect(page.locator('[data-survey-inline-edit]').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const autosaved=page.waitForResponse(response=>response.url().endsWith('/source')&&response.request().method()==='PUT');
  await page.getByLabel('问卷名称').fill('会议反馈自动保存');
  expect((await autosaved).ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByLabel('问卷名称')).toHaveValue('会议反馈自动保存');
  const restored=page.waitForResponse(response=>response.url().endsWith('/source')&&response.request().method()==='PUT');
  await page.getByLabel('问卷名称').fill(TEMPLATE_TITLE);
  expect((await restored).ok()).toBeTruthy();
  await page.getByRole('button',{name:'更多操作'}).click();
  await page.getByRole('button',{name:'保存为问卷模板',exact:true}).click();
  const saveTemplateDialog=page.getByRole('dialog',{name:'保存为问卷模板',exact:true});
  await expect(saveTemplateDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'更多操作'}).click();

  await page.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("button", { name: "设计报告模板（可选）" }).click();
  await expect(page.getByText("报告章节 · 4")).toBeVisible();
  await expect(page.getByLabel("报告标题")).toHaveValue("会议反馈调查分析报告");
  await expect(page.getByRole("button", { name: "预览完整报告" })).toBeVisible();

  await page.getByRole("button", { name: "2. 发布回收" }).click();
  await expect(page.getByRole("button", { name: "检查发布条件" })).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath("survey-publish-settings.png"),fullPage:true});
  await page.getByRole("button", { name: "开始回收" }).click();
  await expect(page.getByText(/正在回收 · 0 份答卷/)).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("survey-publish-desktop.png"),fullPage:true});
  const publicUrl = await page.getByLabel("答题链接").inputValue();
  await page.getByRole('button',{name:'生成二维码'}).click();
  await expect(page.getByRole('img',{name:'问卷分享二维码'})).toBeVisible();
  expect(publicUrl).toMatch(/\/surveys\/[A-Za-z0-9._-]+$/);

  const respondentContext = await browser.newContext();
  const respondent = await respondentContext.newPage();
  await respondent.goto(publicUrl);
  await answerPublishedSurvey(respondent);
  await respondentContext.close();

  await page.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("button", { name: "刷新" }).click();
  await expect(page.getByText(/正在回收 · 1 份答卷/)).toBeVisible();
  await page.getByRole("button", { name: "3. 查看答卷" }).click();
  await expect(page.getByText("1 份答卷", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "查看完整答卷" }).click();
  await expect(page.getByRole("region", { name: "答卷详情" })).toContainText(
    "季度产品复盘会",
  );
  await page.screenshot({path:test.info().outputPath('response-workspace-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('region',{name:'答卷详情'})).toContainText('季度产品复盘会');
  await page.screenshot({path:test.info().outputPath('response-workspace-mobile.png'),fullPage:true});
  await page.setViewportSize({width:1440,height:900});

  await page.getByRole("group", { name: "分析报告（可选）" }).locator("summary").click();
  await page.getByRole("button", { name: "生成分析报告" }).click();
  await page.getByRole("button", { name: "生成报告" }).click();
  const report = page.getByTestId("survey-report-document");
  await expect(report).toBeVisible();
  await expect(report).toContainText(`${TEMPLATE_TITLE}分析报告`);
  await expect(report).not.toContainText("草稿");
  await expect(report.getByTestId("survey-section-analysis").first()).toBeVisible();
  await expect(report).toContainText("受访者");
  await report.getByTestId("survey-section-analysis").first().screenshot({ path: test.info().outputPath("single-response-analysis.png") });
  await expect(report.locator("[data-chart] svg").first()).toBeVisible();
  await expect(report.locator("[data-report-block]").filter({ has: page.locator("[data-chart]") }).locator("table")).toHaveCount(0);
  await expect(report.locator("[data-chart] svg").first()).not.toContainText("会议时长是否合适？");
  await report.locator("[data-chart]").first().scrollIntoViewIfNeeded();
  await report.locator("[data-chart]").first().screenshot({ path: test.info().outputPath("template-chart.png") });

  // New answers arrive while the owner keeps the existing report open.
  const secondContext = await browser.newContext();
  const secondRespondent = await secondContext.newPage();
  await secondRespondent.goto(publicUrl);
  await answerPublishedSurvey(secondRespondent);
  await secondContext.close();
  const regenerated = page.waitForResponse(response => response.url().endsWith("/report") && response.request().method() === "POST");
  await page.getByRole("button", { name: "重新生成报告" }).click();
  expect((await regenerated).ok()).toBeTruthy();
  await expect(page.getByText("报告已按最新答卷和报告模板重新生成")).toBeVisible();
  await expect(page.getByTestId("survey-report-generated-at")).toBeVisible();
  await expect(report.locator("[data-chart] svg").first()).toContainText("2");

  await expect(page.getByTestId("survey-report-share-privacy-warning")).toHaveText(
    "纳入分析的样本不足 8 份，无法导出或共享报告",
  );
  await expect(page.getByRole("button", { name: "导出 Word" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "导出 PDF" })).toBeDisabled();

  await page.getByRole("button", { name: "3. 查看答卷" }).click();
  await expect(page.getByText("2 份答卷", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "查看完整答卷" })).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("response-workspace-multiple.png"), fullPage: true });

  await page.getByRole("button", { name: "← 返回列表" }).click();
  await expect(page).toHaveURL(/\/studio\/survey$/);
  // 2026-09-30：问卷卡片统一成标准 ResourceCard（testid `survey-card-<id>`），统计并入副标题「N 个题目 · M 份答卷（有效 K）」
  const persistedSurvey = page.getByTestId(`survey-card-${createdSurveyId}`);
  await expect(persistedSurvey).toContainText("发布中");
  await expect(persistedSurvey).toContainText("8 个题目");
  await expect(persistedSurvey).toContainText("2 份答卷");
  await page.screenshot({path:testInfo.outputPath("survey-home-populated-desktop.png"),fullPage:true});
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "问卷二级导航" })).toBeVisible();
  await expect(persistedSurvey.getByRole("link", { name: TEMPLATE_TITLE, exact: true })).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("survey-home-populated-mobile.png"),fullPage:true});
});

test('空白创建直接进入设计而不经过 AI 导入',async({page})=>{
  await loginAsAdmin(page);
  await page.goto('/studio/survey');
  await page.getByTestId('survey-create-primary').click();
  const creation=page.getByRole('dialog');
  await creation.getByLabel('问卷名称',{exact:true}).fill('空白创建验收');
  await creation.getByRole('radio',{name:/空白创建/}).check();
  await creation.getByRole('button',{name:'下一步'}).click();
  await expect(page).toHaveURL(/\/studio\/survey\/[0-9a-f-]+\/design$/);
  await expect(page.getByRole('region',{name:'问卷设计画布'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'AI 智能生成问卷'})).toHaveCount(0);
  await expect(page.getByLabel('问卷 Markdown',{exact:true})).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath('survey-blank-designer.png'),fullPage:true});
});

test('新建弹窗可从真实模板创建并在刷新后保留名称',async({page})=>{
  await loginAsAdmin(page);await page.goto('/studio/survey');
  await page.getByTestId('survey-create-primary').click();
  const creation=page.getByRole('dialog');
  await creation.getByLabel('问卷名称',{exact:true}).fill('模板弹窗创建验证');
  await creation.getByRole('radio',{name:/从模板创建/}).check();
  await creation.getByLabel('选择问卷模板').selectOption({label:TEMPLATE_TITLE});
  await creation.getByRole('button',{name:'下一步'}).click();
  await expect(page.getByLabel('问卷名称')).toHaveValue('模板弹窗创建验证');
  await expect(page).toHaveURL(/\/studio\/survey\/[0-9a-f-]+\/design$/);
  await page.getByRole("button", { name: "题目大纲", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "题目大纲" }).getByText("题目目录 · 8")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('问卷名称')).toHaveValue('模板弹窗创建验证');
});

test("5840 三轮列表状态验收：真实创建、筛选、失败恢复与窄屏", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.adminEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.adminPassword);
  const loginResponse = page.waitForResponse(response => response.url().endsWith("/auth/login") && response.request().method() === "POST");
  await page.getByTestId("login-submit").click();
  expect((await loginResponse).ok()).toBeTruthy();
  await page.waitForURL(/\/home$/);
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/studio/survey");
  await expect(page.getByRole("status", { name: "问卷数量" })).toBeVisible();
  if (await page.getByTestId("empty").isVisible()) {
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath("5840-empty.png"), fullPage: true });
  }
  const title = `5840 客户体验与长期使用反馈 ${"长内容核对".repeat(15)}`;
  await page.getByTestId("survey-create-primary").click();
  await page.getByLabel("问卷名称", { exact: true }).fill(title);
  await page.getByLabel("添加标签", { exact: true }).fill("5840验收");
  await page.getByLabel("添加标签", { exact: true }).press("Enter");
  const created = page.waitForResponse(response => /\/surveys$/.test(response.url()) && response.request().method() === "POST");
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  const response = await created;
  expect(response.ok()).toBeTruthy();
  const record = await response.json() as { id: string };
  await expect(page).toHaveURL(new RegExp(`/studio/survey/${record.id}/design`));
  await page.goto("/studio/survey");
  const card = page.getByTestId(`survey-card-${record.id}`);
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { level: 2 })).toBeVisible();
  await page.reload();
  await expect(card.getByRole("link", { name: title, exact: true })).toBeVisible();
  const search = page.getByRole("textbox", { name: "搜索问卷" });
  await search.fill("5840 客户体验");
  await page.getByRole("button", { name: /^5840验收/ }).click();
  await expect(page.getByRole("status", { name: "问卷数量" })).toContainText("匹配 1 / 共");
  await page.getByRole("button", { name: "个人菜单", exact: true }).click();
  await page.getByTestId("personal-menu-theme").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(card.getByRole("link", { name: title, exact: true })).toHaveCSS("color",
    await page.getByRole("heading", { name: "问卷", exact: true }).evaluate(element => getComputedStyle(element).color));
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("5840-results-dark.png"), fullPage: true });
  await page.getByRole("button", { name: "个人菜单", exact: true }).click();
  await page.getByTestId("personal-menu-theme").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(card.getByRole("link", { name: title, exact: true })).toHaveCSS("color",
    await page.getByRole("heading", { name: "问卷", exact: true }).evaluate(element => getComputedStyle(element).color));
  for (const width of [1280, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(card).toBeVisible();
    expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath(`5840-results-${width}.png`), fullPage: true });
  }
  await search.fill("5840-零匹配");
  await expect(page.getByText("没有符合筛选条件的问卷")).toBeVisible();
  await expect(page.getByRole("heading", { name: "为该问卷设计报告模板" })).toHaveCount(0);
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("5840-no-results-375.png"), fullPage: true });
  const clear = page.getByRole("button", { name: "清除筛选" });
  await clear.focus(); await clear.press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("5840 客户体验");

  // Only list failure/loading is injected. Login, creation, reload and recovery use the real API.
  await page.route("**/surveys", async route => {
    if (route.request().method() === "GET") await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "问卷服务暂时不可用", code: "SERVICE_UNAVAILABLE" }) });
    else await route.continue();
  });
  await page.reload();
  const retry = page.getByRole("button", { name: "重新加载", exact: true });
  await expect(retry).toBeVisible();
  await search.fill("5840 客户体验");
  await retry.click();
  await expect(retry).toBeEnabled();
  await expect(page.getByTestId("err-survey-library")).toBeVisible();
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("5840-error-375.png"), fullPage: true });
  await page.unroute("**/surveys");
  let releaseList!: () => void;
  const listGate = new Promise<void>(resolve => { releaseList = resolve; });
  await page.route("**/surveys", async route => { await listGate; await route.continue(); });
  await retry.focus(); await retry.press("Enter");
  await expect(page.getByRole("button", { name: "重新加载中…" })).toBeDisabled();
  await expect(page.getByTestId("survey-library-loading")).toBeVisible();
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("5840-loading-375.png"), fullPage: true });
  releaseList();
  await expect(card).toBeVisible();
  await expect(search).toHaveValue("5840 客户体验");
  await expect(search).toBeFocused();
  await expect(page.getByTestId("err-survey-library")).toHaveCount(0);
  await page.unroute("**/surveys");
  await card.getByRole("button", { name: "查看答卷" }).click();
  await expect(page).toHaveURL(new RegExp(`/studio/survey/${record.id}/responses`));
  await expect(page.getByText("没有符合条件的答卷。")).toBeVisible();
  await page.screenshot({ animations: "disabled", path: testInfo.outputPath("5840-response-empty-375.png"), fullPage: true });
});
