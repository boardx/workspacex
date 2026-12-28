import { aidtFixtureApi as api, seedLegacyDesignVersion, sendGuideMessage } from "./aidt-guide-fixture";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { operations as stageOperations } from "@repo/contracts/aidt-stages";
import { isAidtModuleEnabled } from "@/lib/aidt-module-config";
import { openCardTools, returnToCardGuide } from "./aidt-card-tools";
import { readAidtTestGroups } from "../features/aidt/lib/aidt-test-groups";
import { sendViaWorkbench, type PersistedMessage } from "./chat-v2-send";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

async function seedSurvey(page: Page, projectId: string) {
  const created = await api<{ id: string; version: number }>(page, "/surveys", "POST", {
    anonymity: "anonymous",
    draft: {
      title: "测试夹具 · 口味问卷",
      questions: [{ id: "flavor", title: "能分辨奶感差别吗？", type: "single", chapterId: "general", order: 1, required: true, options: ["能分辨", "不能分辨"] }],
      template: { id: "report", title: "测试夹具 · 答卷", sections: [{ id: "main", title: "结果", blocks: [
        { id: "distribution", title: "答案分布", type: "bar", questionIds: ["flavor"], statistic: "distribution", samplePolicy: "valid", minGroupSize: 5 },
      ] }] },
    },
  });
  const published = await api<{ publication: { token: string } }>(page, `/surveys/${created.id}/publish`, "POST", { expectedVersion: created.version });
  const submissionId = randomUUID();
  await api(page, `/public/surveys/${published.publication.token}/responses`, "POST", {
    submissionId, answers: [{ questionId: "flavor", value: "能分辨" }],
  });
  await api(page, `/projects/${projectId}/resources`, "POST", { projectId, kind: "survey", resourceId: created.id });
  const persisted = await api<{ responses: { id: string }[] }>(page, `/surveys/${created.id}`);
  expect(persisted.responses).toHaveLength(1);
  return { id: created.id, responseId: persisted.responses[0]!.id };
}

function routeThread(page: Page) { return new URL(page.url()).searchParams.get("thread"); }
async function openTest(page: Page, href: string) {
  await page.goto(href);
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible();
  await expect.poll(() => routeThread(page)).toBeTruthy();
  return routeThread(page)!;
}

