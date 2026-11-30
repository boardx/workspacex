# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: work-stack-board-browser.spec.ts >> ordinary Chat reads the current project's Board task and keeps the answer after reload
- Location: e2e/work-stack-board-browser.spec.ts:28:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Board snapshot: todo; due 2026-01-09T16:00:00.000Z; source 12adad35c026348adc59053018ed8741288eeb24c846197dab040474ec97636c.', { exact: true })
Expected: visible
Error: strict mode violation: getByText('Board snapshot: todo; due 2026-01-09T16:00:00.000Z; source 12adad35c026348adc59053018ed8741288eeb24c846197dab040474ec97636c.', { exact: true }) resolved to 2 elements:
    1) <p>Board snapshot: todo; due 2026-01-09T16:00:00.000…</p> aka getByTestId('run-trace-progress-markdown').getByText('Board snapshot: todo; due')
    2) <p>Board snapshot: todo; due 2026-01-09T16:00:00.000…</p> aka getByTestId('chat-ai-markdown').getByText('Board snapshot: todo; due')

Call log:
  - Expect "toBeVisible" with timeout 60000ms
  - waiting for getByText('Board snapshot: todo; due 2026-01-09T16:00:00.000Z; source 12adad35c026348adc59053018ed8741288eeb24c846197dab040474ec97636c.', { exact: true })

