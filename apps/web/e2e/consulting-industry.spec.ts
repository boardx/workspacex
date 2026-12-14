import {test,expect,type Page} from "@playwright/test";
import {readFile} from "node:fs/promises";
const url="/preview/ai-transformation?view=industries";
async function snap(p:Page,key:string){
  if(process.env.WSX_PREVIEW_SHOTS){
    await p.evaluate(()=>document.fonts.ready);
    await p.screenshot({path:process.env.WSX_PREVIEW_SHOTS+"/industry-"+key+".png",fullPage:true,animations:"disabled"});
  }
}
test.beforeEach(async({page:p})=>{
  await p.setViewportSize({width:1440,height:960});
  await p.goto(url);await expect(p.getByTestId("industry-room")).toBeVisible();
});
test("all 10 case studies, role switches, evidence guard and feedback from the last to first round",async({page:p})=>{
  const id=(k:string)=>p.getByTestId(k),click=(k:string)=>id(k).click();
  await snap(p,"start");
  for(let r=1;r<=10;r++){
    await click("industry-"+r);
    await expect(id("industry-role-9")).toBeVisible();
    await expect(id("trial-result")).toContainText("退回修订");
    await click("trial-1");await expect(id("trial-result")).toContainText("可送人复核");
    await click("trial-2");await expect(id("trial-result")).toContainText("等待补证");
    await click("industry-role-9");await expect(id("industry-question")).toContainText(String(r).padStart(2,"0")+"-10");
    await click("industry-tab-3");await expect(id("delivery-10")).toBeVisible();
    if(r===5)await snap(p,"matrix");await click("focus-steps");await expect(id("industry-step-2")).toBeVisible();
    if(r===5)await snap(p,"handoff");await click("industry-tab-0");
  }
  await click("industry-tab-2");await snap(p,"change");await click("revisit");
  await expect(id("industry-scene")).toContainText("三禾小馆");
});
test("comparison, independent evidence, working notes, scoped export and permission",async({page:p})=>{
  const id=(k:string)=>p.getByTestId(k),click=(k:string)=>id(k).click();
  await click("industry-compare");await id("compare-family").selectOption("7");await snap(p,"compare");
  await click("compare-10");await expect(id("industry-question")).toContainText("财务总监");
  await click("industry-hide");await expect(id("industry-answer")).toHaveCount(0);await click("industry-hide");
  await id("industry-note").fill("P-03 净释放五小时");await id("industry-status").selectOption("已核对");
  await expect(id("industry-progress")).toContainText("1 / 10");
  await click("industry-1");await expect(id("industry-note")).toHaveValue("");
  await click("industry-export");const wait=p.waitForEvent("download");await click("export-industry");
  const text=await readFile(await (await wait).path(),"utf8");
  expect(text).not.toContain("P-03");expect(text).toContain("三禾小馆");
  await click("industry-10");await expect(id("industry-note")).toHaveValue("P-03 净释放五小时");
  await id("industry-note").fill("P-04");await expect(id("industry-status")).toHaveValue("未核验");
  await click("role-ops");await expect(id("industry-create")).toHaveCount(0);
  await click("role-fde");await expect(id("industry-note")).toHaveValue("P-04");
  await p.goto(url+"&state=forbidden");await expect(id("industry-room")).toHaveCount(0);
});
test("create blank project with contextual steps and independent signatures",async({page:p})=>{
  const id=(k:string)=>p.getByTestId(k),click=(k:string)=>id(k).click();
  await click("industry-5");await click("industry-create");
  await id("industry-name").fill("售后回复草拟");await expect(id("industry-confirm")).toBeDisabled();
  await id("industry-name").fill("新店项目");await click("industry-confirm");
  await expect(id("sector-delivery")).toContainText("双版本权益冲突接待蓝图");
  await expect(id("sop-map")).toContainText("0 / 15");await expect(id("step-detail")).toContainText("重放两版权益冲突");
  await expect(id("sop-offer")).toHaveCount(0);await click("nav-industries");
  await click("industry-1");await click("industry-create");await click("industry-confirm");
  await click("role-advisor");await click("sop-offer");
  await expect(id("sop-confirm")).toContainText("未满足需求");
  await expect(id("sop-commit")).toBeDisabled();
});
test("mobile and tablet fit",async({page:p})=>{
  const id=(k:string)=>p.getByTestId(k);
  for(const width of [1280,1024,768,375]){
    await p.setViewportSize({width,height:840});
    for(const i of [0,1,2,3]){
      await id("industry-tab-"+i).click();
      expect(await p.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(i===0&&width===375)await snap(p,"phone");
    }
  }
});
