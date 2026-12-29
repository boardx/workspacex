import { test, expect, type Page } from "@playwright/test";
import { login, warmUpCopilotRuntimeRoute } from "./chat-task-workbench-fixture";
import { awaitStoredHumanMessage, storedMessages } from "./support/chat-path-coverage";
import { createThreadViaApi, openAuthoritativeFreshThread } from "./support/authoritative-thread";

/**
 * issue #2021 —— `/chat` 消息持久化 + 多线程管理。
 *
 * 复用同一份真栈编排（真登录 + 真 Postgres + deep-agent loopback 替身），见
 * `playwright.chat-read.config.ts` 文件头"为什么新 spec 挂在本 config 下"的一贯理由：
 * 这里需要的一切（真登录账号、确定性回复上游、`/api/copilotkit` 适配器）已经起好，
 * 不新起第二套 webServer 编排。
 *
 * ## 断言的是什么，为什么这样断言
 *
 * 1. 发消息 → 刷新整页（`page.reload()`，不是 SPA 内导航）→ 断言用户消息与
 *    assistant 回复原文仍在 DOM 里。这是唯一能证明"持久化"而不是"内存态凑巧还活着"
 *    的手法——SPA 内导航不会清空 `agent.messages`，只有真实整页刷新才会。
 * 2. 新建第二条对话 → 断言线程列表出现两条卡片 → 点击第一条卡片切回 → 断言历史
 *    消息（第一条对话的用户原话）正确恢复，且第二条对话的用户原话**不**出现在
 *    第一条对话的消息区（证明不是"随便读了点什么回来"，是读对了具体那一条线程）。
 *
 * `loopback-deep-agent-provider.ts` 的默认剧本把用户原话逐字嵌进最终回复
 * （见 `copilotkit-v2-runtime-adapter.spec.ts` 头注"回显用户原文"），所以直接断言
 * 消息区包含发送的原始文字，不需要额外解析 wire 帧。
 */
test.setTimeout(300_000);

/**
 * 新建/切换到一条**空线程**之后，等这块面板真的可以接收输入了再打字。
 *
 * issue #3000（B 类，trace 取证）—— `chat-thread-create` 点完 `waitForURL` 一 resolve
 * 就 `fill` + `click`，trace 里三步落在**同一个 0.1 秒**内（1347.0 / 1347.0 / 1347.1）。
 * 那一刻新线程的 Body 刚重挂载：`isReady` 还是 false、历史回读还没跑完。产品刻意
 * **不**把 `!isReady` 写进 `sendDisabledReason`（见 `copilotkit-v2-panel-body.tsx` 那段
 * 头注，为的是不给慢机器制造竞态红），所以按钮是可点的，但这一发 `send()` 落在还没
 * 就绪的 agent 上，静默丢失：之后 118 次轮询看到的都是空态首屏，用户原话连气泡都没落。
 *
 * `copilotkit-v2-empty`（空态首屏）是这里唯一**够格**的就绪信号：它的渲染前提是
 * `historyLoading === false`，而 `historyLoading` 只会在那段 hydration effect 里被清掉，
 * 那段 effect 自己第一行就是 `if (… || !isReady …) return`。⇒ 空态可见 ⟹ `isReady` 为真
 * 且历史回读已收尾。不是猜一个 `waitForTimeout`。
 */
async function waitForEmptyThreadReady(page: Page): Promise<void> {
  await expect(page.getByTestId("copilotkit-v2-empty")).toBeVisible({ timeout: 60_000 });
}

/** 发一条消息并等到消息区里出现该原文（用户气泡先到，早于 assistant 回复）。 */
async function sendAndWaitEcho(page: Page, text: string): Promise<void> {
  await page.getByTestId("copilotkit-v2-input").fill(text);
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(page.getByTestId("copilotkit-v2-messages")).toContainText(text, { timeout: 60_000 });
  // 给 assistant 回合收尾（run 落 `succeeded`，消息真正落库）留够时间——与既有
  // copilotkit-v2-*.spec.ts 同一数量级的观测窗（`copilotkit-v2-suggestions.spec.ts`
  // 用的是 12s；这里发生的是一次完整持久化写入，多给一点）。
  await page.waitForTimeout(15_000);
}

