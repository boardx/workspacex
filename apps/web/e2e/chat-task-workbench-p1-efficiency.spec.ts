import { test, expect } from "@playwright/test";
import {
  ACCEPTANCE_DOC,
  CHAT_READ_E2E,
  expectAnchor,
  gapMessage,
  openChatEmptyState,
  openFreshThread,
  sendAndSettle,
} from "./chat-task-workbench-fixture";
import { sessionHeaders } from "./support/authoritative-thread";
import { CHAT_RUN_PAUSE_ENTRY_ENABLED } from "@/lib/chat-run-pause-entry";

/**
 * issue #2068 —— **P1 决定能不能高效使用**（判据见 `${ACCEPTANCE_DOC}` 第四节）。
 *
 * 人类 2026-08-26 审计原话：
 * > 对话自动命名与状态管理（当前一屏全是「新对话」+「0 个 agent」，无法辨认）；
 * > 材料预加载（允许在选线程之前就加材料，当前必须先选线程）；结构化工具事件与
 * > 子 Agent 摘要；产物预览/来源/版本/导出；暂停、恢复、重试单步、检查点恢复。
 *
 * ## 当前实现（2026-08-26 勘探）
 * - **自动命名不存在**：`copilotkit-v2-shell.tsx:216` 用 `createPersonalThread(null)`，
 *   服务端 `resolveThreadId`（`agui-bridge.ts:324`）也传 `title: null`，落到
 *   `DEFAULT_PERSONAL_THREAD_TITLE = "新对话"`（`mutate-thread.ts:137`）。
 *   全仓没有 `generateTitle`/`autoTitle`。审计属实。
 * - **「0 个 agent」在 v2 轨道不成立**（分歧，如实记录）：该字面量在
 *   `chat-read-screen.tsx:702`，是旧的项目态屏。v2 空 agent 分支渲染的是
 *   `copilotkit-v2-no-agents-hint`。文案问题另由 `chat-task-workbench-copy.spec.ts`
 *   用黑名单整体覆盖，不在这里单点断言一个不存在的字面量。
 */

test.setTimeout(240_000);

/**
 * ## ⚠ 为什么这里断言**整个集合**，而不是 `.first()`（coord 2026-08-26 裁决）
 *
 * 这条用例原先写的是 `expectAnchor(page, "chat-task-workbench-thread-title", …)`，
 * 而 `expectAnchor` 用的是 Playwright 的**严格定位器**。`...-thread-title` 是
 * **天然复数**的锚点——每张线程卡一个。于是真栈上必然：
 *
 *     strict mode violation: getByTestId('chat-task-workbench-thread-title')
 *       resolved to 3 elements
 *
 * 它红在**第一条断言之前**，与实现是好是坏无关：**只要侧栏多于一条线程它就红**，
 * 唯一能绿的世界是「全库只有一条对话」——正好是这条判据想验的场景的反面。
 *
 * ### 修法只有一个是对的
 *
 * 遇到 `resolved to N elements` 最顺手的动作是加 `.first()`。**那是错的，别加。**
 * 判据（`${ACCEPTANCE_DOC}` 的 TW-P1-1）说的是「对话列表不得一屏全是『新对话』」
 * ——**全体**标题的性质。`.first()` 只看最上面那一张卡，于是一个
 * 「只有第一条有标题、其余全是『新对话』」的实现能通过，而**那正是人类截图里
 * 那个问题本身**。`.first()` 比判据弱，它把门改松了。
 *
 * 本仓的规矩是**收紧可以、放松要有理由**，而看起来像「修 flaky」的放松最危险：
 * 一个 `resolved to 3 elements` 看着像定位器写法问题，实际是判据与断言的粒度对不上。
 * 所以这里取全部标题、逐个判定，并把这段理由留在原地——下一个撞见它的人先读到
 * 「为什么不能加 `.first()`」，再决定动手。
 */
