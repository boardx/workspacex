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


test("W002 receipt can no longer be read after the project facilitator revokes access", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const fixtureReceipts = JSON.parse(await readFile(process.env.CHAT_E2E_TASK_GATES_RECEIPT_FILE!, "utf8"));
  const current = TaskGatesDraftReadInput.parse(fixtureReceipts.current);
  const projectId = fixture.restructureProjectId;
  const privateLine = "L6: COMMIT D3 | I will prepare the staging area.";

  await login(page, fixture.visionCreditEmail);
  const threadId = await openProjectChat(page, projectId, "Private meeting commitments before revocation");
  await sendInV2AndAwaitStoredReply(page, threadId, `W002-TASK-GATES ${JSON.stringify(current)}`, [
    "Pending human review.", privateLine,
  ]);
  const receipt = await toolResult(threadId);
  expect(receipt).toMatchObject({ status: "read", receipt: current, draft: { status: "pending-human-review" } });

  const token = await bearerOf(page);
  const persisted = (await listPersistedMessages(page, threadId, token))
    .find(message => message.authorKind === "agent" && message.text.includes(current.trialRunId));
  expect(persisted?.text).toContain(privateLine);
  const draft = page.getByTestId("copilot-assistant-message").getByText(privateLine, { exact: false });
  await page.reload();
  await expect(draft).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("before-revocation.png") });

  const facilitator = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await login(facilitator, fixture.email);
    const apiOrigin = `http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}`;
    const removed = await facilitator.request.delete(
      `${apiOrigin}/projects/${projectId}/members/${fixture.visionCreditUserId}`,
      { headers: { Authorization: `Bearer ${await bearerOf(facilitator)}` } },
    );
    expect(removed.status(), await removed.text()).toBe(200);
    const revocation = await removed.json() as { projectId: string; userId: string; provenanceEventId: string };
    expect(revocation).toMatchObject({
      projectId, userId: fixture.visionCreditUserId, provenanceEventId: expect.stringMatching(/.+/),
    });

    await page.reload();
    const denied = await page.evaluate(async ({ path, bearer }) => {
      const response = await fetch(path, { headers: { Authorization: `Bearer ${bearer}` } });
      return { status: response.status, body: await response.text() };
    }, { path: `/chat/threads/${threadId}/messages`, bearer: token });
    expect(denied.status).toBe(404);
    expect(denied.body).not.toContain(current.trialRunId);
    expect(denied.body).not.toContain(privateLine);
    await expect(draft).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("chat-after-revocation.png") });
    await info.attach("w002-membership-revocation-evidence", {
      body: JSON.stringify({ threadId, receipt, persisted, revocation, deniedStatus: denied.status, denialBody: denied.body }),
      contentType: "application/json",
    });
  } finally {
    await facilitator.close();
  }
});