test("#6545 double-click renames a conversation and confirmation deletes it", async ({ page }) => {
  await login(page);
  const controlThreadId = await createThreadViaApi(page);
  const threadId = await openAuthoritativeFreshThread(page);
  const list = page.getByTestId("copilotkit-v2-thread-list");
  const thread = page.getByTestId(`chat-thread-${threadId}`);
  const title = `Conversation ${Date.now()}`;

  await thread.getByTestId("chat-task-workbench-thread-title").dblclick();
  await list.getByTestId("chat-thread-title-input").fill(title);
  await list.getByTestId("chat-thread-title-submit").click();
  await expect(thread).toContainText(title);
  await page.reload();
  await expect(thread).toContainText(title);

  const actions = list.getByTestId("chat-thread-selection-actions").filter({ has: thread });
  await actions.getByTestId("chat-thread-card-menu-trigger").click();
  await page.getByTestId("chat-thread-delete").click();
  const confirm = list.getByTestId("chat-thread-delete-confirm");
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("textbox")).toHaveCount(0);
  const deletion = page.waitForResponse((response) => {
    const request = response.request();
    return request.method() === "POST" && new URL(response.url()).pathname.endsWith("/chat/threads/mutate")
      && request.postDataJSON()?.op === "delete";
  });
  await confirm.getByTestId("chat-thread-delete-submit").click();
  const deleted = await deletion;
  expect(deleted.ok()).toBe(true);
  expect(deleted.request().postDataJSON()).toMatchObject({ threadId, reason: null });
  await expect(thread).toHaveCount(0);
  const controlThread = list.getByTestId(`chat-thread-${controlThreadId}`);
  await expect(controlThread).toBeVisible();
  await page.reload();
  await expect(controlThread).toBeVisible();
  await expect(thread).toHaveCount(0);
});

test("发消息→整页刷新→消息仍在（URL 绑定的持久化 chatThreadId）", async ({ page }) => {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  await page.goto("/chat");

  const marker = `DA-2021-刷新持久化-${Date.now()}`;
  await sendAndWaitEcho(page, marker);

  // 地址栏必须已经从裸路由换成带真实 threadId 的那一条——`window.history.replaceState`
  // 生效的直接证据，不是靠"消息还在"反推。
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const urlAfterFirstTurn = page.url();

  await page.reload();

  // 刷新后地址栏原样保留（服务端渲染的动态段本来就该是这个值，不需要再次跳转）。
  expect(page.url()).toBe(urlAfterFirstTurn);
  await expect(page.getByTestId("copilotkit-v2-messages")).toContainText(marker, { timeout: 30_000 });
});

