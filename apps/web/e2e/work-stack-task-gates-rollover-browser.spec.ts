import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { TaskGatesDraftReadInput, TaskGatesDraftReadOutput } from "@repo/contracts/task-gates-source-candidate";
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

async function toolResult(threadId: string) {
  const remote = deriveRemoteThreadId(threadId);
  const state = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remote}/state`);
  expect(state.status).toBe(200);
  const { values } = await state.json() as { values: { messages: { type: string; content: string }[] } };
  return TaskGatesDraftReadOutput.parse(JSON.parse(values.messages.find(message => message.type === "tool")!.content));
}



test("W002 preserves the history but refuses a fresh read after a live source revision", async ({ page }, info) => {
  test.setTimeout(240_000);
  const receiptFile = process.env.CHAT_E2E_TASK_GATES_RECEIPT_FILE!;
  const fixtureReceipts = JSON.parse(await readFile(receiptFile, "utf8"));
  const current = TaskGatesDraftReadInput.parse(fixtureReceipts.current);
  const projectId = fixture.restructureProjectId;
  const privateLine = "L6: COMMIT D3 | I will prepare the staging area.";
  const request = `W002-TASK-GATES ${JSON.stringify(current)}`;

  await login(page, fixture.visionCreditEmail);
  const historicalThread = await openProjectChat(page, projectId, "Historical meeting commitment snapshot");
  await sendInV2AndAwaitStoredReply(page, historicalThread, request, ["Pending human review.", privateLine]);
  const priorTool = await toolResult(historicalThread);
  expect(priorTool).toMatchObject({ status: "read", receipt: current, draft: { status: "pending-human-review" } });
  const historyUrl = page.url();
  const token = await bearerOf(page);
  const prior = (await listPersistedMessages(page, historicalThread, token))
    .find(message => message.authorKind === "agent" && message.text.includes(current.trialRunId));
  expect(prior?.text).toContain("Snapshot at time of read.");
  expect(prior?.text).toContain(privateLine);

  // The isolated fixture writes v2 through real PG and local object storage between browser requests.
  await promisify(execFile)("pnpm", ["--filter", "@repo/api", "exec", "tsx", "scripts/rollover-chat-task-gates-source-e2e.ts"], { timeout: 90_000 });
  const rollover = JSON.parse(await readFile(`${receiptFile}.rollover`, "utf8"));
  expect(rollover).toMatchObject({
    artifactId: fixtureReceipts.currentSource.artifactId,
    oldVersionId: fixtureReceipts.currentSource.versionId,
    oldSha256: fixtureReceipts.currentSource.contentHash,
    head: 2,
  });
  expect(rollover.newVersionId).toEqual(expect.any(String));
  expect(rollover.newVersionId).not.toBe(rollover.oldVersionId);
  expect(rollover.newSha256).not.toBe(rollover.oldSha256);

  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(prior!.text, { exact: true }))
    .toBeVisible({ timeout: 60_000 });
  const historical = (await listPersistedMessages(page, historicalThread, token))
    .find(message => message.authorKind === "agent" && message.text.includes(current.trialRunId));
  expect(historical).toEqual(prior);
  await page.screenshot({ path: info.outputPath("historical-snapshot-after-rollover.png") });

  const freshThread = await openProjectChat(page, projectId, "Fresh read of superseded notes receipt");
  await sendInV2AndAwaitStoredReply(page, freshThread, request, ["Current commitment draft unavailable."]);
  const freshTool = await toolResult(freshThread);
  expect(freshTool).toEqual({ status: "unavailable" });
  const fresh = (await listPersistedMessages(page, freshThread, token)).find(message => message.authorKind === "agent");
  expect(fresh?.text).toBe("Current commitment draft unavailable.");
  expect(fresh?.text).not.toContain(privateLine);
  await page.screenshot({ path: info.outputPath("fresh-read-rejected.png") });
  await info.attach("w002-source-rollover-evidence", {
    body: JSON.stringify({ historicalThread, freshThread, historyUrl, rollover, priorTool, historical, freshTool, fresh }),
    contentType: "application/json",
  });
});
