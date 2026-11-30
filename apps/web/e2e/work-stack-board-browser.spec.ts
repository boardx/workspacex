import { expect, test, type Page } from "@playwright/test";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf, listPersistedMessages } from "./chat-v2-send";
import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

test("ordinary Chat reads the current project's Board task and keeps the answer after reload", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await login(page, fixture.visionCreditEmail);
  const thread = fixture.causalCheckThreadId;
  const dueAt = "2026-01-09T16:00:00.000Z";
  const created = await page.request.post("/tasks", {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { projectId: fixture.restructureProjectId, title: "Synthetic follow-up", ownerUserId: fixture.visionCreditUserId, status: "todo", dueAt },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id: taskId } = await created.json();
  const input = `BOARD-SNAPSHOT-BROWSER ${taskId}`;
  await page.goto(`/chat?projectId=${fixture.restructureProjectId}&thread=${thread}`);
  await sendInV2AndAwaitStoredReply(page, thread, input, `Board snapshot: todo; due ${dueAt}; source`);
  const answer = (await listPersistedMessages(page, thread, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.startsWith("Board snapshot: todo;"));
  expect(answer?.text).toMatch(/source [a-f0-9]{64}\./);
  await page.reload();
  await expect(page.getByText(answer!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("reopened-board-answer.png") });

  const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await login(outsider, fixture.voiceCreditEmail);
    await outsider.goto(`/chat?projectId=${fixture.projectId}&thread=${fixture.threadId}`);
    await sendInV2AndAwaitStoredReply(outsider, fixture.threadId, input, "Board snapshot unavailable.");
    const rejected = (await listPersistedMessages(outsider, fixture.threadId, await bearerOf(outsider)))
      .find(message => message.authorKind === "agent" && message.text.includes("Board snapshot unavailable."));
    expect(rejected?.text).not.toContain(dueAt);
    expect(rejected?.text).not.toMatch(/source [a-f0-9]{64}/);
    await outsider.screenshot({ path: info.outputPath("outside-project-refusal.png") });
    await info.attach("board-readback", {
      body: JSON.stringify({ taskId, allowed: answer, refused: rejected }),
      contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