test("#6531 English New conversation keeps a draft until the first send, even with an empty thread", async ({ page }) => {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  await page.context().addCookies([{ name: "workspacex-locale", value: "en", url: page.url() }]);
  const emptyThreadId = await openAuthoritativeFreshThread(page);
  const oldCard = page.getByTestId(`chat-thread-${emptyThreadId}`);
  await expect(oldCard).toHaveAttribute("aria-current", "page");
  await expect(oldCard).toContainText("New conversation");
  const create = page.getByTestId("chat-thread-create");
  await expect(create).toHaveAccessibleName("New conversation");
  const input = page.getByTestId("copilotkit-v2-input");
  const marker = `First send from a draft ${Date.now()}`;
  let creates = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/chat/threads/mutate")
      && request.postDataJSON()?.op === "create") creates++;
  });
  for (let click = 0; click < 3; click++) {
    await create.click();
    await expect(page).toHaveURL(/\/chat$/);
    await waitForEmptyThreadReady(page);
    await expect(oldCard).toHaveAttribute("data-selected", "false");
    await expect(page.getByTestId("copilotkit-v2-thread-list").locator('[aria-current="page"]')).toHaveCount(0);
    await expect(create).toBeEnabled();
    if (click === 0) await input.fill(marker);
    await expect(input).toHaveValue(marker);
  }
  expect(creates).toBe(0);
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const sentId = new URL(page.url()).pathname.split("/").pop()!;
  expect(sentId).not.toBe(emptyThreadId);
  await expect(page.getByTestId(`chat-thread-${sentId}`)).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("copilotkit-v2-messages")).toContainText(marker, { timeout: 60_000 });
  const saved = await awaitStoredHumanMessage(page, sentId, marker);
  expect(saved.filter(message => message.authorKind === "human")).toHaveLength(1);
  expect(await storedMessages(page, emptyThreadId)).toHaveLength(0);
  await oldCard.click();
  await expect(page).toHaveURL(`/chat/${emptyThreadId}`);
  await waitForEmptyThreadReady(page);
  await expect(page.getByTestId("copilotkit-v2-messages")).not.toContainText(marker);
});

test("新对话和历史对话分别保留输入，返回草稿并首发后清空", async ({ page }) => {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  const oldId = await openAuthoritativeFreshThread(page);
  const oldCard = page.getByTestId(`chat-thread-${oldId}`);
  const create = page.getByTestId("chat-thread-create");
  const input = page.getByTestId("copilotkit-v2-input");
  const previous = "老对话的追问";
  const draft = `整理调研提纲 ${Date.now()}\n  先列 3 个问题`;
  const writes: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && /\/(?:threads\/mutate|agent\/[^/]+\/run)$/.test(path)) writes.push(path);
  });
  async function openDraft() {
    await expect(create).toHaveAccessibleName("新对话");
    await create.click();
    await expect(create).toHaveAccessibleName("新对话");
    await expect(create).not.toHaveAttribute("aria-busy", "true");
    await expect(page).toHaveURL(/\/chat$/);
    await expect(input).toBeFocused();
  }
  await expect(oldCard).toHaveAttribute("aria-current", "page");
  await input.fill(previous);
  await openDraft();
  await expect(input).toHaveValue("");
  await input.fill("   ");
  await expect(page.getByTestId("chat-starter-actions")).toBeVisible();
  await input.press("Enter");
  await expect(page.getByText("请输入文字", { exact: true })).toBeVisible();
  await input.fill("草稿 B");
  await openDraft();
  await openDraft();
  await expect(input).toHaveValue("草稿 B");
  await oldCard.click();
  await expect(input).toHaveValue(previous);
  await expect(page).toHaveURL("/chat/" + oldId);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(input).toHaveValue(previous);
  await page.getByRole("link", { name: "对话", exact: true }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(oldCard).toHaveAttribute("data-selected", "false");
  await expect(page.getByTestId("chat-share-open")).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("草稿 B");
  await input.fill(draft);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(input).toHaveValue(draft);
  expect(writes).toEqual([]);
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const sentId = new URL(page.url()).pathname.split("/").pop()!;
  expect(sentId).not.toBe(oldId);
  const saved = await awaitStoredHumanMessage(page, sentId, draft);
  expect(saved.filter(message => message.authorKind === "human")).toHaveLength(1);
  await openDraft();
  await expect(input).toHaveValue("");
  await oldCard.click();
  await expect(input).toHaveValue(previous);
  expect(await storedMessages(page, oldId)).toHaveLength(0);
});

