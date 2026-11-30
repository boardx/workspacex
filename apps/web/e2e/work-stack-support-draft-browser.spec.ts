import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { SupportDraftReadOutput } from "@repo/contracts/support-reply-candidate";
import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf, listPersistedMessages } from "./chat-v2-send";
import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";


test("an ordinary member reads their exact unsent support draft in private Chat", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(fixture.visionCreditEmail);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  const projectId = fixture.restructureProjectId;
  const threadResponse = await page.request.post("/chat/threads/mutate", {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { op: "create", projectId, threadId: null, groupId: null, title: "Private support draft",
      visibilityScope: "private", expectedVersion: null, reason: null },
  });
  expect(threadResponse.ok(), await threadResponse.text()).toBe(true);
  const { threadId } = await threadResponse.json() as { threadId: string };
  expect(threadId).toBeTruthy();
  await page.goto(`/chat?projectId=${projectId}&thread=${threadId}`);

  const locator = JSON.parse(await readFile(process.env.CHAT_E2E_SUPPORT_RECEIPT_FILE!, "utf8")) as {
    trialRunId: string; versionId: string; expectedSha256: string;
  };
  const wire = `D006-READ ${JSON.stringify(locator)}`;
  await sendInV2AndAwaitStoredReply(page, threadId, wire, ["Unsent support draft", "To confirm: verified setup steps"]);
  const remote = deriveRemoteThreadId(threadId);
  const state = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remote}/state`);
  expect(state.status).toBe(200);
  const { values } = await state.json() as { values: { messages: { type: string; content: string }[] } };
  const receipt = SupportDraftReadOutput.parse(JSON.parse(values.messages.find(message => message.type === "tool")!.content));
  expect(receipt).toMatchObject({ status: "read",
    receipt: { trialRunId: locator.trialRunId, versionId: locator.versionId, sha256: locator.expectedSha256 },
    draft: { status: "draft", sent: false, needsHumanReview: true, commitments: [],
      factSlots: [{ slotId: "setup", source: "unfilled" }] },
  });
  const persisted = (await listPersistedMessages(page, threadId, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.includes(locator.trialRunId));
  expect(persisted?.text).toContain("Human review required.");
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(persisted!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("private-support-draft.png") });

  const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await outsider.goto("/login");
    await outsider.getByTestId("login-email").fill(fixture.voiceCreditEmail);
    await outsider.getByTestId("login-password").fill(fixture.password);
    await outsider.getByTestId("login-submit").click();
    await expect(outsider).toHaveURL(/\/home$/);
    const inaccessible = await outsider.request.get(`/chat/threads/${threadId}/messages`, {
      headers: { Authorization: `Bearer ${await bearerOf(outsider)}` },
    });
    expect(inaccessible.status()).toBe(404);
    expect(await inaccessible.text()).not.toContain(locator.trialRunId);
    await info.attach("support-draft-readback", {
      body: JSON.stringify({ threadId, receipt, persisted, outsiderStatus: inaccessible.status() }), contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