test("TW-P1-1：对话自动命名——线程列表不得一屏全是「新对话」", async ({ page }) => {
  await openFreshThread(page);
  await sendAndSettle(page, "帮我调研一下国内协同白板产品的竞品格局");

  const titles = page.getByTestId("chat-task-workbench-thread-title");

  // 锚点存在性单独判一次：一条都没有 = 能力不存在，与「有锚点但内容不对」是两回事，
  // 失败信息也该不一样。⚠ 用 `.first()` 仅限**这一处存在性检查**，不用于内容判定。
  await expect(
    titles.first(),
    gapMessage("TW-P1-1", "chat-task-workbench-thread-title", "线程标题没有可判定的锚点，也没有自动命名能力"),
  ).toBeVisible({ timeout: 30_000 });

  /**
   * ⚠ 判定范围是「**已经开始**的对话」，不是全部卡片。这不是放松，是两条已确认的
   * 决定合起来的**唯一自洽解**：
   *
   *   · coord 2026-08-26 裁决：按整集断言，不许 `.first()`（理由见上）。
   *   · 同一条消息里 coord 确认的空线程处置：**不发明名字**，一条没发过消息的线程
   *     如实标「还没开始」、标题保持默认。
   *
   * 若逐字断言「每一条标题都不等于默认名」，就会与第二条直接打架：一条刚建好、
   * 状态是 `not-started` 的线程**按设计就该**叫「新对话」。那样的门控会因为
   * 「实现正确地遵守了设计」而红——一个必然误报的门控会被人习惯性忽略，
   * 那比没有门控更糟。
   *
   * 而且真栈是多 worker 并行共库：别的用例随时可能刚建出一条空线程。把它算成
   * 缺陷，红的原因就成了「隔壁用例跑到哪一步」，与被测行为无关。
   *
   * 取「已开始的对话必须有真标题」既满足判据的本意（列表可辨认 —— 有内容的对话
   * 一眼认得出是哪件事），又对空线程与并行干扰免疫，且**仍然比 `.first()` 强得多**：
   * 「只有第一条有标题、其余全是新对话」这个实现在这里照样红。
   */
  const rows = await page.evaluate(() => {
    const out: { title: string; status: string }[] = [];
    document
      .querySelectorAll('[data-testid="chat-task-workbench-thread-status"]')
      .forEach((statusEl) => {
        const card = statusEl.closest("button");
        const titleEl = card?.querySelector('[data-testid="chat-task-workbench-thread-title"]');
        out.push({
          title: (titleEl as HTMLElement | null)?.innerText?.trim() ?? "",
          status: statusEl.getAttribute("data-status") ?? "",
        });
      });
    return out;
  });

  const started = rows.filter((r) => r.status !== "not-started");
  const offenders = started.filter((r) => r.title === "新对话" || r.title.length === 0);

  expect(
    started.length,
    "前置条件：刚发过一条消息，列表里至少该有一条「已开始」的对话；一条都没有说明取数或状态投影坏了",
  ).toBeGreaterThan(0);

  expect(
    offenders,
    [
      "【差距 TW-P1-1】已经开始的对话里仍有标题是「新对话」或空——自动命名没有覆盖全体。",
      "审计原话：当前一屏全是「新对话」，无法辨认。",
      `本轮实测：共 ${rows.length} 条卡片，其中 ${started.length} 条已开始，${offenders.length} 条不合格。`,
      `全部卡片（标题 / 状态）：${JSON.stringify(rows)}`,
      "⚠ 修法不是给定位器加 `.first()`——判据说的是**全体**的性质，只看第一条会让",
      "  「只有第一条有标题」的实现通过，那正是审计抓到的问题本身。",
      `判据见 ${ACCEPTANCE_DOC} 的 TW-P1-1。`,
    ].join("\n"),
  ).toEqual([]);
});

test("TW-P1-2：材料预加载——选线程之前就能加材料", async ({ page }) => {
  await openChatEmptyState(page);

  // 关键：**不点** chat-thread-create，停在空状态就要能拖材料进来。
  await expectAnchor(
    page,
    "chat-task-workbench-preattach-dropzone",
    "TW-P1-2",
    "未选线程时无法预加载材料（当前 chat-attachment-input 需要先有线程才可用）",
    30_000,
  );

  // Opening the real dialog proves React handlers are ready before touching its hidden input.
  await page.getByTestId("chat-composer-tools").click();
  await page.getByTestId("chat-attachment-input").click();
  await expect(page.getByTestId("chat-attach-material-portal")).toBeVisible();
  const uploaded = page.waitForResponse(response =>
    response.request().method() === "POST" && /\/chat\/threads\/[^/]+\/attachments$/.test(new URL(response.url()).pathname));
  await page.getByTestId("chat-attachment-file-input").setInputFiles({
    name: "preattach-fixture.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("issue #2068 材料预加载取证。", "utf8"),
  });
  const upload = await uploaded;
  expect(upload.ok(), "预加载必须真正上传成功").toBe(true);
  const attachment = await upload.json() as { id: string };
  const threadId = new URL(upload.url()).pathname.match(/\/threads\/([^/]+)\/attachments$/)![1]!;
  await page.getByTestId("chat-attach-material-confirm").click();
  await expect(page.getByTestId("chat-attachment-count")).toHaveText("1");
  // Pending attachments only enter the durable materials list once sent with a message.
  await sendAndSettle(page, "请阅读这份预加载材料。");
  await expect.poll(async () => {
    const stored = await page.request.get(`/chat/threads/${threadId}/attachments`, { headers: await sessionHeaders(page) });
    expect(stored.ok()).toBe(true);
    const { items } = await stored.json() as { items: { id: string }[] };
    return items.map(item => item.id);
  }, { timeout: 30_000 }).toContain(attachment.id);
});