async function removeOnlyDraftAttachment(page: Page): Promise<string> {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  await page.goto("/chat");
  await waitForEmptyThreadReady(page);
  await page.getByTestId("chat-composer-tools").click();
  await page.getByTestId("chat-attachment-input").click();
  const portal = page.getByTestId("chat-attach-material-portal");
  await expect(portal).toBeVisible();
  const upload = page.waitForResponse(response => response.request().method() === "POST"
    && /\/chat\/threads\/[^/]+\/attachments$/.test(new URL(response.url()).pathname));
  await page.getByTestId("chat-attachment-file-input").setInputFiles({
    name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("不随本轮发送"),
  });
  const response = await upload;
  expect(response.status()).toBe(201);
  const id = new URL(response.url()).pathname.split("/").at(-2)!;
  await page.getByTestId("chat-attach-material-confirm").click();
  await expect(portal).toHaveCount(0);
  const list = page.getByTestId("chat-attachment-list");
  await list.locator('[data-testid^="chat-attachment-remove-"]').click({ timeout: 15_000 });
  await expect(list).toHaveCount(0);
  return id;
}

test("移除已上传的附件后不发送，回到新对话并刷新，历史没有空线程", async ({ page }) => {
  const id = await removeOnlyDraftAttachment(page);
  await page.getByTestId("chat-thread-create").click();
  await expect(page).toHaveURL(/\/chat$/);
  const loaded = page.waitForResponse(response => response.request().method() === "GET"
    && new URL(response.url()).pathname.endsWith("/chat/threads") && response.status() === 200);
  await page.reload({ waitUntil: "domcontentloaded" });
  const { groups } = await (await loaded).json() as { groups: { cards: { id: string }[] }[] };
  expect(groups.flatMap(group => group.cards.map(card => card.id))).not.toContain(id);
  await waitForEmptyThreadReady(page);
  await expect(page.getByTestId(`chat-thread-${id}`)).toHaveCount(0);
  expect(await storedMessages(page, id)).toHaveLength(0);
});

test("移除已上传的附件再发文字，沿用本次上传的线程", async ({ page }) => {
  const id = await removeOnlyDraftAttachment(page);
  const marker = `仅发送文字 ${Date.now()}`;
  await page.getByTestId("copilotkit-v2-input").fill(marker);
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(page).toHaveURL(`/chat/${id}`);
  const saved = await awaitStoredHumanMessage(page, id, marker);
  expect(saved.filter(message => message.authorKind === "human")).toHaveLength(1);
  await expect(page.getByTestId(`chat-thread-${id}`)).toBeVisible();
});

test("新建对话→线程列表出现两条→切换回第一条→历史正确恢复", async ({ page }) => {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  await page.goto("/chat");

  const firstMarker = `DA-2021-线程一-${Date.now()}`;
  await sendAndWaitEcho(page, firstMarker);
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const firstThreadUrl = page.url();
  const firstThreadId = firstThreadUrl.split("/").pop()!;

  // 新建先回草稿，首次发送后才会有可切换的真实会话。
  await page.getByTestId("chat-thread-create").click();
  await expect(page).toHaveURL(/\/chat$/);
  await waitForEmptyThreadReady(page);
  const secondMarker = `DA-2021-线程二-${Date.now()}`;
  await sendAndWaitEcho(page, secondMarker);
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const secondThreadUrl = page.url();
  const secondThreadId = secondThreadUrl.split("/").pop()!;
  expect(secondThreadId).not.toBe(firstThreadId);

  // 侧栏线程列表至少出现这两条真实线程（不是"恰好两条"——同一账号在别的 spec/历史
  // 运行里可能已经建过其它个人线程，断言"至少包含这两个 id"比断言总数更不脆弱）。
  await expect(page.getByTestId(`chat-thread-${firstThreadId}`)).toBeVisible();
  await expect(page.getByTestId(`chat-thread-${secondThreadId}`)).toBeVisible();

  // 切回第一条：点击侧栏卡片，真实路由导航（不是 SPA 内状态切换），面板整体
  // remount 后从服务端回读历史。
  await page.getByTestId(`chat-thread-${firstThreadId}`).click();
  await page.waitForURL(firstThreadUrl);
  await expect(page.getByTestId("copilotkit-v2-messages")).toContainText(firstMarker, { timeout: 30_000 });
  // 反证：第一条线程的消息区不应该混入第二条线程的用户原话——证明历史读取按
  // 具体线程 id 隔离，不是"读到了点什么就当作对"。
  await expect(page.getByTestId("copilotkit-v2-messages")).not.toContainText(secondMarker);
});

