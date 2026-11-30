import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf, listPersistedMessages } from "./chat-v2-send";
import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";
import { W055_BROWSER_VERSIONS } from "./work-stack-process-fixture";

test("an ordinary member reads back a private draft bound to an exact unreviewed source", async ({ page }, info) => {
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

  const sha = (value: string) => createHash("sha256").update(value).digest("hex");
  const ref = { versionId: W055_BROWSER_VERSIONS.policy, expectedSha256: sha(sha("Review and archive the request.")) };
  const input = { request: "Compare intake options", evidence: [ref] };
  const wire = `D001-FRAME ${JSON.stringify(input)}`;
  await sendInV2AndAwaitStoredReply(page, threadId, wire, "Unreviewed source versions");
  const remote = deriveRemoteThreadId(threadId);
  const state = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remote}/state`);
  expect(state.status).toBe(200);
  const { values } = await state.json() as { values: { messages: { type: string; content: string }[] } };
  const receipt = DecisionFramingOutput.parse(JSON.parse(values.messages.find(message => message.type === "tool")!.content));
  expect(receipt).toMatchObject({ status: "draft", draft: {
    evidenceReviewed: false, recommendation: "no-recommendation", distributionAllowed: false,
    evidence: { status: "unreviewed", refs: [{ versionId: ref.versionId, sha256: ref.expectedSha256 }] },
  } });
  if (receipt.status !== "draft") throw new Error("Expected a draft");
  const binding = receipt.draft.evidence!.bindingSha256;
  const persisted = (await listPersistedMessages(page, threadId, await bearerOf(page))).find(message => message.authorKind === "agent" && message.text.includes(binding));
  expect(persisted?.text).not.toContain("Review and archive the request.");
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(persisted!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("private-evidence-draft.png") });

  const sharedThread = fixture.causalCheckThreadId;
  await page.goto(`/chat?projectId=${projectId}&thread=${sharedThread}`);
  await sendInV2AndAwaitStoredReply(page, sharedThread, wire, "Decision framing unavailable.");
  const refused = (await listPersistedMessages(page, sharedThread, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.includes("Decision framing unavailable."));
  expect(refused?.text).not.toContain(binding);
  await info.attach("decision-evidence-readback", {
    body: JSON.stringify({ threadId, receipt, persisted, refused }), contentType: "application/json",
  });
});
