# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: work-stack-s158-browser.spec.ts >> S158 report is downloadable after ordinary member reopens Chat
- Location: e2e/work-stack-s158-browser.spec.ts:16:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Validation report ready.', { exact: true })
Expected: visible
Timeout: 90000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 90000ms
  - waiting for getByText('Validation report ready.', { exact: true })

```

```yaml
- alert
- link "跳到主要内容":
  - /url: "#wsx-main-content"
- navigation "主导航":
  - button "组织菜单，当前：org org-chat-read-e2e"
  - link "首页":
    - /url: /home
  - link "对话":
    - /url: /chat
  - link "AIDT":
    - /url: /aidt
  - link "项目":
    - /url: /projects
  - link "Board":
    - /url: /studio/board
  - link "研究":
    - /url: /research
  - link "访谈":
    - /url: /itv
  - link "录音":
    - /url: /rec
  - link "问卷":
    - /url: /studio/survey
  - link "设计":
    - /url: /studio/design-workbench
  - link "反馈草稿":
    - /url: /studio/feedback-drafts
  - link "大脑":
    - /url: /brain
  - link "组织后台":
    - /url: /admin
  - button "任务提醒，1 条未读":
    - img
  - text: 1 条未读
  - button "提交反馈"
  - button "个人菜单"