/**
 * issue #2259 —— rev-e2e 真栈实测：`/chat` **裸路由落地**（`selectedThreadId`
 * 初始为 `null`，不是"已经在某条线程页面上再切到另一条"）时点击侧栏已有对话，
 * 主面板不切换、地址栏不变。
 *
 * 上面那条「新建对话→切换回第一条」用例**不会**复现这个缺口：它两次点击发生时
 * 当前地址栏都**已经带着某条线程 id**（`selectedThreadId` 非空）。真实用户最常见
 * 的路径反而是"打开 `/chat` 主入口 → 侧栏里全是历史对话 → 点一条进去"——落地那一刻
 * `initialThreadId === null`。这里专门复现这条路径：先建一条线程留下痕迹，
 * 再显式 `page.goto("/chat")` 回到裸路由（不是 SPA 内导航），然后点侧栏那条卡片。
 */
test("裸路由 /chat 落地（未选中任何线程）时点击侧栏已有对话 ⇒ 真实导航切换到该线程", async ({ page }) => {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  await page.goto("/chat");

  const marker = `DA-2259-裸路由点击-${Date.now()}`;
  await sendAndWaitEcho(page, marker);
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const threadUrl = page.url();
  const threadId = threadUrl.split("/").pop()!;

  // 显式回到裸路由——`initialThreadId` 由 `/chat/page.tsx` 传 `null`，
  // `selectedThreadId` 因此初始为 `null`，这正是 issue #2259 复现的落地态。
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByTestId(`chat-thread-${threadId}`)).toBeVisible();

  await page.getByTestId(`chat-thread-${threadId}`).click();
  await page.waitForURL(threadUrl, { timeout: 15_000 });
  await expect(page.getByTestId("copilotkit-v2-messages")).toContainText(marker, { timeout: 30_000 });
});

/**
 * issue #2402 —— 人类实测反馈：切换会话时左侧会话列表随整页一起重新进入 loading
 * 骨架态，不应该发生；只有右侧内容面板应该切换。#2067/#2378 之前两次都只收窄了
 * `pushThreadRoute` 判断软导航是否成功的判据，没有堵住"判据到点后退化成
 * `window.location.assign` 整页硬导航"这个洞本身——那才是唯一会连累左栏的路径。
 *
 * 这条用例直接在真实浏览器里断言"没有整页硬导航发生"，不依赖判据本身准不准：
 *   1. 点击切换前在 `window` 上打一个探针 + 一个 MutationObserver，专门数
 *      `[data-testid="loading"]`（左栏骨架屏，见 `copilotkit-v2-shell.tsx`）出现
 *      过几次。`window.location.assign` 会整页重载、创建全新的 `window`，探针和
 *      observer 都会随之消失/清零；只有 `router.push` 这类 SPA 内软导航才会让探针
 *      原样存活到点击之后。
 *   2. 切换完成后断言：探针还在（=== 全程没有发生过一次整页硬导航）、骨架屏
 *      一次都没出现过（=== 左栏没有被重新挂载/重新进入 loading 态）。
 */
