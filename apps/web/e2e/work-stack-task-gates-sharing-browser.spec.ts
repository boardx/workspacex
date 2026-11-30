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

async function openProjectChat(page: Page, projectId: string, title: string, visibilityScope: "private" | "plenary") {
  const response = await page.request.post("/chat/threads/mutate", {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { op: "create", projectId, threadId: null, groupId: null, title,
      visibilityScope, expectedVersion: null, reason: null },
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

test("W002 receipts remain private to their exact owner, scope and digest", async ({ page }, info) => {
  test.setTimeout(240_000);
  const fixtureReceipts = JSON.parse(await readFile(process.env.CHAT_E2E_TASK_GATES_RECEIPT_FILE!, "utf8"));
  const current = TaskGatesDraftReadInput.parse(fixtureReceipts.current);
  const wrongDigest = (current.expectedSha256[0] === "0" ? "1" : "0") + current.expectedSha256.slice(1);
  const wire = (receipt: typeof current) => `W002-TASK-GATES ${JSON.stringify(receipt)}`;
  const projectId = fixture.restructureProjectId;
  await login(page, fixture.visionCreditEmail);

  const sharedThread = await openProjectChat(page, projectId, "Shared meeting commitments", "plenary");
  await sendInV2AndAwaitStoredReply(page, sharedThread, wire(current), ["Current commitment draft unavailable."]);
  const sharedTool = await toolResult(sharedThread);
  expect(sharedTool).toEqual({ status: "unavailable" });
  const sharedReply = (await listPersistedMessages(page, sharedThread, await bearerOf(page)))
    .find(item => item.authorKind === "agent");
  expect(sharedReply?.text).toBe("Current commitment draft unavailable.");
  expect(sharedReply?.text).not.toContain(current.trialRunId);

  const wrongThread = await openProjectChat(page, projectId, "Private receipt with incorrect digest", "private");
  await sendInV2AndAwaitStoredReply(page, wrongThread, wire({ ...current, expectedSha256: wrongDigest }),
    ["Current commitment draft unavailable."]);
  const wrongTool = await toolResult(wrongThread);
  expect(wrongTool).toEqual({ status: "unavailable" });

  const privateThread = await openProjectChat(page, projectId, "Private valid meeting commitments", "private");
  await sendInV2AndAwaitStoredReply(page, privateThread, wire(current), [
    "Pending human review.", "L6: COMMIT D3 | I will prepare the staging area.",
  ]);
  const privateTool = await toolResult(privateThread);
  expect(privateTool).toMatchObject({ status: "read", receipt: current, draft: { status: "pending-human-review" } });
  await page.screenshot({ path: info.outputPath("private-receipt.png") });
  await info.attach("w002-sharing-evidence", {
    body: JSON.stringify({ sharedThread, wrongThread, privateThread, sharedReply, sharedTool, wrongTool, privateTool }),
    contentType: "application/json",
  });
});