- main:
  - complementary:
    - img "WorkspaceX"
    - text: ⌘K
    - button "新建对话"
    - paragraph: 本项目的对话，按对话权限可见
    - searchbox "搜索对话"
    - paragraph: 今天
    - button "Canvas guidance in real chat check thread 还没开始 · 04:54"
    - button "置顶「Canvas guidance in real chat check thread」"
    - button "更多操作"
    - button "Keyboard reachability check thread B 还没开始 · 04:54"
    - button "置顶「Keyboard reachability check thread B」"
    - button "更多操作"
    - button "Keyboard reachability check thread A 还没开始 · 04:54"
    - button "置顶「Keyboard reachability check thread A」"
    - button "更多操作"
    - button "Tool trace cross-run check fixture thread 已完成 · 04:54"
    - button "置顶「Tool trace cross-run check fixture thread」"
    - button "更多操作"
    - button "L2 rolling summary check fixture thread 已完成 · 04:54"
    - button "置顶「L2 rolling summary check fixture thread」"
    - button "更多操作"
    - button "Diagram save/reopen roundtrip fixture thread 还没开始 · 04:54"
    - button "置顶「Diagram save/reopen roundtrip fixture thread」"
    - button "更多操作"
    - button "Attachment preview fixture thread 还没开始 · 04:54"
    - button "置顶「Attachment preview fixture thread」"
    - button "更多操作"
    - button "Image vision extraction fixture thread 还没开始 · 04:54"
    - button "置顶「Image vision extraction fixture thread」"
    - button "更多操作"
    - button "Context check fixture thread 还没开始 · 04:54"
    - button "置顶「Context check fixture thread」"
    - button "更多操作"
    - button "Causal check fixture thread 已完成 · 04:54"
    - button "置顶「Causal check fixture thread」"
    - button "更多操作"
    - button "Skill mount check fixture thread 还没开始 · 04:54"
    - button "置顶「Skill mount check fixture thread」"
    - button "更多操作"
  - navigation "项目上下文":
    - link "返回项目":
      - /url: /projects/project-chat-read-e2e-restructure?org=org-chat-read-e2e
    - text: project project-chat-read-e2e-restructure
  - text: Causal check fixture thread 按对话权限可见
  - button "分享"
  - status: 本次处理已结束，请查看任务结果。
  - text: "S158-BROWSER-VALIDATE: check the synthetic duplicate key"
  - button "记住这句"
  - button "Copy"
  - button "执行过程 · 历时 00:46 · 工具 2 次"
  - text: 计划 3/3
  - list:
    - listitem: 理解用户问题
    - listitem:
      - text: 查询当前时间
      - group: 1 个动作
    - listitem: 组织最终回答
  - text: Read Agent
  - paragraph: "[skill-catalog-seen:]chat-read-e2e-hypothesis-tree [skill:]MOUNTPROOF-9317 [retrieved:]chat-attachment 根据查询结果回答你：\"S158-BROWSER-VALIDATE: check the synthetic duplicate key"
  - paragraph: "Trusted Skill package directories relative to SKILL_SANDBOX_INPUT_DIR: [{\"name\":\"chat-read-e2e-hypothesis-tree\",\"directory\":\"skill-packages/ac4e1ac0c8a6f94a95027be6a82ca04e0b22bf07e57c9cf34b9e1ab5e6b3b124\"},{\"name\":\"pdf-create\",\"directory\":\"skill-packages/111245ebe8e06a8fcbf271f15705823e79945e915de5b9af8e565132c2b208e8\"},{\"name\":\"pptx-create\",\"directory\":\"skill-packages/1db1aa32239213030c189e887e6ec07f4854727a34e22039e60894334663c064\"},{\"name\":\"docx-create\",\"directory\":\"skill-packages/432eded85aae2e7b139fd11b2f6e8d7493619a7d834b90bde8abff8719f4bcfe\"},{\"name\":\"xlsx-create\",\"directory\":\"skill-packages/643798b95b23dd343356b87cf9f0674331c779e4c8c90493939b7d2266b32e89\"},{\"name\":\"pdf-create\",\"directory\":\"skill-packages/72e21451833a36782c36cc86db2ad449d7140f8081f2b2668796eef109e1726e\"},{\"name\":\"aidt-iterate\",\"directory\":\"skill-packages/ecff56d7ec5764066ebad0f6e4c376fae312cb01301fff12883e37b86d613cfc\"},{\"name\":\"aidt-understand\",\"directory\":\"skill-packages/76ffc9ae4d25126fd72e96a817e8dba69ce6025b76dd5ff73f70bdfa52d9e848\"},{\"name\":\"aidt-define\",\"directory\":\"skill-packages/37ca52eb8138ec0cf1b36ef70235f47fdcf234f45f32c0e84467a12ec8cad3fa\"},{\"name\":\"aidt-ideate\",\"directory\":\"skill-packages/febeb81e554846964df6fcf47cbd262d4f1b731ba14f04c2e3504e2b6598efa7\"},{\"name\":\"aidt-prototype\",\"directory\":\"skill-packages/0738cbfe5354cc1d6c5565eaa31ec8fe94db222ec69b7c628da0fa5b80f1cecb\"},{\"name\":\"aidt-empathize\",\"directory\":\"skill-packages/d258f4faa933b10d7f471aa26f34cd0229672593835abc94485ae63de68ec5b0\"},{\"name\":\"dt-summarize-project\",\"directory\":\"skill-packages/972e2d3d49b1fc4f58d0fae2725eebd8ee11bacaac1ba06ff04d32314cd195f6\"},{\"name\":\"web-research\",\"directory\":\"skill-packages/478b1e131032a504807e241e62086069f735217c57b15e2b3a4914946e9033e6\"},{\"name\":\"web-artifact\",\"directory\":\"skill-packages/a25e6255cb2efd79a059adaf45e33d33f883ca23db101b7f7b776a694b0ef429\"},{\"name\":\"data-visualization\",\"directory\":\"skill-packages/d272880f1de5711c99cc127e57761ffedf2d13a9788e74d198e929dfe7d153f1\"},{\"name\":\"data-analysis\",\"directory\":\"skill-packages/271f3e3b0c0aad99e16f5825d79d30190fa3f4a5ee650cd2829200f652358860\"},{\"name\":\"design-methods\",\"directory\":\"skill-packages/b9939dd90f3713d6f25d8d96485f74492570c99f4fbc3254fb8cf9f67325156a\"},{\"name\":\"maau-canvas\",\"directory\":\"skill-packages/dbdfd53b98de16aab0559f530e44cc0a1f8986f030266dc5990f786b68f15364\"},{\"name\":\"user-research-planning\",\"directory\":\"skill-packages/ebc9b0d776a577efc2f9c57a9b6076086269c29eb100a3ee39d20874cff91285\"},{\"name\":\"interview-synthesis\",\"directory\":\"skill-packages/90a036db8ed95500a52a358906d95e5ca5b84ffd2a54921be510ba8a47c73393\"},{\"name\":\"meeting-preparation\",\"directory\":\"skill-packages/a093da2226c2698023a22b13f072684971c8ea93b114079d4132d25e831bf306\"},{\"name\":\"internal-communications\",\"directory\":\"skill-packages/615af32b968abe71672d00940d8d327611389ed16a89e77d6f69e28eb389c1aa\"},{\"name\":\"knowledge-grounded-answer\",\"directory\":\"skill-packages/0b378cf7d562938c0c905cce14bfdec822e4800e3045020b7f1e58f4a189713f\"},{\"name\":\"project-status-report\",\"directory\":\"skill-packages/7804ef8cf4fc417c9f392bb5a18eedfc6445f83e91af743d440801b0cc8f455a\"},{\"name\":\"diagram-and-canvas\",\"directory\":\"skill-packages/72089211805cecee54dc0482d2631fb7541fff41a18c4e344f606d7b37083f33\"},{\"name\":\"document-understanding\",\"directory\":\"skill-packages/115221c184badccacc699c747ff647bc2e97462148deaa70675f2c90817fe456\"},{\"name\":\"skill-authoring\",\"directory\":\"skill-packages/2933fd03b8c1e3c7ef4cb5212e4357a10d0670e961a64120821021d2de5e1659\"},{\"name\":\"visual-content\",\"directory\":\"skill-packages/a81a6d7de8591dfb8dfe44442d6450f04d2e0d5e62db2ad67f5647c68ecb9b42\"},{\"name\":\"meeting-minutes\",\"directory\":\"skill-packages/3f5a92f507e8f5a2a9baf0122f47ad8aa28ed8e1ed818cb169f5243ced6fea1a\"},{\"name\":\"audio-transcription\",\"directory\":\"skill-packages/b07d44dd520e629d62a8ea0c3f5dcd43f8658b02afb261d1b1c0a2b557ccb4cd\"},{\"name\":\"maau-venture-valuation\",\"directory\":\"skill-packages/dfc0886baaaab5bfe81642107edc5a164091102d6f3666e7ff7705bb78816414\"},{\"name\":\"data-validation\",\"directory\":\"skill-packages/8d11f640d59400dd4956e6d448126b9a7fb86d1196475c1f61fa64abfd9bb2cf\"}]. Resolve package scripts and assets within the listed directory for the selected Skill. User attachments are separate inputs.\" —— 已查询当前时间，详情见工具结果。"
  - button "复制消息"
  - button "对 Agent Read Agent提反馈"
  - button "有用"
  - button "待改进"
  - button "落地为产物（草稿）"
  - button "能否再展开一下\"[skill-catalog-seen:]cha\"？"
  - button "这和之前讨论的内容是什么关系？"
  - textbox "消息内容":
    - /placeholder: 输入任务目标，Shift+Enter 换行，Enter 发送
  - button "材料"
  - button "技能"
  - text: "1"
  - button "当前数字人：Read Agent，点击更换": Read Agent
  - text: 数据校验
  - button "对 Skill 数据校验提反馈"
  - button "卸载 数据校验"
  - status
  - button "开始语音输入": 语音输入
  - button "输入设备与录音选项"
  - button "发送" [disabled]
  - complementary "任务检查器":
    - tablist "任务检查器页签":
      - tab "材料"
      - tab "产物"
      - tab "编制"
      - tab "记忆"
      - tab "运行详情"
    - button "展开任务检查器"
