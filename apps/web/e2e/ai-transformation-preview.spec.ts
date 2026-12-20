import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const base = "/preview/ai-transformation";
const capture = async (page: Page, name: string) => {
  if (!process.env.WSX_PREVIEW_SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: process.env.WSX_PREVIEW_SHOTS + "/" + name + ".png", fullPage:true, animations:"disabled" });
};
test.beforeEach(async ({page}) => {
  await page.setViewportSize({width:1440,height:960});
  await page.goto(base+"?role=advisor");
  await expect(page.getByTestId("decision")).toBeVisible();
});

test("request, return with reason, revise, sign separately, execute, hand over", async ({page}) => {
  const id = (key:string) => page.getByTestId(key);
  const click = (key:string) => id(key).click();
  await capture(page,"project");
  await click("action-submit");
  await id("wave-limit").fill("51");
  await click("confirm-decision");
  await expect(id("err-form")).toBeVisible();
  await id("wave-limit").fill("50");
  await click("confirm-decision");
  await expect(id("action-approve")).toHaveCount(0);
  await click("role-business");
  await expect(id("private")).toHaveCount(0);
  await click("decision-detail");
  await capture(page,"client");
  await click("proof-1");
  await expect(id("dialog")).toContainText("人工");
  await page.keyboard.press("Escape");
  await click("action-approve");await click("confirm-decision");
  await expect(id("action-approve")).toHaveCount(0);
  await click("role-it");await click("action-return");await click("confirm-decision");
  await expect(id("err-form")).toBeVisible();
  await id("decision-note").fill("先减至 20 单");await click("confirm-decision");
  await click("role-advisor");await click("action-submit");
  await id("wave-limit").fill("20");await id("decision-note").fill("已减量");await click("confirm-decision");
  await expect(id("history")).toContainText("先减至 20 单");
  await click("role-it");await click("action-approve");await click("confirm-decision");
  await expect(id("action-start")).toHaveCount(0);
  await click("role-business");await click("action-approve");await click("confirm-decision");
  await expect(id("decision-phase")).toContainText("待执行");
  for (const [role,action] of [["it","start"],["ops","takeover"],["business","accept"]]) {
    await click("role-" + role);await click("action-" + action);
    await id("decision-note").fill("演练回执 " + action);await click("confirm-decision");
  }
  await expect(id("decision-phase")).toContainText("已验收运营");
  await capture(page,"accepted");
});

test("new engagement, publish scope, confirm and submit an opportunity", async ({page}) => {
  const id = (key:string) => page.getByTestId(key);
  await id("portfolio-nav").click();await capture(page,"portfolio");
  await id("new-project").click();await id("save-project").click();
  await expect(id("err-form")).toBeVisible();
  for (const [key,value] of Object.entries({client:"海岚精工",plan:"能力提升",title:"诊断演练",goal:"减少漏单",scope:"仅诊断"})) {
    await id("project-" + key).fill(value);
  }
  await id("save-project").click();await expect(id("charter")).toContainText("内部草稿");
  await id("charter-action").click();await id("charter-confirm").click();await id("role-business").click();
  await id("charter-action").click();await id("charter-confirm").click();
  await id("add-scene").click();await id("scene-name").fill("工单分类");await id("scene-owner").fill("主管");
  await id("scene-problem").fill("漏单识别");await id("save-scene").click();
  await expect(id("roadmap")).toContainText("工单分类");
  await id("portfolio-nav").click();await expect(id("portfolio")).not.toContainText("澜川物流");
});

