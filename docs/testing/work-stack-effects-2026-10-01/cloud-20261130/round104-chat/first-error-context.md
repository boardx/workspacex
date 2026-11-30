# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: work-stack-task-gates-revocation-browser.spec.ts >> W002 receipt can no longer be read after the project facilitator revokes access
- Location: e2e/work-stack-task-gates-revocation-browser.spec.ts:38:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByTestId('project-access-denied')
Expected: visible
Timeout: 60000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 60000ms
  - waiting for getByTestId('project-access-denied')

```

```yaml
- text: "{\"error\":\"not_found\",\"traceId\":\"36416839-ad66-463b-b1e5-24d95f7d52ed\"}"
```

# Test source

```ts
  1  | import { readFile } from "node:fs/promises";
  2  | import { expect, test, type Page } from "@playwright/test";
  3  | import { TaskGatesDraftReadInput, TaskGatesDraftReadOutput } from "@repo/contracts/task-gates-source-candidate";
  4  | import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
  5  | import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
  6  | import { bearerOf, listPersistedMessages } from "./chat-v2-send";
  7  | import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";
  8  |
  9  | async function login(page: Page, email: string) {
  10 |   await page.goto("/login");
  11 |   await page.getByTestId("login-email").fill(email);
  12 |   await page.getByTestId("login-password").fill(fixture.password);
  13 |   await page.getByTestId("login-submit").click();
  14 |   await expect(page).toHaveURL(/\/home$/);
  15 | }
  16 |
  17 | async function openProjectChat(page: Page, projectId: string, title: string) {
  18 |   const response = await page.request.post("/chat/threads/mutate", {
  19 |     headers: { Authorization: `Bearer ${await bearerOf(page)}` },
  20 |     data: { op: "create", projectId, threadId: null, groupId: null, title,
  21 |       visibilityScope: "private", expectedVersion: null, reason: null },
  22 |   });
  23 |   expect(response.ok(), await response.text()).toBe(true);
  24 |   const { threadId } = await response.json() as { threadId: string };
  25 |   await page.goto(`/chat?projectId=${projectId}&thread=${threadId}`);
  26 |   return threadId;
  27 | }
  28 |
  29 | async function toolResult(threadId: string) {
  30 |   const remote = deriveRemoteThreadId(threadId);
  31 |   const state = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remote}/state`);
  32 |   expect(state.status).toBe(200);
  33 |   const { values } = await state.json() as { values: { messages: { type: string; content: string }[] } };
  34 |   return TaskGatesDraftReadOutput.parse(JSON.parse(values.messages.find(message => message.type === "tool")!.content));
  35 | }
  36 |
  37 |
  38 | test("W002 receipt can no longer be read after the project facilitator revokes access", async ({ page, browser }, info) => {
  39 |   test.setTimeout(240_000);
  40 |   const fixtureReceipts = JSON.parse(await readFile(process.env.CHAT_E2E_TASK_GATES_RECEIPT_FILE!, "utf8"));
  41 |   const current = TaskGatesDraftReadInput.parse(fixtureReceipts.current);
  42 |   const projectId = fixture.restructureProjectId;
  43 |   const privateLine = "L6: COMMIT D3 | I will prepare the staging area.";
  44 |
  45 |   await login(page, fixture.visionCreditEmail);
  46 |   const threadId = await openProjectChat(page, projectId, "Private meeting commitments before revocation");
  47 |   await sendInV2AndAwaitStoredReply(page, threadId, `W002-TASK-GATES ${JSON.stringify(current)}`, [
  48 |     "Pending human review.", privateLine,
  49 |   ]);
  50 |   const receipt = await toolResult(threadId);
  51 |   expect(receipt).toMatchObject({ status: "read", receipt: current, draft: { status: "pending-human-review" } });
  52 |
  53 |   const token = await bearerOf(page);
  54 |   const persisted = (await listPersistedMessages(page, threadId, token))
  55 |     .find(message => message.authorKind === "agent" && message.text.includes(current.trialRunId));
  56 |   expect(persisted?.text).toContain(privateLine);
  57 |   const draft = page.getByTestId("copilot-assistant-message").getByText(privateLine, { exact: false });
  58 |   await page.reload();
  59 |   await expect(draft).toBeVisible({ timeout: 60_000 });
  60 |   await page.screenshot({ path: info.outputPath("before-revocation.png") });
  61 |
  62 |   const facilitator = await browser.newPage({ baseURL: info.project.use.baseURL });
  63 |   try {
  64 |     await login(facilitator, fixture.email);
  65 |     const apiOrigin = `http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}`;
  66 |     const removed = await facilitator.request.delete(
  67 |       `${apiOrigin}/projects/${projectId}/members/${fixture.visionCreditUserId}`,
  68 |       { headers: { Authorization: `Bearer ${await bearerOf(facilitator)}` } },
  69 |     );
  70 |     expect(removed.status(), await removed.text()).toBe(200);
  71 |     const revocation = await removed.json() as { projectId: string; userId: string; provenanceEventId: string };
  72 |     expect(revocation).toMatchObject({
  73 |       projectId, userId: fixture.visionCreditUserId, provenanceEventId: expect.stringMatching(/.+/),
  74 |     });
  75 |
  76 |     const denied = await page.request.get(`/chat/threads/${threadId}/messages`, {
  77 |       headers: { Authorization: `Bearer ${token}` },
  78 |     });
  79 |     expect(denied.status()).toBe(404);
  80 |     const denialBody = await denied.text();
  81 |     expect(denialBody).not.toContain(current.trialRunId);
  82 |     expect(denialBody).not.toContain(privateLine);
  83 |
  84 |     await page.reload();
  85 |     await expect(draft).toHaveCount(0);
  86 |     await page.goto(`/projects/${projectId}`);
> 87 |     await expect(page.getByTestId("project-access-denied")).toBeVisible({ timeout: 60_000 });
     |                                                             ^ Error: expect(locator).toBeVisible() failed
  88 |     await page.screenshot({ path: info.outputPath("project-denied-after-revocation.png") });
  89 |     await info.attach("w002-membership-revocation-evidence", {
  90 |       body: JSON.stringify({ threadId, receipt, persisted, revocation, deniedStatus: denied.status(), denialBody }),
  91 |       contentType: "application/json",
  92 |     });
  93 |   } finally {
  94 |     await facilitator.close();
  95 |   }
  96 | });
  97 |
```