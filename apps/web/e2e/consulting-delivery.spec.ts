import {test,expect,type Page} from "@playwright/test";
import {readFile} from "node:fs/promises";

const url="/preview/ai-transformation?view=delivery";
const controls=(p:Page)=>{
  const at=(s:string)=>p.getByTestId("hx-"+s);
  return {at,click:(s:string)=>at(s).click()};
};
async function shot(p:Page,k:string){
  if(process.env.WSX_PREVIEW_SHOTS){
    await p.evaluate(()=>document.fonts.ready);
    await p.screenshot({path:process.env.WSX_PREVIEW_SHOTS+"/delivery-"+k+".png",animations:"disabled"});
  }
}
test.beforeEach(async({page:p})=>{
  await p.setViewportSize({width:1440,height:960});
  await p.goto(url);
  await expect(controls(p).at("room")).toBeVisible();
});
test("现场异议、保留人工原稿、交接退回与独立复验",async({page:p})=>{
  const {at,click}=controls(p);
  await shot(p,"scene");
  await click("swap");await expect(at("evidence")).toContainText("普通申请");
  await click("swap");await click("path-0");
  await click("fill");await click("submit");await click("confirm");
  await click("switch-next");await at("note").fill("须回电");
  await click("ask");await click("decline");await expect(at("note")).toHaveValue("须回电");
  await click("ask");await click("adopt");await expect(at("note")).toHaveValue(/须回电.*建议核对/s);
  await expect(at("submit")).toBeDisabled();await at("source").fill("P7");
  await click("path-3");await expect(at("note")).toHaveCount(0);
  await click("path-1");await click("submit");await click("confirm");await click("switch-next");
  await click("challenge");await expect(at("accept")).toBeDisabled();await shot(p,"counter");
  await click("reject");await click("reason-sample");await click("confirm");
  await click("switch-next");await expect(at("returned")).toContainText("替补");
  await click("fill");await click("submit");await click("confirm");
  await click("switch-next");await click("accept");await expect(at("confirm")).toBeDisabled();
  await click("reason-sample");await click("checked");await click("confirm");
  await expect(at("scene")).toContainText("05.2");await click("tab-1");await expect(at("contract")).toContainText("r2");
  await click("nav-ledger");await click("history-05.1");await expect(at("events")).toContainText("r1");
  await expect(at("events")).toContainText("r2");
});
test("FDE 从零创建，主责和接收人逐步完成全部三十次交接",async({page:p})=>{
  test.setTimeout(150000);
  const {at,click}=controls(p);
  await click("new");await shot(p,"library");
  await click("toggle-4");await expect(at("create")).toBeDisabled();await expect(at("invalid")).toContainText("需要 04");
  await click("toggle-4");await click("module-5");await click("manual");await at("extra").fill("带夜班替补复演");
  await at("name").fill("新店独立接管");await click("create");await click("commit");
  await expect(at("phases")).toContainText("0 / 30");
  for(let i=0;i<30;i++){
    const key=String(Math.floor(i/3)+1).padStart(2,"0")+"."+(i%3+1);
    await expect(at("scene")).toContainText(key);
    if(i===12)await expect(at("ai")).toContainText("本步由人完成");
    if(i===25){
      await click("actor");await expect(at("person-fde")).toBeDisabled();await expect(at("person-advisor")).toBeDisabled();
      await p.keyboard.press("Escape");await click("path-1");await shot(p,"takeover");
    }
    await click("path-1");await click("fill");await click("submit");await click("confirm");
    await click("switch-next");await click("accept");await click("reason-sample");await click("checked");
    if(i>=12&&i<15){await expect(at("confirm")).toBeDisabled();await click("local-check")}
    await click("confirm");
  }
  await expect(at("sheet-view")).toContainText("30 / 30");await expect(at("sheet-view")).toContainText("客户已确认接管");await shot(p,"ledger");
  const pending=p.waitForEvent("download");await click("log-export");
  const log=await readFile(await (await pending).path(),"utf8");
  expect(log).toContain("另已核对 带夜班替补复演");expect(log).toContain("净容量 4 小时");
});
test("全程分工、十位客户岗位、移动端与方法库",async({page:p})=>{
  const {at,click}=controls(p);
  await click("nav-map");await shot(p,"map");await click("worker-05.1-0");await click("nav-mine");
  await expect(at("sheet-view")).toContainText("前台接待员");
  await click("actor");await expect(p.locator('[data-testid^="hx-person-"]')).toHaveCount(12);await p.keyboard.press("Escape");
  await click("open-05.1");await click("tab-2");await expect(at("board")).toContainText("画布");
  for(const width of [1280,1024,768,375]){
    await p.setViewportSize({width,height:840});
    for(const mode of ["live","mine","map","ledger","library"]){
      await click("nav-"+mode);expect(await p.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===375&&mode==="live"){await click("tab-0");await shot(p,"phone");await click("fast");await expect(at("action")).toBeInViewport()}
    }
  }
});
test("试点可停止，演练分支相互独立，错误状态可恢复",async({page:p})=>{
  const {at,click}=controls(p);
  await click("demo");await click("demo-19");
  for(const step of [2,3]){
    await click("path-1");await click("fill");await click("submit");await click("confirm");await click("switch-next");
    if(step===2){await click("accept");await click("checked")}else await click("stop");
    await click("reason-sample");await click("confirm");
  }
  await expect(at("sheet-view")).toContainText("试点已停止");
  await click("demo");await click("demo-12");await expect(at("phases")).toContainText("12 / 30");
  for(const state of ["empty","unavailable","forbidden","invalid","loading"]){
    await p.goto(url+"&state="+state);await expect(at(state)).toBeVisible();
    await expect(at("scene")).toHaveCount(0);await click("recover");
  }
  await p.goto(url+"&state=success");await click("nav-ledger");await expect(at("sheet-view")).toContainText("客户已确认接管");
});