test("facilitation, missing logs, notes and download scope", async ({page}) => {
  const id = (key:string) => page.getByTestId(key);
  await id("start-studio").click();
  for (let i=0;i<10;i++) {
    await id("session-" + i).click();await expect(id("workshop-question")).toBeVisible();
    await id("mode-draft").click();await expect(id("worksheet-4")).toBeVisible();
  }
  await id("session-2").click();await capture(page,"studio");
  await id("toggle-tool").click();await expect(id("tool-result")).toContainText("缺 30 分钟");
  await id("calc-4").fill("90");await expect(id("tool-result")).toContainText("剩余 0 分钟");
  await id("session-6").click();await id("toggle-tool").click();
  await id("calc-5").fill("");await expect(id("tool-result")).toContainText("证据不完整");
  await id("mode-sample").click();await expect(id("sample")).toContainText("16/20");
  await id("mode-draft").click();await id("worksheet-0").fill("顾问私有草稿");await id("export-draft").click();
  const downloaded = page.waitForEvent("download");await id("download-draft").click();
  const draft = await readFile(await (await downloaded).path(),"utf8");
  expect(draft).toContain("顾问私有草稿");expect(draft).not.toContain("16/20");
  await id("role-it").click();await expect(id("mode-draft")).toHaveCount(0);
  await expect(id("studio")).not.toContainText("顾问私有草稿");
  await id("nav-value").click();await expect(id("net-value")).toContainText("1,800");
  await id("value-count").fill("1201");await expect(id("err-form")).toBeVisible();
  await id("reset-value").click();await capture(page,"value");
});

test("shared tasks, mobile geometry and preview states", async ({page}) => {
  const id = (key:string) => page.getByTestId(key);
  await id("nav-work").click();await id("ai-suggest").click();await id("adopt-tip").click();
  await id("role-ops").click();await expect(id("tasks")).toHaveCount(1);await id("task-4").click();await id("task-receipt").fill("交接验证");await id("finish-task").click();
  await expect(id("task-4")).toContainText("已完成");
  await id("comment").fill("已补验证");await id("post").click();await id("role-business").click();
  await expect(id("discussion")).toContainText("已补验证");
  await id("nav-home").click();
  for (const width of [1280,768,375]) {
    await page.setViewportSize({width,height:812});
    await expect(id("decision")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 375) await capture(page,"mobile");
  }
  for (const key of ["loading","empty","invalid","unavailable","forbidden","success"]) {
    await page.goto(base+"?state="+key);
    await expect(id(key === "success" ? "saved" : ["loading","empty"].includes(key) ? key : "err-" + key)).toBeVisible();
    if (key === "forbidden") await expect(id("transformation")).not.toContainText("海岚精工");
  }
});

test("optional canvases preserve joint notes without importing the private draft",async ({page})=>{
  const id = (key:string) => page.getByTestId(key);
  await id("start-studio").click();
  await id("session-4").click();await id("mode-draft").click();
  await id("worksheet-0").fill("不应分享的底稿");
  await id("mode-guide").click();await id("open-field").click();
  await expect(id("canvas-3")).toHaveAttribute("aria-pressed","true");
  await capture(page,"field");
  await id("canvas-help").click();await expect(id("facilitation")).toContainText("FDE");
  await id("field-edit").click();await expect(id("field-input-0")).toHaveValue("");
  await id("field-input-0").fill("双方记录");
  await id("canvas-4").click();await id("field-input-0").fill("工程待办");
  await id("canvas-3").click();await id("role-business").click();
  await expect(id("field-input-0")).toHaveValue("双方记录");
  await id("field-conclusion").fill("业务复核");
  await id("field-export").click();
  const downloading=page.waitForEvent("download");await id("field-download").click();
  const markdown=await readFile(await (await downloading).path(),"utf8");
  expect(markdown).toContain("双方记录");expect(markdown).toContain("业务复核");
  expect(markdown).not.toMatch(/不应分享的底稿|工程待办|坐席看到政策版本/);
  await id("canvas-session-4").click();
  await expect(id("session-4")).toHaveAttribute("aria-current","step");
  await expect(id("mode-draft")).toHaveCount(0);
  await id("role-advisor").click();await id("mode-draft").click();
  await expect(id("worksheet-0")).toHaveValue("不应分享的底稿");
});

