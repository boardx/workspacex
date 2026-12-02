import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { operations } from "@repo/contracts/aidt-stages";
import { readAidtInterviews, readAidtInterviewTranscript } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtFixtureApi, createAidtFixtureProject, seedPriorWorkshopStages, sendGuideMessage } from "./aidt-guide-fixture";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

test("an interview advances from numbered questions to a verified discovery card in the same composer", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
  await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  const projectId = await createAidtFixtureProject(page, "访谈对话验收");
  const path = "/aidt/" + projectId;
  const prior = await seedPriorWorkshopStages(page, projectId, 1);
  const id = randomUUID();
  const goal = "我们想了解一周里什么时候借书的人更多。";
  const fields = { ["interviewRecord:" + id]: JSON.stringify({ version: 1, id, code: "U01",
    participantRole: "图书管理员", goal, topicRevision: prior!.revision, topic: "什么时候借书的人最多？",
    original: "", adopted: "", guideConfirmed: false, consent: null }) };
  const stagePath = `/projects/${projectId}/aidt/stages/2`;
  await aidtFixtureApi(page, stagePath, "PUT", { operationId: randomUUID(), expectedRevision: 0,
    sourceStageRevisions: [{ stageId: 1, revision: prior!.revision }], content: { schemaVersion: 1, draft: { fields, ideas: [], selectedIdeaId: "" } } });
  const read = async () => operations.get.out.parse(await aidtFixtureApi(page, stagePath)).stage!;
  await page.goto(path + "?" + new URLSearchParams({ step: "2", entity: id, tool: "chat" }));
  const guide = page.getByTestId("aidt-field-guide");
  const panel = page.getByTestId("aidt-interview-artifacts");
  const input = guide.getByTestId("copilotkit-v2-input");
  const questions = "1、图书馆哪些书更多人借？\n2、图书馆设计多大合适？";
  await expect(input).toBeVisible();
  await expect(panel).toHaveCount(0);
  await sendGuideMessage(page, questions);
  await expect(guide).toContainText("确认提纲");
  expect(readAidtInterviews((await read()).content.draft.fields)[0]).toMatchObject({ goal, guideConfirmed: false });
  await sendGuideMessage(page, "就用这两题");
  await expect(guide.getByLabel("访谈材料对话")).toBeVisible();
  expect(readAidtInterviews((await read()).content.draft.fields)[0]).toMatchObject({ goal, adopted: questions, guideConfirmed: true });
  await expect(panel).toHaveCount(0);
  const enter = async (text: string) => {
    await input.fill(text);
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(input).toBeEditable();
    await expect(guide.getByRole("alert")).toHaveCount(0);
  };
  await enter("已获授权：共享文字记录");
  const excerpt = "午间下课后通常有好几个人一起进来借书。";
  await enter("原文：访谈验收练习记录\n管理员：" + excerpt);
  await expect(guide).toContainText("时间点、页码或段落");
  await enter("第 2 段");
  await enter(excerpt);
  await enter("已对照原件校对");
  await expect.poll(async () => readAidtInterviewTranscript((await read()).content.draft.fields, id)).toMatchObject({ checked: true, locator: "第 2 段", text: excerpt });
  await page.reload();
  await expect(guide).toContainText("已对照原件校对");
  await sendGuideMessage(page, excerpt);
  await sendGuideMessage(page, "管理员在午间借阅柜台整理还书时回答。");
  await expect(guide).toContainText("确认生成发现卡");
  expect((await read()).content.draft.fields["interviewConfirmed:" + id]).not.toBe("true");
  await enter("确认生成发现卡");
  await expect(panel).toContainText(excerpt);
  await expect(panel.getByRole("textbox")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "编辑", exact: true })).toHaveCount(2);
  await page.reload();
  await expect(guide).toContainText("已生成发现卡");
  await expect(panel).toContainText("第 2 段");
});