```

# Test source

```ts
  1  | import { randomUUID } from "node:crypto";
  2  | import { readFile } from "node:fs/promises";
  3  | import { expect, test, type Page } from "@playwright/test";
  4  | import { CHAT_READ_E2E as fixture } from "./chat-read-fixture";
  5  | import { bearerOf } from "./chat-v2-send";
  6  | import { selectWorkbenchAgent } from "./support/workbench-run-evidence";
  7  | 
  8  | async function login(page: Page, email: string) {
  9  |   await page.goto("/login");
  10 |   await page.getByTestId("login-email").fill(email);
  11 |   await page.getByTestId("login-password").fill(fixture.password);
  12 |   await page.getByTestId("login-submit").click();
  13 |   await expect(page).toHaveURL(/\/home$/);
  14 | }
  15 | 
  16 | test("S158 report is downloadable after ordinary member reopens Chat", async ({ page, browser }, info) => {
  17 |   test.setTimeout(180_000);
  18 |   const admin = await browser.newPage({ baseURL: info.project.use.baseURL });
  19 |   let skillId: string;
  20 |   try {
  21 |     await login(admin, fixture.seedAdminEmail);
  22 |     const response = await admin.request.post(
  23 |       `http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}/admin/skills/starter-pack-imports`,
  24 |       { headers: { Authorization: `Bearer ${await bearerOf(admin)}` },
  25 |         data: { packId: "work-data-validation", packVersion: "0.1.0", idempotencyKey: randomUUID() } },
  26 |     );
  27 |     expect(response.status(), await response.text()).toBe(201);
  28 |     [skillId] = (await response.json()).skillIds;
  29 |     expect(skillId).toBeTruthy();
  30 |   } finally {
  31 |     await admin.close();
  32 |   }
  33 | 
  34 |   await login(page, fixture.email);
  35 |   const thread = fixture.causalCheckThreadId;
  36 |   const url = `/chat?projectId=${fixture.restructureProjectId}&thread=${thread}`;
  37 |   await page.goto(url);
  38 |   await selectWorkbenchAgent(page, fixture.agentId);
  39 |   await page.getByTestId("chat-skill-mount").click();
  40 |   await page.getByTestId(`chat-skill-mount-option-${skillId}`).click();
  41 |   await expect(page.getByTestId(`chat-skill-mounted-${skillId}`)).toBeVisible();
  42 | 
  43 |   await page.getByTestId("copilotkit-v2-input").fill("S158-BROWSER-VALIDATE: check the synthetic duplicate key");
  44 |   await page.getByTestId("copilotkit-v2-send").click();
> 45 |   await expect(page.getByText("Validation report ready.", { exact: true })).toBeVisible({ timeout: 90_000 });
     |                                                                             ^ Error: expect(locator).toBeVisible() failed
  46 |   await page.reload();
  47 |   await expect(page.getByTestId(`chat-thread-${thread}`)).toBeVisible();
  48 |   await page.getByTestId("chat-task-workbench-inspector-tab-materials").click();
  49 |   await page.getByTestId("chat-materials-panel").getByText("s158-browser.json", { exact: true }).click();
  50 |   await expect(page.getByTestId("chat-inspector-file-view")).toBeVisible();
  51 |   await page.getByTestId("chat-inspector-artifact-enlarge").click();
  52 |   const downloading = page.waitForEvent("download");
  53 |   await page.getByTestId("chat-attachment-preview-download").click();
  54 |   const download = await downloading;
  55 |   expect(download.suggestedFilename()).toBe("s158-browser.json");
  56 |   expect(JSON.parse(await readFile((await download.path())!, "utf8"))).toMatchObject({
  57 |     gate: "block",
  58 |     datasets: [{ rules: [{ failureCount: 0 }, { rule: "primary-key", failureCount: 1, sampleRows: [2] }] }],
  59 |   });
  60 |   await page.screenshot({ path: info.outputPath("s158-report-reopened.png") });
  61 | });
  62 | 
```