test("TW-P1-3：结构化工具事件与子 Agent 摘要在刷新后仍在（持久化侧）", async ({ page }) => {
  await openFreshThread(page);
  await sendAndSettle(page, CHAT_READ_E2E.deepAgentMultiStepTrigger);

  const traceToggle = page.getByTestId("run-trace-toggle").last();
  await expect(traceToggle).toBeVisible({ timeout: 60_000 });
  if (await traceToggle.getAttribute("aria-expanded") === "false") await traceToggle.click();
  await expect(traceToggle).toHaveAttribute("aria-expanded", "true");

  await expect(
    page.getByTestId("chat-task-workbench-event-row").first(),
    gapMessage("TW-P1-3", "chat-task-workbench-event-row", "没有结构化事件行"),
  ).toBeVisible({ timeout: 60_000 });

  await page.reload();
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible({ timeout: 120_000 });
  const restoredToggle = page.getByTestId("run-trace-toggle").last();
  await expect(restoredToggle).toBeVisible({ timeout: 60_000 });
  if (await restoredToggle.getAttribute("aria-expanded") === "false") await restoredToggle.click();
  await expect(restoredToggle).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByTestId("chat-task-workbench-event-row").first(),
    [
      "【差距 TW-P1-3】刷新后结构化事件与子 Agent 摘要没了。",
      "过程只活在内存里 = 用户第二天回来看不到自己昨天让 agent 做了什么。",
      `判据见 ${ACCEPTANCE_DOC} 的 TW-P1-3。`,
    ].join("\n"),
  ).toBeVisible({ timeout: 60_000 });
});

/**
 * 2026-09-23 —— **判据没变，读法变强了。**
 *
 * 「预览」与「版本」两颗锚点此前挂在标题文字上（`<h2>产物预览</h2>` /
 * `<h3>成果与版本</h3>`）：那行标题在，这一条就绿——哪怕点产物条目根本没反应
 * （#2099 之前就是如此）。锚点在、能力不在。
 *
 * 现在「预览」挂在真渲染出来的产物正文上、「版本」挂在真能切版本的选择器上，
 * 两者都要**先点开一份产物**才存在，所以这里多了一次点击。这不是把门放松：
 * 旧写法在预览坏掉时仍然全绿，新写法会红。
 *
 * 2026-09-23 R8 补上「来源」：它也搬进详情态，陈述的是**这一份**产物挂没挂出处
 * （`hasSource` 逐产物不同，静态容器做不到这一点），并可跳回落地它的那条消息。
 * ⚠ 仍然没有逐条引用清单——citations 在服务端有，但没有按产物读回的接口。
 * 这一条验的是「有没有挂出处」，不是「出处有哪些」。
 */