test("field replay separates wrong behaviour, missing logs and corrected behaviour on narrow screens",async ({page})=>{
  const id = (key:string) => page.getByTestId(key);
  test.setTimeout(90000);
  await page.goto(base+"?view=field&role=it");
  await id("open-replay").click();await expect(id("field-verdict")).toContainText("失败");
  await id("replay-v2").click();await expect(id("field-verdict")).toContainText("符合预期");
  await capture(page,"replay");
  await id("case-4").click();await expect(id("field-verdict")).toContainText("缺证");
  for (const width of [1280,768,375]) {
    await page.setViewportSize({width,height:812});
    const fit=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await fit();
    for(let n=0;n<7;n++) {
      await id("canvas-"+n).click();await expect(id("canvas-question")).toBeVisible();
      await fit();await id("field-edit").click();await expect(id("field-input-5")).toBeVisible();await fit();
      await id("field-sample").click();
    }
    await id("open-replay").click();
  }
  await page.goto(base+"?view=field&state=forbidden");
  await expect(id("field-canvas")).toHaveCount(0);
});

test("FDE owns the work queue and requests independent customer verification",async ({page})=>{
  test.setTimeout(90000);
  const id=(k:string)=>page.getByTestId(k);
  await page.goto(base);
  await expect(id("field-desk")).toBeVisible();
  await expect(id("role-fde")).toHaveAttribute("aria-pressed","true");
  await expect(id("private")).toHaveCount(0);
  await expect(id("node-logic")).toBeVisible();
  await capture(page,"fde");
  for(const width of [375,768,1440]){
    await page.setViewportSize({width,height:940});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await id("desk-item-1").click();await id("desk-run").click();
  await expect(id("desk-stage")).toContainText("需补证");
  await expect(id("desk-invite")).toHaveCount(0);
  await id("desk-capture").click();await id("desk-title").fill("内部问题描述");
  await id("desk-note").fill("工程私有记录");await id("capture-issue").click();
  await id("desk-run").click();
  await expect(id("version-result-0")).toHaveText("失败");
  await expect(id("version-result-1")).toHaveText("符合预期");
  await id("desk-board-3").click();await expect(id("field-scope")).toContainText("WX-04");
  await id("field-edit").click();await id("field-input-0").fill("仅该问题");
  await id("nav-desk").click();await id("desk-item-0").click();await id("desk-board-3").click();
  await id("field-edit").click();await expect(id("field-input-0")).toHaveValue("");
  await id("nav-desk").click();await id("desk-item-3").click();
  await expect(id("desk-stage")).toContainText("待交客户");
  await id("desk-invite").click();await id("desk-request").fill("请复核冲突");
  await id("desk-confirm").click();await id("role-it").click();
  await expect(id("field-desk")).not.toContainText("工程私有记录");
  await expect(id("field-desk")).not.toContainText("内部问题描述");
  await id("desk-feedback").fill("符合预期");await expect(id("desk-record")).toBeDisabled();
  await id("desk-retest").click();await id("desk-record").click();
  await id("role-ops").click();await id("desk-feedback").fill("已独立转接");
  await id("desk-record").click();await id("role-fde").click();
  await expect(id("receipt-done")).toBeVisible();
  const exporting=page.waitForEvent("download");await id("desk-export").click();
  const note=await readFile(await (await exporting).path(),"utf8");
  expect(note).toContain("WX-04");expect(note).not.toContain("工程私有记录");expect(note).toContain("已独立转接");
  await id("nav-reviews").click();await expect(id("action-submit")).toHaveCount(0);
});

test("an AI proposal needs consent, can be stopped and never conceals a missing trace",async ({page})=>{
  const id=(k:string)=>page.getByTestId(k);
  const click=(k:string)=>id(k).click();
  await page.setViewportSize({width:1280,height:720});
  await page.goto(base);
  await click("node-note");await expect(id("dialog")).toContainText("私人");await page.keyboard.press("Escape");
  await click("node-trace");await expect(id("trace-result-0")).toHaveText("失败");await page.keyboard.press("Escape");
  await click("what-if");await click("route-v1");await expect(id("route-preview")).toContainText("误拟稿");
  await click("route-manual");await expect(id("route-preview")).toContainText("多转接");
  await capture(page,"what-if");await click("route-v2");await click("keep-route");
  await click("node-logic");await click("logic-test");
  await expect(id("ai-log")).toContainText("T26");
  await expect(id("desk-run")).toContainText("2 件");
  await capture(page,"challenge");
  await click("apply-0");await expect(id("desk-run")).toContainText("3 件");
  await click("desk-run");await click("stop-run");await expect(id("desk-stage")).toHaveText("等你确认");
  await click("pause-ai");await expect(id("desk-run")).toHaveCount(0);await click("resume-ai");
  await id("ask-ai").fill("请加测日志");await click("send-ai");await click("apply-1");
  await click("desk-run");await expect(id("desk-stage")).toHaveText("需补证");
  await expect(id("desk-invite")).toHaveCount(0);await click("log-switch");
  await expect(id("pair-log")).toContainText("T32");await click("graph-switch");
  await click("node-owner");await expect(id("include-1")).toBeDisabled();await click("include-4");
  await click("save-scope");await expect(id("desk-invite")).toHaveCount(0);
  await click("desk-run");await click("desk-invite");await expect(id("prior-gap")).toContainText("T32");
  await click("desk-confirm");await click("role-it");await expect(id("warn-gap")).toContainText("T32");
  await expect(id("transformation")).not.toContainText("请加测日志");
  await expect(id("desk-compare")).toHaveCount(0);await expect(id("desk-item")).toContainText("T26");
  await click("desk-retest");await expect(id("desk-compare")).toBeVisible();await capture(page,"retest");
  await id("desk-feedback").fill("补充替补");await click("desk-return");await click("role-fde");
  await expect(id("desk-stage")).toHaveText("需修改");await expect(id("desk-invite")).toHaveCount(0);
  await click("log-switch");await expect(id("pair-log")).toContainText("补充替补");
});

test("facilitation protects human input and guides participants into the next activity",async ({page})=>{
  const id=(k:string)=>page.getByTestId(k);
  const click=(k:string)=>id(k).click();
  await click("nav-scenes");await click("do-next");await click("field-edit");
  await click("board-propose");await expect(id("field-input-0")).toHaveValue("");
  await id("field-input-0").fill("现场记录");await expect(id("board-adopt")).toBeDisabled();await click("board-dismiss");
  await click("board-propose");await click("board-adopt");
  await expect(id("field-input-1")).toHaveValue(/AI 示例/);
  await expect(id("field-input-0")).toHaveValue("现场记录");
  await click("nav-work");await click("my-tasks");await expect(id("task-0")).toHaveCount(0);
  await click("nav-value");await click("stress-value");await expect(id("net-value")).not.toContainText("1,800");
  await click("do-next");await expect(id("session-9")).toHaveAttribute("aria-current","step");
});

test("every major surface can be operated on a phone and a tablet",async ({page})=>{
  test.setTimeout(90000);
  const id=(k:string)=>page.getByTestId(k);
  const click=(k:string)=>id(k).click();
  for(const width of [768,375]){
    await page.setViewportSize({width,height:812});await page.goto(base);await expect(id("node-logic")).toBeVisible();
    if(width===375)await capture(page,"phone-desk");
    await click("jump-ai");await expect(id("ask-ai")).toBeInViewport();
    await click("challenge");await click("apply-0");
    for(const dest of ["nav-desk","nav-home","nav-scenes","nav-field","nav-work","nav-reviews","nav-value","guide","portfolio-nav"]){
      if(width===375 && dest!=="portfolio-nav")await click("mobile-menu");
      await click(dest);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth),dest).toBeLessThanOrEqual(width);
    }
  }
});
