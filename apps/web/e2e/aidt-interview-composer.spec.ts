import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { operations } from "@repo/contracts/aidt-stages";
import { readAidtInterviews, readAidtInterviewTranscript } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { aidtFixtureApi, createAidtFixtureProject, seedPriorWorkshopStages, sendGuideMessage } from "./aidt-guide-fixture";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";

for (const source of ["粘贴原文", "上传文档"] as const) test(`an interview advances from numbered questions to a verified discovery card via ${source}`, async ({ page }) => {
  test.setTimeout(Math.max(test.info().timeout, 120_000));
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
  const input = page.getByTestId("copilotkit-v2-input");
  const enter = async (text: string) => {
    await input.fill(text);
    const send = page.getByTestId("copilotkit-v2-send");
    await expect(send).toHaveAttribute("data-send-state", "ready");
    await send.click();
    await expect(input).toHaveValue("");
    await expect(input).toBeEditable();
    await expect(guide.getByRole("alert")).toHaveCount(0);
  };
  const questions = "1、图书馆哪些书更多人借？\n2、图书馆设计多大合适？";
  await expect(input).toBeVisible();
  await expect(panel).toHaveCount(0);
  await sendGuideMessage(page, questions);
  await expect(page.getByLabel("访谈提示")).toBeVisible();
  await expect(page.getByTestId("copilotkit-v2-thread-topbar")).toHaveCount(0);
  await expect(guide.getByRole("region", { name: "核对访谈提纲" })).toContainText("图书馆哪些书更多人借");
  expect(readAidtInterviews((await read()).content.draft.fields)[0]).toMatchObject({ goal, guideConfirmed: false });
  const grouped = await sendGuideMessage(page, "主要问题和扩展问题各三题");
  const adopted = grouped.state.proposal!.value;
  expect(adopted).toContain("扩展问题");
  await enter("确认提纲");
  await expect(guide.getByLabel("访谈材料对话")).toBeVisible();
  await expect(guide.getByRole("button", { name: "开始访谈录音" })).toBeVisible();
  expect(readAidtInterviews((await read()).content.draft.fields)[0]).toMatchObject({ goal, adopted, guideConfirmed: true });
  await expect(panel).toContainText("访谈提纲");
  await enter("放大访谈提纲");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("访谈提纲");
  await dialog.getByTestId("dialog-close").click();
  await enter("已获授权：共享文字记录");
  await expect(guide).toContainText("点对话框的回形针上传录音");
  const excerpt = "午间下课后通常有好几个人一起进来借书。";
  const note = "访谈验收练习记录\n管理员：" + excerpt;
  if (source === "粘贴原文") await enter("原文：" + note);
  else {
    await page.getByTestId("chat-attachment-input").click();
    await page.getByTestId("chat-attachment-file-input").setInputFiles({
      name: "图书馆访谈笔记.txt", mimeType: "text/plain", buffer: Buffer.from(note),
    });
    await expect(page.locator('[data-testid^="chat-attach-material-att-chip-"]')).toHaveAttribute("data-status", "uploaded");
    await page.getByTestId("chat-attach-material-confirm").click();
    await enter("这是本次访谈的笔记。");
  }
  await expect(guide).toContainText("跳过照片");
  // A verified quote can be reviewed even while the optional photo choice is pending.
  await expect(guide.getByRole("region", { name: "本轮任务" })).toContainText("受访者原话");
  await expect(guide.getByRole("button", { name: "填写这一项" })).toBeEnabled();
  await enter("生成情境示意图");
  await expect.poll(async () => readAidtInterviewTranscript((await read()).content.draft.fields, id)).toMatchObject(source === "粘贴原文"
    ? { pasted: true, checked: false, locator: "粘贴原文开头", text: note }
    : { nativeDocument: { name: "图书馆访谈笔记.txt" }, text: expect.stringContaining(excerpt) });
  await page.reload();
  await expect(guide).toContainText(excerpt);
  await enter("填写：" + excerpt);
  await expect(guide).toContainText("待核对");
  await enter("确认");
  await enter("填写：管理员在午间借阅柜台整理还书时回答。");
  await expect(guide).toContainText("待核对");
  await enter("确认");
  await expect(guide).toContainText("核对发现卡");
  await enter("核对发现卡");
  await expect(guide).toContainText("确认发现卡");
  expect((await read()).content.draft.fields["interviewConfirmed:" + id]).not.toBe("true");
  await enter("确认发现卡");
  await expect(panel).toContainText(excerpt);
  await expect(panel.getByRole("textbox")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "编辑", exact: true })).toHaveCount(2);
  await expect(panel.getByRole("button", { name: "放大", exact: true })).toHaveCount(2);
  await expect(panel.getByRole("button", { name: "导出 PDF / 打印", exact: true })).toHaveCount(2);
  await page.reload();
  await expect(guide).toContainText("已生成");
  await expect(panel).toContainText(source === "粘贴原文" ? "粘贴原文开头" : "图书馆访谈笔记.txt");
});
