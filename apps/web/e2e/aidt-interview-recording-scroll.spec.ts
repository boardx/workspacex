import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { createAidtFixtureProject, seedPriorWorkshopStages } from "./aidt-guide-fixture";
import { bearerOf } from "./chat-v2-send";

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
for (const width of [1280, 390]) {
  test(`legacy chat link keeps recording in the conversation at ${width}px and keeps transcribed text editable`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 660 });
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.getByTestId("login-email").fill(FULLSTACK_E2E.leadEmail);
    await page.getByTestId("login-password").fill(FULLSTACK_E2E.leadPassword);
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/home$/);
    const projectId = await createAidtFixtureProject(page, "录音滚动验收");
    const pathname = "/aidt/" + projectId;
    const prior = await seedPriorWorkshopStages(page, projectId, 1);
    const id = randomUUID();
    const questions = Array.from({ length: 16 }, (_, i) => `问题 ${i + 1}：请描述一次实际经历。`).join("\n");
    const response = await page.request.put("/__fullstack_api/projects/" + projectId + "/aidt/stages/2", {
      headers: { Authorization: "Bearer " + await bearerOf(page) },
      data: { operationId: randomUUID(), expectedRevision: 0, sourceStageRevisions: [{ stageId: 1, revision: prior!.revision }], content: { schemaVersion: 1,
        draft: { ideas: [], selectedIdeaId: "", fields: { ["interviewRecord:" + id]: JSON.stringify({
          version: 1, id, code: "U01", topicRevision: null, topic: "", goal: "", original: "初稿", adopted: questions,
          guideConfirmed: true, consent: { observedAt: new Date().toISOString(), notes: true, audio: true, capture: true, asr: true, photos: false },
        }) } } } },
    });
    expect(response.ok()).toBe(true);
    await page.goto(pathname + "?step=2&entity=" + id, { waitUntil: "domcontentloaded" });
    await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toMatch(/^thr_aidt_/);
    const thread = new URL(page.url()).searchParams.get("thread")!;
    await page.goto(pathname + "?" + new URLSearchParams({ step: "2", tool: "chat", thread, entity: id }), { waitUntil: "domcontentloaded" });
    const guide = page.getByTestId("aidt-field-guide");
    const input = page.getByTestId("copilotkit-v2-input");
    await expect(input).toBeVisible();
    const savedQuestions = guide.getByTestId("aidt-approved-outline");
    await savedQuestions.getByText("已确认的访谈提纲").click();
    await expect(savedQuestions).toContainText("问题 16");
    if (width < 768) await page.getByRole("button", { name: "查看访谈产物" }).click();
    const artifact = page.getByTestId("aidt-interview-artifacts");
    await expect(artifact.getByTestId("aidt-interview-question-list")).toContainText("问题 16");
    await expect(artifact.getByTestId("aidt-interview-finding")).toHaveCount(0);
    if (width < 768) await page.getByRole("button", { name: "返回对话" }).click();
    await expect(page.getByRole("link", { name: /工具与历史对话/ })).toHaveCount(0);
    const microphone = page.getByTestId("chat-task-workbench-composer-mic");
    await microphone.click();
    await page.getByTestId("chat-composer-recording-start").click();
    await expect(page.getByTestId("chat-mic-listening")).toBeVisible();
    await expect(page.getByTestId("chat-task-workbench-composer-recording-timer")).not.toHaveText("00:00");
    await microphone.click();
    await expect(microphone).toHaveAttribute("data-mic-status", "idle");
    await expect(input).toBeEditable();
    await expect(input).not.toHaveValue("");
    expect(new URL(page.url()).searchParams.get("thread")).toBe(thread);
    await page.screenshot({ path: test.info().outputPath("recording-" + width + ".png") });
  });
}
