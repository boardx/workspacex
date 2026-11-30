import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf, listPersistedMessages } from "./chat-v2-send";
import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";


test("an ordinary member reads a saved gap receipt in a private decision draft", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(fixture.visionCreditEmail);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  const projectId = fixture.restructureProjectId;
  const threadResponse = await page.request.post("/chat/threads/mutate", {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { op: "create", projectId, threadId: null, groupId: null, title: "Private decision draft",
      visibilityScope: "private", expectedVersion: null, reason: null },
  });
  expect(threadResponse.ok(), await threadResponse.text()).toBe(true);
  const { threadId } = await threadResponse.json() as { threadId: string };
  expect(threadId).toBeTruthy();
  await page.goto(`/chat?projectId=${projectId}&thread=${threadId}`);

  const gapReceipt = JSON.parse(await readFile(process.env.CHAT_E2E_GAP_RECEIPT_FILE!, "utf8")) as {
    trialRunId: string; versionId: string; expectedSha256: string;
  };
  const input = { request: "Prepare the decision evidence gaps", gapReceipt };
  const wire = `D001-FRAME ${JSON.stringify(input)}`;
  await sendInV2AndAwaitStoredReply(page, threadId, wire, ["Saved gap receipt", "claim-20=insufficient"]);
  const remote = deriveRemoteThreadId(threadId);
  const state = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remote}/state`);
  expect(state.status).toBe(200);
  const { values } = await state.json() as { values: { messages: { type: string; content: string }[] } };
  const receipt = DecisionFramingOutput.parse(JSON.parse(values.messages.find(message => message.type === "tool")!.content));
  expect(receipt).toMatchObject({ status: "draft", draft: {
    evidenceReviewed: false, recommendation: "no-recommendation", distributionAllowed: false,
    evidenceGaps: {
      receipt: { trialRunId: gapReceipt.trialRunId, versionId: gapReceipt.versionId, sha256: gapReceipt.expectedSha256 },
      report: { findings: [], unansweredQuestions: [18, 19, 20].map(value => ({ questionId: `claim-${value}`, why: "insufficient" })) },
    },
  } });
  const persisted = (await listPersistedMessages(page, threadId, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.includes(gapReceipt.expectedSha256));
  expect(persisted?.text).toContain("No findings.");
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(persisted!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("private-gap-draft.png") });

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
    expect(await inaccessible.text()).not.toContain(gapReceipt.expectedSha256);
    await info.attach("gap-draft-readback", {
      body: JSON.stringify({ threadId, receipt, persisted, outsiderStatus: inaccessible.status() }), contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
