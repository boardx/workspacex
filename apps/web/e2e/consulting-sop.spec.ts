import { test,expect,type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const base="/preview/ai-transformation?view=sop";
const snap=async(page:Page,name:string)=>{
  if(!process.env.WSX_PREVIEW_SHOTS)return;
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:process.env.WSX_PREVIEW_SHOTS+"/sop-"+name+".png",fullPage:true,animations:"disabled"});
};
test.beforeEach(async({page})=>{
  await page.setViewportSize({width:1440,height:960});
  await page.goto(base);
  await expect(page.getByTestId("sop-room")).toBeVisible();
});
async function confirm(page:Page,message?:string){
  const id=(k:string)=>page.getByTestId(k);
  await expect(id("sop-commit")).toBeDisabled();
  if(message)await id("sop-message").fill(message);
  await id("sop-ack").check();await id("sop-commit").click();
}
test("one shared plan, explicit handoff, rejection, resubmission and role changes",async({page})=>{
  const id=(k:string)=>page.getByTestId(k),click=(k:string)=>id(k).click();
  await snap(page,"overview");await click("ask-challenge");
  await expect(id("sop-prompt")).toContainText("模拟");
  await click("sop-offer");await id("sop-ref").fill("输入 REF-04.3 / D-01 v1");
  await id("out-field-0").fill("坐席先核对政策版本");await id("out-field-1").fill("冲突时不得拟稿");
  await id("out-field-2").fill("命中多个版本");await id("out-field-3").fill("当班主管，夜班待补");
  await snap(page,"output");await confirm(page);
  await expect(id("sop-receive")).toHaveCount(0);
  await click("switch-next");await expect(id("edit-sop")).toHaveCount(0);
  await click("mine-tasks");await snap(page,"mine");
  await click("sop-return");await confirm(page,"补夜班替补");
  await click("role-fde");await expect(id("handoff-card")).toContainText("补夜班替补");
  await click("sop-offer");await click("use-existing");await id("sop-ref").fill("REF-04.3 / D-01 v2");await confirm(page,"D-01 v2 · 已补齐");
  await click("role-ops");await click("sop-receive");await confirm(page,"已核对夜班");
  await expect(id("step-detail")).toContainText("05.2");
  await expect(id("step-input")).toContainText("D-01 v2");
  await click("open-history");await expect(id("sop-history")).toContainText("补夜班替补");await page.keyboard.press("Escape");
  await click("role-fde");await click("sop-graph");await expect(id("node-logic")).toBeVisible();
  await click("nav-sop");await expect(id("step-detail")).toContainText("05.2");
});
test("compose, check missing dependencies, revise duties and accept a version without touching another project",async({page})=>{
  const id=(k:string)=>page.getByTestId(k),click=(k:string)=>id(k).click();
  await click("edit-sop");await click("recipe-handover");
  await expect(id("sop-errors")).toContainText("08");
  await click("recipe-all");await click("remove-mod-4");await expect(id("sop-errors")).toContainText("04");
  await click("recipe-pilot");await click("earlier-3");await expect(id("sop-errors")).toHaveCount(0);
  await id("edit-step").selectOption("05.1");await id("edit-title").fill("复演夜班转接");
  await id("edit-note").fill("一名替补和一名新人");await id("edit-manual").check();
  await id("edit-hours").fill("4");await id("revision-reason").fill("先试点后扩围");
  await snap(page,"compose");await click("review-changes");
  await expect(id("sop-diff")).toContainText("重新核对");await confirm(page);
  await expect(id("sop-map")).toContainText("30 步");
  await click("role-business");await click("sop-adopt");await confirm(page,"核对受影响岗位");
  await expect(id("sop-map")).toContainText("21 步");
  await click("sop-mod-5");await expect(id("step-ai")).toContainText("独立完成");await expect(id("ask-challenge")).toHaveCount(0);
  await click("export-sop");const waiting=page.waitForEvent("download");await click("download-sop");
  const plan=await readFile(await (await waiting).path(),"utf8");
  expect(plan).toContain("复演夜班转接");expect(plan).not.toContain("先试点后扩围");
  await id("sop-project").selectOption("1");await expect(id("sop-map")).toContainText("9 步");
  await id("sop-project").selectOption("0");await expect(id("sop-map")).toContainText("21 步");
  await click("open-history");await expect(id("old-1")).toBeVisible();
});
test("all ten rounds and a stakeholder view, linked templates and exercises",async({page})=>{
  const id=(k:string)=>page.getByTestId(k),click=(k:string)=>id(k).click();
  await click("open-questions");
  for(let i=1;i<=10;i++){
    await id("round-select").selectOption(String(i));
    await expect(id("question-11")).toBeVisible();
    if(i===5)await snap(page,"questions");
  }
  await id("voice-select").selectOption("9");await expect(id("question-9")).toContainText("450 元");
  await expect(id("question-8")).toHaveCount(0);await page.keyboard.press("Escape");
  await click("sop-board");await expect(id("canvas-3")).toHaveAttribute("aria-pressed","true");
  await expect(id("field-scope")).toContainText("售后回复草拟 v1");
  await click("nav-sop");await click("sop-method");await expect(id("session-4")).toHaveAttribute("aria-current","step");
});
test("pause and recovery, limited visibility and compact layouts",async({page})=>{
  const id=(k:string)=>page.getByTestId(k),click=(k:string)=>id(k).click();
  await click("pause-sop");await confirm(page,"授权需复查");
  await expect(id("sop-offer")).toHaveCount(0);await click("role-business");
  await click("sop-resume");await confirm(page,"已核验");
  await click("role-fde");
  for(const width of [1280,768,375]){
    await page.setViewportSize({width,height:812});
    const fit=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await fit();
    if(width===375)await snap(page,"mobile");
    await click("edit-sop");await click("recipe-diagnosis");await fit();await page.keyboard.press("Escape");
    for(const n of ["3","2","1","0"]){await id("sop-project").selectOption(n);await fit();}
  }
  await page.goto(base+"&state=forbidden");await expect(id("sop-room")).toHaveCount(0);
});

test("a consulted person can find a handoff without impersonating a signer and new plans start clean",async({page})=>{
  const id=(k:string)=>page.getByTestId(k),click=(k:string)=>id(k).click();
  await click("open-mandates");
  for(let i=0;i<12;i++){
    await id("choose-mandate").selectOption(String(i));
    await expect(id("rights")).toContainText("不越界");
  }
  await id("choose-mandate").selectOption("2");await snap(page,"participation");
  await click("jump-mandate-5");await expect(id("step-detail")).toContainText("05.3");
  await expect(id("role-fde")).toHaveAttribute("aria-pressed","true");
  await click("new-exercise");await id("exercise-title").fill("夜班新试验");await id("exercise-recipe").selectOption("1");
  await click("create-exercise");await expect(id("sop-map")).toContainText("0 / 9");
  await expect(id("step-detail")).toContainText("01.1");await expect(id("sop-condition")).toHaveCount(0);
  await id("sop-project").selectOption("0");await expect(id("sop-map")).toContainText("12 / 30");
});
