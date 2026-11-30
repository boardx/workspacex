import { expect, test, type Page } from "@playwright/test";
import { BoardTaskSnapshotOutput, ProjectReadOutput } from "@repo/contracts/standard-context-tools";
import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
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

async function openProjectChat(page: Page, projectId: string, title: string) {
  const response = await page.request.post("/chat/threads/mutate", {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { op: "create", projectId, threadId: null, groupId: null, title,
      visibilityScope: "private", expectedVersion: null, reason: null },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { threadId } = await response.json() as { threadId: string };
  await page.goto(`/chat?projectId=${projectId}&thread=${threadId}`);
  return threadId;
}

async function calls(threadId: string) {
  const remote = deriveRemoteThreadId(threadId);
  const response = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remote}/state`);
  expect(response.status).toBe(200);
  const { values } = await response.json() as {
    values: { messages: { tool_calls?: { id: string; name: string; args: unknown }[]; tool_call_id?: string; content: string }[] };
  };
  return values.messages.flatMap(message => message.tool_calls ?? []).map(call => ({
    ...call, output: values.messages.find(message => message.tool_call_id === call.id)?.content,
  }));
}

test("controlled Chat selects two authorized reads only when asked for a task in a visible project", async ({ page, browser }, info) => {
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

  const combinedThread = await openProjectChat(page, projectId, "Project and specific task");
  await sendInV2AndAwaitStoredReply(page, combinedThread, taskRequest, ["Project context:", `Board snapshot: todo; due ${dueAt}`]);
  const combined = await calls(combinedThread);
  expect(combined.map(call => [call.name, call.args])).toEqual([
    ["wx_project_read", { projectId }], ["wx_board_task_snapshot", { taskId }],
  ]);
  const project = ProjectReadOutput.parse(JSON.parse(combined[0]!.output!));
  const board = BoardTaskSnapshotOutput.parse(JSON.parse(combined[1]!.output!));
  expect(project.overview.projectId).toBe(projectId);
  expect(board).toMatchObject({ status: "read", facts: { status: "todo", dueAt }, source: { projectId, taskId } });
  if (board.status !== "read") throw new Error("Board receipt unavailable");
  const answer = (await listPersistedMessages(page, combinedThread, await bearerOf(page))).find(message => message.authorKind === "agent");
  expect(answer?.text).toContain(board.source.sha256);
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(answer!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("combined-answer-reopened.png") });

  const changed = await page.request.patch(`http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}/tasks/${taskId}/status`, {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { toStatus: "in_progress", reason: null },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  expect(await changed.json()).toMatchObject({ fromStatus: "todo", toStatus: "in_progress" });

  const pinnedThread = await openProjectChat(page, projectId, "Verify previous board snapshot");
  await sendInV2AndAwaitStoredReply(page, pinnedThread, `${taskRequest} EXPECT ${board.source.sha256}`,
    "Board snapshot changed. Verify the current version before using it.");
  const staleCalls = await calls(pinnedThread);
  expect(staleCalls.map(call => [call.name, call.args])).toEqual([
    ["wx_project_read", { projectId }], ["wx_board_task_snapshot", { taskId, expectedSha256: board.source.sha256 }],
  ]);
  expect(JSON.parse(staleCalls[1]!.output!)).toEqual({ status: "stale" });
  const staleAnswer = (await listPersistedMessages(page, pinnedThread, await bearerOf(page)))
    .find(message => message.authorKind === "agent");
  expect(staleAnswer?.text).not.toContain(board.source.sha256);
  expect(staleAnswer?.text).not.toContain(dueAt);

  const freshThread = await openProjectChat(page, projectId, "Read current board snapshot");
  await sendInV2AndAwaitStoredReply(page, freshThread, taskRequest, [`Board snapshot: in_progress; due ${dueAt}`]);
  const freshCalls = await calls(freshThread);
  const fresh = BoardTaskSnapshotOutput.parse(JSON.parse(freshCalls[1]!.output!));
  if (fresh.status !== "read") throw new Error("Current board receipt unavailable");
  expect(fresh.facts.status).toBe("in_progress");
  expect(fresh.source).toMatchObject({ projectId, taskId });
  expect(fresh.source.sha256).not.toBe(board.source.sha256);
  const freshAnswer = (await listPersistedMessages(page, freshThread, await bearerOf(page)))
    .find(message => message.authorKind === "agent");
  expect(freshAnswer?.text).toContain(fresh.source.sha256);
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(freshAnswer!.text, { exact: true }))
    .toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("current-board-snapshot-reopened.png") });
  await page.goto(`/chat?projectId=${projectId}&thread=${combinedThread}`);
  await expect(page.getByTestId("copilot-assistant-message").getByText(answer!.text, { exact: true }))
    .toBeVisible({ timeout: 60_000 });

  const summaryThread = await openProjectChat(page, projectId, "Project only");
  await sendInV2AndAwaitStoredReply(page, summaryThread, projectRequest, `Project context: ${project.overview.name}.`);
  const summary = await calls(summaryThread);
  expect(summary.map(call => call.name)).toEqual(["wx_project_read"]);

  const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await login(outsider, fixture.voiceCreditEmail);
    const deniedThread = await openProjectChat(outsider, fixture.projectId, "Foreign project request");
    await sendInV2AndAwaitStoredReply(outsider, deniedThread, taskRequest, "Project context unavailable. Board was not queried.");
    const denied = await calls(deniedThread);
    expect(denied.map(call => call.name)).toEqual(["wx_project_read"]);
    expect(denied[0]!.output).toContain("Workspace context unavailable or request refused; no content confirmed");
    expect(denied[0]!.output).not.toContain(project.overview.name);
    expect(denied[0]!.output).not.toContain(board.source.sha256);
    await outsider.screenshot({ path: info.outputPath("scope-denial.png") });
    await info.attach("project-board-composition", {
      body: JSON.stringify({ combinedThread, pinnedThread, freshThread, summaryThread, deniedThread,
        combined, staleCalls, freshCalls, summary, denied, answer, staleAnswer, freshAnswer }),
      contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