test("已选中某条线程时切换到另一条 ⇒ 不发生整页硬导航，左栏骨架屏全程不出现", async ({ page }) => {
  await login(page);
  await warmUpCopilotRuntimeRoute(page);
  await page.goto("/chat");

  const firstMarker = `DA-2402-左栏A-${Date.now()}`;
  await sendAndWaitEcho(page, firstMarker);
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  const firstThreadUrl = page.url();
  const firstThreadId = firstThreadUrl.split("/").pop()!;

  await page.getByTestId("chat-thread-create").click();
  await expect(page).toHaveURL(/\/chat$/);
  await waitForEmptyThreadReady(page);
  const secondMarker = `DA-2402-左栏B-${Date.now()}`;
  await sendAndWaitEcho(page, secondMarker);
  await expect(page).toHaveURL(/\/chat\/[^/]+$/);
  await expect(page).not.toHaveURL(firstThreadUrl);

  await expect(page.getByTestId(`chat-thread-${firstThreadId}`)).toBeVisible();

  // 探针：只有真的没发生整页硬导航，这几个标记才会原样存活到点击之后。
  /*
   * issue #3000 —— 骨架屏探针必须**限定在左栏**，不能扫全 `document`。
   *
   * `data-testid="loading"` 在页面上有**两处**：左栏线程列表的骨架屏
   * （`copilotkit-v2-shell.tsx`）和右侧消息区的历史回读骨架屏
   * （`copilotkit-v2-panel-body.tsx`）。切换线程时右侧那块**本来就应该**出现一下
   * ——那正是"只有右侧内容面板应该切换"这句判据里被允许的一半。原探针扫的是
   * `document.body`，把右侧那次合法出现也记成一次，`__wsxLoadingSeen === 1`。
   *
   * ⚠ 这不是把判据放宽：本用例（#2402）要证明的是**左栏**没有被重新挂载/重新进入
   * loading 态，右侧出不出现骨架屏不在它的判据里（且"没发生整页硬导航"由旁边那个
   * `__wsxNavProbe` 独立守着，不依赖这一条）。把观测范围收到左栏 `<aside>`，判的才是
   * 它自己声称在判的那件事。
   */
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__wsxNavProbe = true;
    (window as unknown as Record<string, unknown>).__wsxLoadingSeen = 0;
    if (document.querySelector('[data-testid="copilotkit-v2-thread-sidebar"]') === null) {
      throw new Error("left thread sidebar not mounted");
    }
    // ⚠ 每次回调都**重新**从 document 查起，不缓存那个 `<aside>` 节点：左栏被整体
    // 替换（正是本用例要抓的那种重挂载）时，缓存下来的是已经脱离文档的旧节点，
    // 新节点里的骨架屏反而会被漏掉——那就成了一条抓不到目标缺陷的探针。
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-testid="copilotkit-v2-thread-sidebar"] [data-testid="loading"]')) {
        const w = window as unknown as Record<string, number>;
        w.__wsxLoadingSeen = (w.__wsxLoadingSeen ?? 0) + 1;
      }
    });
    // `document.body` 仍是订阅源：整页硬导航会连同这个 observer 一起消失，
    // 而左栏被**整体替换**（不是内部改动）时，只观测 `sidebar` 自身会漏掉。
    observer.observe(document.body, { childList: true, subtree: true });
    (window as unknown as Record<string, unknown>).__wsxObserver = observer;
  });

  await page.getByTestId(`chat-thread-${firstThreadId}`).click();
  await page.waitForURL(firstThreadUrl, { timeout: 15_000 });
  await expect(page.getByTestId("copilotkit-v2-messages")).toContainText(firstMarker, { timeout: 30_000 });

  const probeSurvived = await page.evaluate(
    () => (window as unknown as Record<string, unknown>).__wsxNavProbe === true,
  );
  expect(probeSurvived).toBe(true);
  const loadingSeen = await page.evaluate(
    () => (window as unknown as Record<string, number>).__wsxLoadingSeen,
  );
  expect(loadingSeen).toBe(0);

  // 反证：不是"读到了点什么就当作对"——第二条线程的用户原话不该混进第一条。
  await expect(page.getByTestId("copilotkit-v2-messages")).not.toContainText(secondMarker);
});