test("TW-P1-4：产物四件齐（预览 / 来源 / 版本 / 导出）", async ({ page }) => {
  // Consumer fixture: real registered versions and object bytes; this does not test native production.
  await openChatEmptyState(page);
  const threadId = CHAT_READ_E2E.artifactConsumerThreadId;
  const artifactId = `agent-artifact-${threadId}-attachment-1`;
  const headers = await sessionHeaders(page);
  const landed = await page.request.post(`/chat/threads/${threadId}/artifacts`, { headers, data: {
    threadId, messageId: `${threadId}-output-2`, mode: "draft", title: `consumer-preview-${Date.now()}`,
    payloadRef: "consumer version 2: revised",
  } });
  expect(landed.ok(), "来源关联必须由真实落地 API 建立").toBe(true);
  await page.goto(`/chat/${threadId}`);
  await expect(page.getByTestId("copilotkit-v2-input")).toBeVisible({ timeout: 120_000 });
  await page.getByTestId("chat-task-workbench-inspector-tab-artifacts").click();
  for (const version of [1, 2]) {
    const content = `consumer version ${version}: ${version === 1 ? "original" : "revised"}\n`;
    const response = await page.request.get(`/artifacts/${artifactId}/versions/${version}/content`, { headers });
    expect(response.ok()).toBe(true);
    expect(await response.text()).toBe(content);
    await page.getByTestId("artifact-version-picker").click();
    await page.getByRole("menuitemradio", { name: new RegExp(`^版本 ${version}(?: ·|$)`) }).click();
    await expect(page.getByTestId("artifact-version-picker")).toContainText(`版本 ${version}`);
    await expect(page.getByTestId("agent-artifact-versions-panel").locator("pre")).toHaveText(content.trim());
    const download = page.waitForEvent("download");
    await page.getByTestId("chat-task-workbench-artifact-export").click();
    const stream = await (await download).createReadStream();
    expect(stream).toBeTruthy();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString("utf8")).toBe(content);
  }

  /*
   * ⚠ 四颗锚点**不可能同时在场**：右栏里打开一份产物会把列表整段换成详情态
   * （R2 起「结果在右栏里打开」），列表、版本面板、导出按钮随之卸载。
   * 这一点是先在 jsdom 里钉前提时发现的（tests/ui/artifact-acceptance-anchors.test.tsx），
   * 不是在这里猜的——真栈跑一次十四分钟，猜错的代价是一轮。
   * 所以按两态分别验：列表态三件，详情态一件。
   */
  // ① 列表态：版本 / 导出
  for (const [suffix, what] of [
    ["versions", "版本"],
    ["export", "导出"],
  ] as const) {
    await expectAnchor(
      page,
      `chat-task-workbench-artifact-${suffix}`,
      "TW-P1-4",
      `产物缺少${what}`,
      30_000,
    );
  }

  // ② 详情态：预览 + 来源。两颗锚点现在都挂在**这一份产物自己的事实**上
  //    （正文渲染出来了 / 这一份挂没挂出处），
  //    所以必须先打开一份；`^=chat-artifact-` 不会撞上 `chat-artifacts-panel`
  //    （那里 artifact 后面是 s 不是 -）。
  const firstArtifact = page.locator('[data-testid^="chat-artifact-"]').first();
  await expect(
    firstArtifact,
    gapMessage("TW-P1-4", "chat-artifact-<id>", "这条线程没有产生任何产物，四件齐无从谈起"),
  ).toBeVisible({ timeout: 60_000 });
  await firstArtifact.click();
  await expectAnchor(
    page,
    "chat-task-workbench-artifact-preview",
    "TW-P1-4",
    "点开产物后没有渲染出正文（预览能力不在，而不是标题不在）",
    30_000,
  );
  await expectAnchor(
    page,
    "chat-task-workbench-artifact-sources",
    "TW-P1-4",
    "点开的这一份产物没有陈述出处（此前这颗锚点挂在列表包裹 div 上，列表在就算齐）",
    30_000,
  );
  // This consumer fixture has a source message but no evidence citations.
  // I-37 defines hasSource by citationCount, so the UI must report that honestly.
  await expect(page.getByTestId("chat-task-workbench-artifact-sources")).toContainText("未挂出处");
  await expect(page.getByTestId("chat-inspector-artifact-source-jump")).toBeVisible();
});

