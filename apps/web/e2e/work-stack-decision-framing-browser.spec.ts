import { expect, test } from "@playwright/test";
import { DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf, listPersistedMessages } from "./chat-v2-send";
import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";

async function readToolReceipt(threadId: string) {
  const remoteId = deriveRemoteThreadId(threadId);
  const response = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remoteId}/state`);
  expect(response.status).toBe(200);
  const { values } = await response.json() as {
    values: { messages: { tool_calls?: { id: string; name: string }[]; tool_call_id?: string; content?: string }[] };
  };
  const call = values.messages.flatMap(message => message.tool_calls ?? []).find(tool => tool.name === "wx_decision_framing");
  expect(call).toBeDefined();
  const receipt = values.messages.find(message => message.tool_call_id === call!.id);
  return DecisionFramingOutput.parse(JSON.parse(receipt!.content!));
}

test("ordinary Chat produces a review-only decision draft and preserves it after refresh", async ({ page }, info) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.getByTestId("login-email").fill(fixture.visionCreditEmail);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
  const threadId = fixture.causalCheckThreadId;
  await page.goto(`/chat?projectId=${fixture.restructureProjectId}&thread=${threadId}`);

  const request = "Should the synthetic team keep the current intake?";
  await sendInV2AndAwaitStoredReply(page, threadId, `D001-FRAME ${JSON.stringify({ request })}`, "options, baseline, criteria");
  const incomplete = await readToolReceipt(threadId);
  expect(incomplete).toMatchObject({
    status: "draft", draft: { status: "needs-framing", framingGaps: ["options", "baseline", "criteria"], ratings: [] },
  });

  const input = {
    request, options: [{ optionId: "current", title: "Keep current intake", isBaseline: true }, { optionId: "pilot", title: "Trial a shared intake queue" }],
    criteria: [{ criterionId: "wait", label: "Wait time", direction: "lower-better" }],
  };
  await sendInV2AndAwaitStoredReply(page, threadId, `D001-FRAME ${JSON.stringify(input)}`, ["Trial a shared intake queue", "No recommendation"]);
  const framed = await readToolReceipt(threadId);
  expect(framed).toMatchObject({
    status: "draft", draft: {
      status: "framed-for-review", framingGaps: [], evidenceReviewed: false, recommendation: "no-recommendation", distributionAllowed: false,
      ratings: [{ optionId: "current", criterionId: "wait", status: "unknown" }, { optionId: "pilot", criterionId: "wait", status: "unknown" }],
    },
  });
  const persisted = (await listPersistedMessages(page, threadId, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.includes("Trial a shared intake queue"));
  expect(persisted?.text).toContain("Not for distribution.");
  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(persisted!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("decision-draft-reopened.png") });
  await info.attach("decision-framing-readback", {
    body: JSON.stringify({ incomplete, framed, persisted }), contentType: "application/json",
  });
});
