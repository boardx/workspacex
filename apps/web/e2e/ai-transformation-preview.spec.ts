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
  await page.goto(base);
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