// issue #3099 / coordinator 裁决（#3081 ①）：第四个锚点
// `chat-task-workbench-failure-restore-checkpoint` 的断言已删除——人类 2026-08-26
// 裁决 (c) 明确移除了「检查点恢复」这个能力，`plan-failure-recovery.tsx` 与
// `tests/ui/plan-control-gate-and-recovery.test.tsx:95-97` 正面断言它**不存在**。
// 相对裁决过时的是这条 spec，不是产品；本轮只删这一条，其余业务断言一个字没动。
test("TW-P1-5a：暂停 / 恢复——run 真的在跑的时候控件真实可点", async ({ page }) => {
  /*
   * issue #3318（人类裁决 2026-09-10：「chat 中，暂停不了，先取消暂停的动作，只支持取消」）
   * —— chat 的暂停入口已下线，本条的前置（暂停按钮必须出现）结构上不可能满足。
   * **判据一个字没删**：门是同一个常量 `CHAT_RUN_PAUSE_ENTRY_ENABLED`，等 #3319 把
   * 真实链路的暂停修好、入口翻回来，这条自动重新逐字求值。
   * 「chat 里不再有暂停入口」这一侧由 `tests/ui/chat-run-pause-entry-removed.test.tsx` 守着。
   */
  test.skip(!CHAT_RUN_PAUSE_ENTRY_ENABLED, "#3318：chat 暂停入口已下线，暂停判据挂起到 #3319");
  await openFreshThread(page);
  /**
   * ⚠ issue #3081 —— 触发词从 `deepAgentMultiStepTrigger` 换成 `deepAgentSlowTrigger`，
   * 这**不是**换一句好通过的输入，是这条断言此前**根本没有机会被求值**。
   *
   * `run-pause` 的唯一门是 `deriveRunControls({runStatus})`，数据来自
   * `usePlanLedgerPolling` 的 **3 秒**轮询（`use-plan-ledger-polling.ts:35`）。
   * 多步剧本靠 `record.statusPolls` 分阶段揭示，看起来"要跑好几轮"——但
   * `KERNEL_DEEP_AGENT_STREAM_ENABLED=1`（本 lane 恒开，见
   * `playwright.chat-read.config.ts` 的 web server env）时终态来自 `/stream` 的 EOF，
   * 替身在 EOF 处把 `statusPolls` 直接推到 `MAX_SAFE_INTEGER`
   * （`loopback-deep-agent-provider.ts:665`）——**那道 6 轮闸根本不参与**。
   *
   * 本地实测（直连替身进程，不起真栈）：多步触发词 `/stream` EOF 在 **974ms**，
   * 紧接着的权威状态读就是 `success`；慢触发词 EOF 在 **12554ms**。
   * 也就是说多步剧本给出的"run 在跑"窗口 < 1 秒，而账本轮询周期是 3 秒 ——
   * `runStatus` 落进 `running` 的采样次数期望是 **0**。锚点不是没实现
   * （`copilotkit-v2-plan-control.tsx` 的 `steps.length===0 && runLive` 分支在树上，
   * 单测七处断言全绿），是这条路径上的**替身时序**这一层横切规则让它永不可达。
   *
   * `deepAgentSlowTrigger` 是 issue #3000 为**这个同一个问题**造的确定性慢：先把响应头
   * 发出去（连接真的建立、run 真的是 `running`），再等 12 秒才发正文。它给出 ≥4 次
   * 轮询采样。判据一个字没放松——仍然要求真实可点的暂停、点完真的翻成恢复。
   */
  await page.getByTestId("copilotkit-v2-input").fill(CHAT_READ_E2E.deepAgentSlowTrigger);
  await page.getByTestId("copilotkit-v2-send").click();

  const pause = await expectAnchor(page, "chat-task-workbench-run-pause", "TW-P1-5", "运行中不能暂停", 60_000);
  await pause.click();
  await expectAnchor(page, "chat-task-workbench-run-resume", "TW-P1-5", "暂停后不能恢复", 20_000);
});

test("TW-P1-5b：重试单步——失败态必须有可操作的恢复入口", async ({ page }) => {
  /**
   * ⚠ issue #3081 —— 拆成独立一条，因为原来那条把它挂在**同一个 run** 上是结构上
   * 不可能绿的：`chat-task-workbench-failure-retry-step` 的门是
   * `canWrite && ledger.phase === "failed"`（`copilotkit-v2-plan-control.tsx`），而
   * 前两个锚点要求的是一个**活着**的 run（`runLive`）。暂停一个健康的 run 永远不会让
   * 它变成 `failed`——`deriveRunControls` 把暂停映射成 `interrupted`，不是失败。
   * 两组锚点要的是互斥的 run 状态，一条链上串不出来。
   *
   * 失败态走 `deepAgentFailureTrigger`（替身让 run 走到真实 `error` 终态，不是前端
   * 伪造一个失败组件），fresh thread 起一轮。
   */
  await openFreshThread(page);
  await sendAndSettle(page, CHAT_READ_E2E.deepAgentFailureTrigger);

  await expectAnchor(page, "chat-task-workbench-failure-retry-step", "TW-P1-5", "失败后不能重试单步", 60_000);
});
