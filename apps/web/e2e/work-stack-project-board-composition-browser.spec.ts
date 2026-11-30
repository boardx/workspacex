import { expect, test, type Page } from "@playwright/test";
import { BoardTaskSnapshotOutput, ProjectReadOutput } from "@repo/contracts/standard-context-tools";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf } from "./chat-v2-send";
import { assertReopenedOrdinaryReply, runOrdinaryChatComposition } from "./support/ordinary-chat-composition";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

test("ordinary Chat selects single or composed authorized reads and preserves scoped history", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const projectId = fixture.restructureProjectId;
  const dueAt = "2026-01-09T16:00:00.000Z";
  await login(page, fixture.visionCreditEmail);
  const created = await page.request.post(`http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}/tasks`, {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { projectId, title: "Synthetic composition follow-up", ownerUserId: fixture.visionCreditUserId, status: "todo", dueAt },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id: taskId } = await created.json() as { id: string };
  const projectRequest = `PROJECT-CONTEXT ${projectId}`;
  const taskRequest = `${projectRequest} TASK ${taskId}`;
  const projectRead = { name: "wx_project_read", args: { projectId } };
  const boardRead = { name: "wx_board_task_snapshot", args: { taskId } };

  const initial = await runOrdinaryChatComposition(page, {
    projectId, title: "Project and specific task", prompt: taskRequest,
    expectedReply: ["Project context:", `Board snapshot: todo; due ${dueAt}`], expectedCalls: [projectRead, boardRead], reload: true,
  });
  const project = ProjectReadOutput.parse(JSON.parse(initial.calls[0]!.output));
  const board = BoardTaskSnapshotOutput.parse(JSON.parse(initial.calls[1]!.output));
  expect(project.overview.projectId).toBe(projectId);
  expect(board).toMatchObject({ status: "read", facts: { status: "todo", dueAt }, source: { projectId, taskId } });
  if (board.status !== "read") throw new Error("Board receipt unavailable");
  expect(initial.reply.text).toContain(board.source.sha256);
  await page.screenshot({ path: info.outputPath("combined-answer-reopened.png") });

  const changed = await page.request.patch(`http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}/tasks/${taskId}/status`, {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { toStatus: "in_progress", reason: null },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  expect(await changed.json()).toMatchObject({ fromStatus: "todo", toStatus: "in_progress" });

  const stale = await runOrdinaryChatComposition(page, {
    projectId, title: "Verify previous board snapshot", prompt: `${taskRequest} EXPECT ${board.source.sha256}`,
    expectedReply: "Board snapshot changed. Verify the current version before using it.",
    expectedCalls: [projectRead, { ...boardRead, args: { taskId, expectedSha256: board.source.sha256 } }],
    forbiddenText: [board.source.sha256, dueAt],
  });
  expect(JSON.parse(stale.calls[1]!.output)).toEqual({ status: "stale" });

  const current = await runOrdinaryChatComposition(page, {
    projectId, title: "Read current board snapshot", prompt: taskRequest,
    expectedReply: `Board snapshot: in_progress; due ${dueAt}`, expectedCalls: [projectRead, boardRead], reload: true,
  });
  const fresh = BoardTaskSnapshotOutput.parse(JSON.parse(current.calls[1]!.output));
  if (fresh.status !== "read") throw new Error("Current board receipt unavailable");
  expect(fresh.facts.status).toBe("in_progress");
  expect(fresh.source).toMatchObject({ projectId, taskId });
  expect(fresh.source.sha256).not.toBe(board.source.sha256);
  expect(current.reply.text).toContain(fresh.source.sha256);
  await page.screenshot({ path: info.outputPath("current-board-snapshot-reopened.png") });
  await assertReopenedOrdinaryReply(page, initial.threadId, initial.reply, projectId);

  const summary = await runOrdinaryChatComposition(page, {
    projectId, title: "Project only", prompt: projectRequest,
    expectedReply: `Project context: ${project.overview.name}.`, expectedCalls: [projectRead], reload: true,
  });

  const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await login(outsider, fixture.voiceCreditEmail);
    const denied = await runOrdinaryChatComposition(outsider, {
      projectId: fixture.projectId, title: "Foreign project request", prompt: taskRequest,
      expectedReply: "Project context unavailable. Board was not queried.", expectedCalls: [projectRead],
      forbiddenText: [project.overview.name, board.source.sha256, fresh.source.sha256, dueAt], reload: true,
    });
    expect(denied.calls[0]!.output).toContain("Workspace context unavailable or request refused; no content confirmed");
    await outsider.screenshot({ path: info.outputPath("scope-denial.png") });
    await info.attach("project-board-composition", {
      body: JSON.stringify({ initial, stale, current, summary, denied }),
      contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