test("AIDT legacy test groups bind an immutable Design and isolate parallel native Chats and survey feedback", async ({ page, context }, info) => {
  test.skip(!isAidtModuleEnabled(), "Run with the explicit AIDT full-stack configuration.");
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByTestId("rail-apps").click();
  await page.getByTestId("rail-catalog-aidt").click();
  await page.getByTestId("aidt-new").click();
  await page.getByTestId("project-new-name").fill(`分组测试隔离 ${randomUUID().slice(0, 8)}`);
  await page.getByTestId("project-new-create").click();
  await expect(page).toHaveURL(/\/aidt\/[^/?]+$/);
  const pathname = new URL(page.url()).pathname;
  const projectId = pathname.split("/").at(-1)!;
  const prototype = await seedLegacyDesignVersion(page, projectId);
  const survey = await seedSurvey(page, projectId);

  await page.goto(`${pathname}?step=6&prototypeRevision=${prototype.revision}`);
  const directory = page.getByTestId("aidt-test-group-directory");
  await expect(directory.getByText(/选一个已确认的原型/)).toBeVisible();
  await expect(page.getByTestId("copilotkit-v2-input")).toHaveCount(0);
  const hrefs: string[] = [];
  for (const [index, { name, path }] of [
    { name: "A 赶课访谈", path: "offline" }, { name: "B 非高峰问卷", path: "survey" },
  ].entries()) {
    const openCard = () => directory.getByTestId("aidt-new-entity-card").click();
    await openCard();
    const dialog = page.getByRole("dialog", { name: "新建测试卡片" });
    const pathPicker = dialog.getByRole("combobox", { name: "研究路径", exact: true });
    const sourceCheck = dialog.getByRole("checkbox", { name: "确认使用所选原型的已保存版本开展本轮研究", exact: true });
    const create = dialog.getByRole("button", { name: "创建测试卡片", exact: true });
    const choose = async () => {
      await expect(pathPicker).toHaveValue("");
      await expect(sourceCheck).not.toBeChecked();
      await dialog.getByRole("textbox", { name: "测试名称" }).fill(name);
      await dialog.getByTestId("card-create-tag-input").fill("用户测试");
      await expect(create).toBeDisabled();
      await pathPicker.selectOption(path);
      await expect(create).toBeDisabled();
      await dialog.getByRole("button", { name: "预览所选原型版本", exact: true }).click();
      const preview = dialog.getByRole("region", { name: "被测原型预览", exact: true });
      await expect(preview).toContainText(`固定版本 ${prototype.versionId}`);
      await expect(preview).toContainText("首版口味标签");
      await expect(preview).not.toContainText("新版口味标签");
      await expect(dialog).toContainText(`第 5 步 V${prototype.revision}`);
      await pathPicker.selectOption("");
      await sourceCheck.check();
      await expect(create).toBeDisabled();
      await pathPicker.selectOption(path);
      await expect(create).toBeEnabled();
    };
    await choose();
    if (index === 0) {
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await openCard();
      await choose();
    }
    await page.screenshot({ path: test.info().outputPath(`stage-6-test-creation-${path}.png`) });
    await create.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
    hrefs.push(page.url());
    await page.goto(`${pathname}?step=6&prototypeRevision=${prototype.revision}`);
    await expect(directory.getByRole("link", { name: `打开测试 ${name}` })).toBeVisible();
  }
  expect(hrefs).toHaveLength(2);
  const tabs = await Promise.all([context.newPage(), context.newPage(), context.newPage()]);
  try {
    const [a, peer, b] = tabs;
    const [threadA, threadPeer, threadB] = await Promise.all([
      openTest(a!, hrefs[0]!), openTest(peer!, hrefs[0]!), openTest(b!, hrefs[1]!),
    ]);
    expect(threadA).toBe(threadPeer);
    expect(threadA).not.toBe(threadB);
    const message = "合成验收：先写一项可观察的测试任务。";
    await openCardTools(a!);
    await sendViaWorkbench(a!, message);
    await expect.poll(async () => (await api<{ messages: PersistedMessage[] }>(a!, `/chat/threads/${threadA}/messages?limit=100`)).messages.some(item => item.authorKind === "human" && item.text === message)).toBe(true);
    expect((await api<{ messages: PersistedMessage[] }>(b!, `/chat/threads/${threadB}/messages?limit=100`)).messages.find(item => item.text === message)).toBeUndefined();

    const outcome = new URL(hrefs[1]!);
    outcome.searchParams.set("tool", "outcome");
    await b!.goto(outcome.toString());
    await expect(b!.locator("[data-aidt-artifact-stage]")).toHaveCount(0);
    await expect(b!.getByTestId("aidt-test-group-detail")).toHaveCount(0);
    await sendGuideMessage(b!, "请用户查看两种口味，记录能否分辨奶感差异。");
    await openCardTools(b!);
    await b!.getByText("关联测试材料", { exact: true }).click();
    const sources = b!.getByTestId("aidt-test-group-sources");
    await expect(sources.getByRole("combobox", { name: "研究路径", exact: true })).toHaveValue("survey");
    await sources.getByRole("combobox", { name: "关联项目问卷" }).selectOption(survey.id);
    await expect(sources.getByRole("link", { name: "打开问卷发布" })).toHaveAttribute("href", new RegExp(`/studio/survey/${survey.id}/publish`));
    await expect(sources.getByRole("link", { name: "打开填写链接" })).toHaveAttribute("href", /\/surveys\//);
    await sources.getByRole("combobox", { name: "选择本测试的答卷证据" }).selectOption(survey.responseId);
    await expect.poll(async () => {
      const { stage } = stageOperations.get.out.parse(await api(page, `/projects/${projectId}/aidt/stages/6`));
      return readAidtTestGroups(stage!.content.draft.fields).find(group => group.name === "B 非高峰问卷")?.surveyResponseId;
    }).toBe(survey.responseId);
    await b!.reload();
    const tools = b!.getByTestId("aidt-test-chat-confirmation");
    await tools.getByRole("button", { name: "查看被测原型依据" }).click();
    await expect(tools).toContainText(prototype.versionId);
    await tools.getByText("关联测试材料", { exact: true }).click();
    await expect(sources.getByRole("link", { name: "查看原生答卷" })).toHaveAttribute("href", new RegExp(`/studio/survey/${survey.id}/responses`));
    await expect(sources.getByText(`已定位答卷 ${survey.responseId}`, { exact: true })).toBeVisible();
    await sources.getByText("查看所选答卷的原始回答", { exact: true }).click();
    await expect(sources.getByText("能分辨", { exact: true })).toBeVisible();
    await expect(a!.getByText(`已定位答卷 ${survey.responseId}`, { exact: true })).toHaveCount(0);
    await expect.poll(() => routeThread(b!)).toBe(threadB);
    const { stage } = stageOperations.get.out.parse(await api(page, `/projects/${projectId}/aidt/stages/6`));
    const records = readAidtTestGroups(stage!.content.draft.fields).sort((first, second) => first.name.localeCompare(second.name));
    expect(records).toMatchObject([
      { name: "A 赶课访谈", method: "interview", researchPath: "offline", said: "", stage5Revision: prototype.revision, versionId: prototype.versionId },
      { name: "B 非高峰问卷", method: "survey", researchPath: "survey", said: "", did: "", source: { id: survey.id, kind: "survey" }, surveyResponseId: survey.responseId, stage5Revision: prototype.revision, versionId: prototype.versionId },
    ]);
    await b!.screenshot({ path: info.outputPath("aidt-survey-test-group.png"), fullPage: true });

    const checklist = b!.getByRole("region", { name: "测试材料" });
    await checklist.getByText("准备测试材料", { exact: true }).click();
    await checklist.getByRole("textbox", { name: "要请参与者做什么" }).fill("比较两种饮品的口味标签");
    await checklist.getByRole("textbox", { name: "要问的问题" }).fill("能分辨奶感差别吗？");
    await checklist.getByRole("textbox", { name: "现场观察重点" }).fill("是否依据标签独立选择饮品");
    await checklist.getByRole("button", { name: "确认并保存测试材料" }).click();
    await expect(checklist.getByRole("button", { name: "打印测试清单和空白反馈表" })).toBeEnabled();
    await returnToCardGuide(b!);
    await expect(b!.locator('[data-output-id="6-1"]')).toContainText("比较两种饮品的口味标签");
    const fieldNotes = b!.locator('[data-output-id="6-2:blank"]');
    await expect(fieldNotes).toContainText("现场填写稿");
    await expect(b!.locator('[data-output-id="6-2"], [data-output-id="6-3"]')).toHaveCount(0);
    await fieldNotes.getByRole("button", { name: "编辑", exact: true }).click();
    const editor = b!.getByRole("dialog");
    await editor.getByRole("textbox").first().fill("现场记录：受访者先看了配料表");
    await editor.getByRole("button", { name: "保存编辑" }).click();
    await expect(editor).toBeHidden();
    await b!.reload();
    await expect(fieldNotes).toContainText("现场记录：受访者先看了配料表");
    await sendGuideMessage(b!, "有效的地方：所选答卷写了能分辨。");
    const nextAction = "下一轮先核对口味标签能否帮助赶课的学生";
    await sendGuideMessage(b!, nextAction);
    await sendGuideMessage(b!, "这次证据不足，还不能判断。");
    let earlierReturn: { href: string; revision: number } | undefined;
    for (const target of ["2", "4", "5"] as const) {
      const bySurvey = records[1]!;
      if (target === "2") await sendGuideMessage(b!, target);
      else {
        await openTest(b!, hrefs[1]!);
        await sendGuideMessage(b!, `我想把优先返回步骤改成第 ${target} 步。`);
      }
      const reason = `实际答卷只有一份，希望回第 ${target} 步继续核对。`;
      await sendGuideMessage(b!, reason);
      await b!.getByTestId("aidt-guide-confirm").click();
      await expect(b!.getByTestId("aidt-guide-transcript")).toContainText("已生成测试迭代记录");
      const { stage: current } = stageOperations.get.out.parse(await api(page, `/projects/${projectId}/aidt/stages/6`));
      expect(current!.content.draft.fields.reflectionTestEntityId).toBe(bySurvey.id);
      // The saved return action lives in this entity's normal Chat surface,
      // not its read-only outcome. Reuse the UI-captured entry and exact thread.
      expect(await openTest(b!, hrefs[1]!)).toBe(threadB);
      expect(new URL(b!.url()).searchParams.get("entity")).toBe(bySurvey.id);
      const returnLink = b!.getByTestId("aidt-round-navigation").getByRole("link");
      const returnHref = `${pathname}?step=${target}&tool=outcome&returnRevision=${current!.revision}&returnEntity=${encodeURIComponent(bySurvey.id)}`;
      await expect(returnLink).toHaveAttribute("href", returnHref);

      if (target === "2") {
        await a!.reload();
        await expect(a!.getByTestId("copilotkit-v2-input")).toBeVisible();
        await expect(a!.getByTestId("aidt-round-navigation")).toHaveCount(0);
        await page.reload();
        expect(await openTest(page, hrefs[1]!)).toBe(threadB);
        expect(new URL(page.url()).searchParams.get("entity")).toBe(bySurvey.id);
        await expect(page.getByTestId("aidt-round-navigation").getByRole("link")).toHaveAttribute("href", returnHref);
        earlierReturn = { href: returnHref, revision: current!.revision };
      }
      await returnLink.click();
      const returned = b!.getByTestId("aidt-return-context");
      await expect(b!.getByTestId("aidt-step-entity-directory")).toBeVisible();
      await expect(returned).toContainText(nextAction);
      await expect(returned).toContainText(reason);
      await expect(returned).toContainText("能否区分两种奶感？");
      await expect(returned).toContainText(`第6步共享 V${current!.revision}`);
      await b!.reload();
      await expect(returned).toContainText(nextAction);
      await b!.screenshot({ path: info.outputPath(`aidt-test-return-to-${target}.png`), fullPage: true });
    }
    expect(earlierReturn).toBeDefined();
    await b!.goto(earlierReturn!.href);
    await expect(b!.getByTestId("aidt-return-context")).toContainText(`第6步共享 V${earlierReturn!.revision}`);
    await expect(b!.getByTestId("aidt-return-context")).toContainText("希望回第 2 步继续核对");
  } finally { await Promise.all(tabs.map(tab => tab.close())); }
});