```

# Page snapshot

```yaml
- generic [active] [ref=f3e1]:
  - alert [ref=f3e2]
  - generic [ref=f3e3]:
    - link "跳到主要内容" [ref=f3e4] [cursor=pointer]:
      - /url: "#wsx-main-content"
    - navigation "主导航" [ref=f3e6]:
      - button "组织菜单，当前：org org-chat-read-e2e" [ref=f3e8] [cursor=pointer]:
        - generic [ref=f3e9]: o
      - generic [ref=f3e10]:
        - generic [ref=f3e11]:
          - link "首页" [ref=f3e12] [cursor=pointer]:
            - /url: /home
          - link "对话" [ref=f3e16] [cursor=pointer]:
            - /url: /chat
        - generic [ref=f3e20]:
          - link "AIDT" [ref=f3e21] [cursor=pointer]:
            - /url: /aidt
          - link "项目" [ref=f3e26] [cursor=pointer]:
            - /url: /projects
        - generic [ref=f3e29]:
          - link "Board" [ref=f3e30] [cursor=pointer]:
            - /url: /studio/board
          - link "研究" [ref=f3e35] [cursor=pointer]:
            - /url: /research
          - link "访谈" [ref=f3e39] [cursor=pointer]:
            - /url: /itv
          - link "录音" [ref=f3e44] [cursor=pointer]:
            - /url: /rec
          - link "问卷" [ref=f3e46] [cursor=pointer]:
            - /url: /studio/survey
          - link "设计" [ref=f3e50] [cursor=pointer]:
            - /url: /studio/design-workbench
          - link "反馈草稿" [ref=f3e58] [cursor=pointer]:
            - /url: /studio/feedback-drafts
        - link "大脑" [ref=f3e62] [cursor=pointer]:
          - /url: /brain
      - generic [ref=f3e73]:
        - generic [ref=f3e74]:
          - button "任务提醒，1 条未读" [ref=f3e75] [cursor=pointer]:
            - generic [ref=f3e76]: "1"
          - generic [ref=f3e81]: 1 条未读
        - button "提交反馈" [ref=f3e82] [cursor=pointer]
        - button "个人菜单" [ref=f3e85] [cursor=pointer]:
          - generic [ref=f3e86]: C
    - main [ref=f3e89]:
      - generic [ref=f3e90]:
        - complementary [ref=f3e91]:
          - generic [ref=f3e92]:
            - img "WorkspaceX" [ref=f3e93]
            - generic "⌘K / Ctrl+K 搜索对话" [ref=f3e94]: ⌘K
          - generic [ref=f3e95]:
            - button "新建对话" [ref=f3e96] [cursor=pointer]
            - paragraph [ref=f3e98]: 本项目的对话，按对话权限可见
            - searchbox "搜索对话" [ref=f3e99]
          - generic [ref=f3e100]:
            - paragraph [ref=f3e101]: 今天
            - generic [ref=f3e102]:
              - button "Canvas guidance in real chat check thread 还没开始 · 06:51" [ref=f3e103] [cursor=pointer]:
                - generic [ref=f3e104]: Canvas guidance in real chat check thread
                - generic [ref=f3e105]:
                  - text: 还没开始
                  - generic [ref=f3e106]: · 06:51
              - button "置顶「Canvas guidance in real chat check thread」" [ref=f3e107] [cursor=pointer]
              - button "更多操作" [ref=f3e110] [cursor=pointer]
            - generic [ref=f3e115]:
              - button "Keyboard reachability check thread B 还没开始 · 06:51" [ref=f3e116] [cursor=pointer]:
                - generic [ref=f3e117]: Keyboard reachability check thread B
                - generic [ref=f3e118]:
                  - text: 还没开始
                  - generic [ref=f3e119]: · 06:51
              - button "置顶「Keyboard reachability check thread B」" [ref=f3e120] [cursor=pointer]
              - button "更多操作" [ref=f3e123] [cursor=pointer]
            - generic [ref=f3e128]:
              - button "Keyboard reachability check thread A 还没开始 · 06:51" [ref=f3e129] [cursor=pointer]:
                - generic [ref=f3e130]: Keyboard reachability check thread A
                - generic [ref=f3e131]:
                  - text: 还没开始
                  - generic [ref=f3e132]: · 06:51
              - button "置顶「Keyboard reachability check thread A」" [ref=f3e133] [cursor=pointer]
              - button "更多操作" [ref=f3e136] [cursor=pointer]
            - generic [ref=f3e141]:
              - button "Tool trace cross-run check fixture thread 已完成 · 06:51" [ref=f3e142] [cursor=pointer]:
                - generic [ref=f3e143]: Tool trace cross-run check fixture thread
                - generic [ref=f3e144]:
                  - text: 已完成
                  - generic [ref=f3e145]: · 06:51
              - button "置顶「Tool trace cross-run check fixture thread」" [ref=f3e146] [cursor=pointer]
              - button "更多操作" [ref=f3e149] [cursor=pointer]
            - generic [ref=f3e154]:
              - button "L2 rolling summary check fixture thread 已完成 · 06:51" [ref=f3e155] [cursor=pointer]:
                - generic [ref=f3e156]: L2 rolling summary check fixture thread
                - generic [ref=f3e157]:
                  - text: 已完成
                  - generic [ref=f3e158]: · 06:51
              - button "置顶「L2 rolling summary check fixture thread」" [ref=f3e159] [cursor=pointer]
              - button "更多操作" [ref=f3e162] [cursor=pointer]
            - generic [ref=f3e167]:
              - button "Diagram save/reopen roundtrip fixture thread 还没开始 · 06:51" [ref=f3e168] [cursor=pointer]:
                - generic [ref=f3e169]: Diagram save/reopen roundtrip fixture thread
                - generic [ref=f3e170]:
                  - text: 还没开始
                  - generic [ref=f3e171]: · 06:51
              - button "置顶「Diagram save/reopen roundtrip fixture thread」" [ref=f3e172] [cursor=pointer]
              - button "更多操作" [ref=f3e175] [cursor=pointer]
            - generic [ref=f3e180]:
              - button "Attachment preview fixture thread 还没开始 · 06:51" [ref=f3e181] [cursor=pointer]:
                - generic [ref=f3e182]: Attachment preview fixture thread
                - generic [ref=f3e183]:
                  - text: 还没开始
                  - generic [ref=f3e184]: · 06:51
              - button "置顶「Attachment preview fixture thread」" [ref=f3e185] [cursor=pointer]
              - button "更多操作" [ref=f3e188] [cursor=pointer]
            - generic [ref=f3e193]:
              - button "Image vision extraction fixture thread 还没开始 · 06:51" [ref=f3e194] [cursor=pointer]:
                - generic [ref=f3e195]: Image vision extraction fixture thread
                - generic [ref=f3e196]:
                  - text: 还没开始
                  - generic [ref=f3e197]: · 06:51
              - button "置顶「Image vision extraction fixture thread」" [ref=f3e198] [cursor=pointer]
              - button "更多操作" [ref=f3e201] [cursor=pointer]
            - generic [ref=f3e206]:
              - button "Context check fixture thread 还没开始 · 06:51" [ref=f3e207] [cursor=pointer]:
                - generic [ref=f3e208]: Context check fixture thread
                - generic [ref=f3e209]:
                  - text: 还没开始
                  - generic [ref=f3e210]: · 06:51
              - button "置顶「Context check fixture thread」" [ref=f3e211] [cursor=pointer]
              - button "更多操作" [ref=f3e214] [cursor=pointer]
            - generic [ref=f3e219]:
              - button "Causal check fixture thread 已完成 · 06:51" [ref=f3e220] [cursor=pointer]:
                - generic [ref=f3e221]: Causal check fixture thread
                - generic [ref=f3e222]:
                  - text: 已完成
                  - generic [ref=f3e223]: · 06:51
              - button "置顶「Causal check fixture thread」" [ref=f3e224] [cursor=pointer]
              - button "更多操作" [ref=f3e227] [cursor=pointer]
            - generic [ref=f3e232]:
              - button "Skill mount check fixture thread 还没开始 · 06:51" [ref=f3e233] [cursor=pointer]:
                - generic [ref=f3e234]: Skill mount check fixture thread
                - generic [ref=f3e235]:
                  - text: 还没开始
                  - generic [ref=f3e236]: · 06:51
              - button "置顶「Skill mount check fixture thread」" [ref=f3e237] [cursor=pointer]
              - button "更多操作" [ref=f3e240] [cursor=pointer]
        - generic [ref=f3e245]:
          - navigation "项目上下文" [ref=f3e246]:
            - link "返回项目" [ref=f3e247] [cursor=pointer]:
              - /url: /projects/project-chat-read-e2e-restructure?org=org-chat-read-e2e
            - generic [ref=f3e250]: project project-chat-read-e2e-restructure
          - generic [ref=f3e251]:
            - generic [ref=f3e252]: Causal check fixture thread
            - generic [ref=f3e253]: 按对话权限可见
          - generic [ref=f3e261]:
            - status [ref=f3e262]
            - generic [ref=f3e267]:
              - generic [ref=f3e268]:
                - generic [ref=f3e269]: BOARD-SNAPSHOT-BROWSER dba6629b-09d7-4f44-a4ec-9ad460a172ff
                - generic [ref=f3e272]:
                  - button "记住这句" [ref=f3e273] [cursor=pointer]
                  - button "Copy" [ref=f3e276] [cursor=pointer]
              - button "执行过程 · 历时 00:01 · 工具 1 次" [ref=f3e281] [cursor=pointer]
              - generic [ref=f3e286]:
                - generic [ref=f3e287]:
                  - generic [ref=f3e288]: D
                  - generic [ref=f3e289]: Deep Research Agent
                - generic [ref=f3e290]:
                  - paragraph [ref=f3e293]: "Board snapshot: todo; due 2026-01-09T16:00:00.000Z; source 12adad35c026348adc59053018ed8741288eeb24c846197dab040474ec97636c."
                  - generic [ref=f3e295]:
                    - button "复制消息" [ref=f3e296] [cursor=pointer]
                    - button "对 Agent 提反馈" [ref=f3e300] [cursor=pointer]
                    - generic [ref=f3e304]:
                      - button "有用" [ref=f3e305] [cursor=pointer]
                      - button "待改进" [ref=f3e308] [cursor=pointer]
                    - button "落地为产物（草稿）" [ref=f3e311] [cursor=pointer]
            - generic [ref=f3e318]:
              - generic [ref=f3e319]:
                - generic [ref=f3e320]:
                  - button "生成会话画布验收模板" [ref=f3e321] [cursor=pointer]
                  - button "关闭这条建议" [ref=f3e322] [cursor=pointer]
                - generic [ref=f3e326]:
                  - button "生成用户画像" [ref=f3e327] [cursor=pointer]
                  - button "关闭这条建议" [ref=f3e328] [cursor=pointer]
              - generic [ref=f3e333]:
                - textbox "消息内容" [ref=f3e335]:
                  - /placeholder: 输入任务目标，Shift+Enter 换行，Enter 发送
                - generic [ref=f3e336]:
                  - generic [ref=f3e337]:
                    - button "材料" [ref=f3e340] [cursor=pointer]
                    - button "技能" [ref=f3e345] [cursor=pointer]
                    - button "当前数字人：Deep Research Agent，点击更换" [ref=f3e350] [cursor=pointer]:
                      - generic [ref=f3e351]: D
                      - generic [ref=f3e352]: Deep Research Agent
                      - generic [ref=f3e353]: ▾
                  - generic [ref=f3e354]:
                    - generic [ref=f3e355]:
                      - status [ref=f3e356]
                      - button "开始语音输入" [ref=f3e357] [cursor=pointer]:
                        - generic [ref=f3e361]: 语音输入
                      - button "输入设备与录音选项" [ref=f3e363] [cursor=pointer]
                    - button "发送" [disabled]
        - complementary "任务检查器" [ref=f3e366]:
          - tablist "任务检查器页签" [ref=f3e367]:
            - tab "材料" [ref=f3e368] [cursor=pointer]
            - tab "产物" [ref=f3e371] [cursor=pointer]
            - tab "编制" [ref=f3e376] [cursor=pointer]
            - tab "记忆" [ref=f3e382] [cursor=pointer]
            - tab "运行详情" [ref=f3e393] [cursor=pointer]
          - button "展开任务检查器" [ref=f3e398] [cursor=pointer]
