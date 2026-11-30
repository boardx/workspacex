import { expect, type Page } from "@playwright/test";
import { deriveRemoteThreadId, turnMessageId } from "../../../api/src/infrastructure/agent-run/deep-agent-model-provider";
import {
  awaitAssistantReply, bearerOf, listPersistedMessages, sendViaWorkbench, snapshotMessageIds, type PersistedMessage,
} from "../chat-v2-send";

type ToolCall = { id: string; name: string; args: unknown };
type RemoteMessage = { id?: string; type?: string; tool_calls?: ToolCall[]; tool_call_id?: string; content: string };
type Scenario = {
  projectId: string;
  title: string;
  prompt: string;
  expectedReply: string | readonly string[];
  expectedCalls: ReadonlyArray<{ name: string; args: unknown }>;
  forbiddenText?: readonly string[];
  reload?: boolean;
};

function projectChatHref(projectId: string, threadId: string) {
  return `/chat?${new URLSearchParams({ projectId, thread: threadId })}`;
}

async function openProjectChat(page: Page, projectId: string, title: string) {
  const response = await page.request.post("/chat/threads/mutate", {
    headers: { Authorization: `Bearer ${await bearerOf(page)}` },
    data: { op: "create", projectId, threadId: null, groupId: null, title,
      visibilityScope: "private", expectedVersion: null, reason: null },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { threadId } = await response.json() as { threadId: string };
  await page.goto(projectChatHref(projectId, threadId));
  return threadId;
}

async function currentToolCalls(threadId: string, runId: string) {
  const port = process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT;
  if (!port || !/^\d+$/.test(port)) throw new Error("Controlled provider loopback port is missing");
  const remoteId = deriveRemoteThreadId(threadId);
  const response = await fetch(`http://127.0.0.1:${port}/threads/${remoteId}/state`);
  expect(response.status).toBe(200);
  const { values } = await response.json() as { values: { messages: RemoteMessage[] } };
  const anchor = turnMessageId(runId, "user");
  const candidates = values.messages.flatMap((message, index) => message.type === "human" && message.id === anchor ? [index] : []);
  expect(candidates, "Controlled tool trace must be anchored to the actual newly persisted run").toHaveLength(1);
  const current = values.messages.slice(candidates[0]! + 1);
  expect(current.some(message => message.type === "human")).toBe(false);
  const calls = current.flatMap(message => message.tool_calls ?? []);
  expect(new Set(calls.map(call => call.id)).size).toBe(calls.length);
  return calls.map(call => {
    const results = current.filter(message => message.type === "tool" && message.tool_call_id === call.id);
    expect(results, `Exact single observed output for ${call.name}`).toHaveLength(1);
    return { ...call, output: results[0]!.content };
  });
}

export async function assertReopenedOrdinaryReply(page: Page, threadId: string, reply: PersistedMessage, projectId?: string) {
  if (projectId) await page.goto(projectChatHref(projectId, threadId));
  else await page.reload();
  await expect(page.getByTestId("copilot-assistant-message").getByText(reply.text, { exact: true }))
    .toBeVisible({ timeout: 60_000 });
  const persisted = await listPersistedMessages(page, threadId, await bearerOf(page));
  expect(persisted.filter(message => message.id === reply.id)).toEqual([reply]);
}

/** Real product entry, durable HTTP readback and controlled current-turn trace. */
export async function runOrdinaryChatComposition(page: Page, scenario: Scenario) {
  const threadId = await openProjectChat(page, scenario.projectId, scenario.title);
  const bearer = await bearerOf(page);
  const known = await snapshotMessageIds(page, threadId, bearer);
  await sendViaWorkbench(page, scenario.prompt);
  const reply = await awaitAssistantReply(page, threadId, bearer, known, 180_000);
  const expected = typeof scenario.expectedReply === "string" ? [scenario.expectedReply] : scenario.expectedReply;
  for (const text of expected) expect(reply.text).toContain(text);

  const calls = await currentToolCalls(threadId, reply.agentRunId!);
  expect(calls.map(({ name, args }) => ({ name, args }))).toEqual(scenario.expectedCalls);
  for (const secret of scenario.forbiddenText ?? []) {
    expect(reply.text).not.toContain(secret);
    for (const call of calls) expect(call.output).not.toContain(secret);
  }
  if (scenario.reload) await assertReopenedOrdinaryReply(page, threadId, reply);
  return { threadId, reply, calls };
}
