import { expect, test, type Page } from "@playwright/test";
import { ProcessInputInspectionOutput } from "@repo/contracts/standard-context-tools";
import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
import { bearerOf, listPersistedMessages } from "./chat-v2-send";
import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";
import { W055_BROWSER_VERSIONS as versions } from "./work-stack-process-fixture";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(fixture.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}

async function receipt(threadId: string) {
  const remoteId = deriveRemoteThreadId(threadId);
  const response = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remoteId}/state`);
  expect(response.status).toBe(200);
  const { values } = await response.json() as {
    values: { messages: { tool_calls?: { id: string; name: string }[]; tool_call_id?: string; content?: string }[] };
  };
  const call = values.messages.flatMap(message => message.tool_calls ?? []).find(tool => tool.name === "wx_process_input_inspection");
  expect(call).toBeDefined();
  const result = values.messages.find(message => message.tool_call_id === call!.id);
  return ProcessInputInspectionOutput.parse(JSON.parse(result!.content!));
}

test("ordinary Chat reads W055 preparation gaps for the current project and keeps the result after reload", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const thread = fixture.causalCheckThreadId;
  const observationGap = "NO_OBSERVATIONAL_SOURCE_DECLARED";
  await login(page, fixture.visionCreditEmail);
  await page.goto(`/chat?projectId=${fixture.restructureProjectId}&thread=${thread}`);

  await sendInV2AndAwaitStoredReply(page, thread, `W055-BROWSER ${versions.policy}`, observationGap);
  const initial = await receipt(thread);
  expect(initial).toMatchObject({ status: "read", result: { sources: [{ versionId: versions.policy }], issues: expect.arrayContaining([observationGap]) }, preview: { status: "blocked", evidence: "missing" } });

  const both = `W055-BROWSER ${versions.policy} ${versions.event}`;
  await sendInV2AndAwaitStoredReply(page, thread, both, versions.event);
  const expanded = await receipt(thread);
  expect(expanded).toMatchObject({
    status: "read", result: {
      sources: [{ versionId: versions.policy }, { versionId: versions.event }],
      issues: expect.arrayContaining(["PROCESS_OWNER_BINDING_UNRESOLVED", "POLICY_REFERENCE_NOT_RESOLVED"]),
      ownerBindingVerified: false, observationVerified: false, workflowReady: false, writes: false,
    },
    preview: { status: "blocked", evidence: "declared-unverified", blockedAt: "intake", nextReview: "confirm-owner-and-policy" },
  });
  if (expanded.status !== "read") throw new Error("Process inspection returned no sources");
  expect(expanded.result.issues).not.toContain(observationGap);
  const digest = expanded.result.sources[1]!.contentHash;
  const answer = (await listPersistedMessages(page, thread, await bearerOf(page)))
    .find(message => message.authorKind === "agent" && message.text.includes(digest));
  expect(answer?.text).toContain(versions.event);
  expect(answer?.text).toContain(expanded.preview.sha256);
  expect(answer?.text).toContain("Plan blocked at intake until owner and policy are confirmed.");
  expect(answer?.text).not.toContain(observationGap);

  await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(answer!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: info.outputPath("reopened-process-inspection.png") });

  const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await login(outsider, fixture.voiceCreditEmail);
    await outsider.goto(`/chat?projectId=${fixture.projectId}&thread=${fixture.threadId}`);
    await sendInV2AndAwaitStoredReply(outsider, fixture.threadId, both, "Process inspection unavailable.");
    const denied = await receipt(fixture.threadId);
    expect(denied).toEqual({ status: "unavailable" });
    const refusal = (await listPersistedMessages(outsider, fixture.threadId, await bearerOf(outsider)))
      .find(message => message.authorKind === "agent" && message.text.includes("Process inspection unavailable."));
    expect(refusal?.text).not.toContain(digest);
    await outsider.screenshot({ path: info.outputPath("outside-project-refusal.png") });
    await info.attach("process-inspection-readback", {
      body: JSON.stringify({ initial, expanded, answer, denied, refusal }), contentType: "application/json",
    });
  } finally {
    await outsider.close();
  }
});