```

# Test source

```ts
  1  | import { deriveRemoteThreadId } from "../../api/src/infrastructure/agent-run/deep-agent-model-provider";
  2  | import { expect, test, type Page } from "@playwright/test";
  3  | import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
  4  | import { bearerOf, listPersistedMessages } from "./chat-v2-send";
  5  | import { sendInV2AndAwaitStoredReply } from "./support/chat-path-coverage";
  6  | 
  7  | async function login(page: Page, email: string) {
  8  |   await page.goto("/login");
  9  |   await page.getByTestId("login-email").fill(email);
  10 |   await page.getByTestId("login-password").fill(fixture.password);
  11 |   await page.getByTestId("login-submit").click();
  12 |   await expect(page).toHaveURL(/\/home$/);
  13 | }
  14 | 
  15 | async function callbackResult(threadId: string, taskId: string) {
  16 |   const remoteId = deriveRemoteThreadId(threadId);
  17 |   const response = await fetch(`http://127.0.0.1:${process.env.WORKSPACEX_DEEP_AGENT_PROVIDER_PORT}/threads/${remoteId}/state`);
  18 |   expect(response.status).toBe(200);
  19 |   const { values } = await response.json() as {
  20 |     values: { messages: { tool_calls?: { id: string; name: string; args: unknown }[]; tool_call_id?: string; content?: string }[] };
  21 |   };
  22 |   const call = values.messages.flatMap(message => message.tool_calls ?? []).find(tool => tool.name === "wx_board_task_snapshot");
  23 |   expect(call?.args).toEqual({ taskId });
  24 |   const receipt = values.messages.find(message => message.tool_call_id === call!.id);
  25 |   return JSON.parse(receipt!.content!);
  26 | }
  27 | 
  28 | test("ordinary Chat reads the current project's Board task and keeps the answer after reload", async ({ page, browser }, info) => {
  29 |   test.setTimeout(240_000);
  30 |   await login(page, fixture.visionCreditEmail);
  31 |   const thread = fixture.causalCheckThreadId;
  32 |   const dueAt = "2026-01-09T16:00:00.000Z";
  33 |   const created = await page.request.post(`http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}/tasks`, {
  34 |     headers: { Authorization: `Bearer ${await bearerOf(page)}` },
  35 |     data: { projectId: fixture.restructureProjectId, title: "Synthetic follow-up", ownerUserId: fixture.visionCreditUserId, status: "todo", dueAt },
  36 |   });
  37 |   expect(created.status(), await created.text()).toBe(201);
  38 |   const { id: taskId } = await created.json();
  39 |   const input = `BOARD-SNAPSHOT-BROWSER ${taskId}`;
  40 |   await page.goto(`/chat?projectId=${fixture.restructureProjectId}&thread=${thread}`);
  41 |   await sendInV2AndAwaitStoredReply(page, thread, input, `Board snapshot: todo; due ${dueAt}; source`);
  42 |   const answer = (await listPersistedMessages(page, thread, await bearerOf(page)))
  43 |     .find(message => message.authorKind === "agent" && message.text.startsWith("Board snapshot: todo;"));
  44 |   expect(answer?.text).toMatch(/source [a-f0-9]{64}\./);
  45 |   const allowedCallback = await callbackResult(thread, taskId);
  46 |   expect(allowedCallback).toMatchObject({ status: "read", facts: { status: "todo", dueAt }, source: { projectId: fixture.restructureProjectId, taskId } });
  47 |   expect(answer!.text).toContain(allowedCallback.source.sha256);
  48 |   await page.reload();
> 49 |   await expect(page.getByText(answer!.text, { exact: true })).toBeVisible({ timeout: 60_000 });
     |                                                               ^ Error: expect(locator).toBeVisible() failed
  50 |   await page.screenshot({ path: info.outputPath("reopened-board-answer.png") });
  51 | 
  52 |   const outsider = await browser.newPage({ baseURL: info.project.use.baseURL });
  53 |   try {
  54 |     await login(outsider, fixture.voiceCreditEmail);
  55 |     await outsider.goto(`/chat?projectId=${fixture.projectId}&thread=${fixture.threadId}`);
  56 |     await sendInV2AndAwaitStoredReply(outsider, fixture.threadId, input, "Board snapshot unavailable.");
  57 |     const rejected = (await listPersistedMessages(outsider, fixture.threadId, await bearerOf(outsider)))
  58 |       .find(message => message.authorKind === "agent" && message.text.includes("Board snapshot unavailable."));
  59 |     const refusedCallback = await callbackResult(fixture.threadId, taskId);
  60 |     expect(refusedCallback).toEqual({ status: "unavailable" });
  61 |     expect(rejected?.text).not.toContain(dueAt);
  62 |     expect(rejected?.text).not.toMatch(/source [a-f0-9]{64}/);
  63 |     await outsider.screenshot({ path: info.outputPath("outside-project-refusal.png") });
  64 |     await info.attach("board-readback", {
  65 |       body: JSON.stringify({ taskId, allowed: answer, refused: rejected, allowedCallback, refusedCallback }),
  66 |       contentType: "application/json",
  67 |     });
  68 |   } finally {
  69 |     await outsider.close();
  70 |   }
  71 | });
  72 | 
```