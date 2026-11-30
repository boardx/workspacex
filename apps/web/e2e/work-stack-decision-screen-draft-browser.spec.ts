import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { DecisionScreenDraftReadInput, DecisionScreenDraftReadOutput } from "@repo/contracts/decision-screen-candidate";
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

async function openPrivateChat(page: Page, projectId: string, title: string) {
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
  return DecisionScreenDraftReadOutput.parse(JSON.parse(values.messages.find(message => message.type === "tool")!.content));
}

test("private Chat reads the current D001 budget screen and refuses stale or foreign receipts", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const fixtureReceipts = JSON.parse(await readFile(process.env.CHAT_E2E_DECISION_SCREEN_RECEIPT_FILE!, "utf8"));
  const current = DecisionScreenDraftReadInput.parse(fixtureReceipts.current);
  const stale = DecisionScreenDraftReadInput.parse(fixtureReceipts.stale);
  const wire = (receipt: typeof current) => `D001-SCREEN ${JSON.stringify(receipt)}`;

  await login(page, fixture.visionCreditEmail);
  const threadId = await openPrivateChat(page, fixture.restructureProjectId, "Private budget screen");
  await sendInV2AndAwaitStoredReply(page, threadId, wire(current), [
    "Retained: baseline", "Excluded: over (above cap)", "Provide a CNY cost estimate for missing", "Risk assessment pending.",
  ]);
  const receipt = await toolResult(threadId);
  expect(receipt).toMatchObject({
    status: "read", receipt: { trialRunId: current.trialRunId, versionId: current.versionId, sha256: current.expectedSha256 },
    draft: {
      status: "needs-framing", riskHandoff: { pending: true },
      survivors: [{ optionId: "baseline", constraintSatisfied: true }, { optionId: "missing", constraintSatisfied: "unknown" }],
      screenedOut: [{ optionId: "over", reason: "violates-constraint", constraintId: "cap" }],
      openQuestions: ["Provide a CNY cost estimate for missing."],
    },
  });

  const persisted = (await listPersistedMessages(page, threadId, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.includes(current.trialRunId));
  expect(persisted?.text).toContain("Snapshot at time of read.");
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(persisted!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("private-decision-screen.png") });

  const staleThread = await openPrivateChat(page, fixture.restructureProjectId, "Revised budget check");
  await sendInV2AndAwaitStoredReply(page, staleThread, wire(stale), ["Current budget screen draft unavailable."]);
  const staleResult = await toolResult(staleThread);
  expect(staleResult).toEqual({ status: "unavailable" });

  const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await login(outsider, fixture.voiceCreditEmail);
    const inaccessible = await outsider.request.get(`/chat/threads/${threadId}/messages`, {
      headers: { Authorization: `Bearer ${await bearerOf(outsider)}` },
    });
    expect(inaccessible.status()).toBe(404);
    expect(await inaccessible.text()).not.toContain(current.trialRunId);
    const foreignThread = await openPrivateChat(outsider, fixture.projectId, "Foreign receipt check");
    await sendInV2AndAwaitStoredReply(outsider, foreignThread, wire(current), ["Current budget screen draft unavailable."]);
    const foreign = await toolResult(foreignThread);
    expect(foreign).toEqual({ status: "unavailable" });
    await info.attach("decision-screen-readback", {
      body: JSON.stringify({ threadId, receipt, persisted, staleResult, foreign, outsiderStatus: inaccessible.status() }),
      contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
