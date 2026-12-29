import { test, expect } from "@playwright/test";
import { ACCEPTANCE_DOC, CHAT_READ_E2E, expectAnchor, gapMessage, openFreshThread } from "./chat-task-workbench-fixture";

/**
 * issue #2068 —— **TW-P0-5 统一 Composer**（判据见 `${ACCEPTANCE_DOC}`）。
 *
 * V5 保留多行输入，默认收成一行。附件、技能和麦克风设置由「＋」打开。
 *
 * ## 边界（不重复声明）
 * 「语音转录必须经服务端代理」「转录是否实时可编辑」属于
 * `chat-ux-acceptance-criteria.md` 第 5 项，本 spec 不评。本条只评**结构**：
 * 入口数量、二级菜单、录音态四件、发送禁用理由。
 */

test.setTimeout(180_000);

/**
 * 麦克风入口计数的作用域。
 *
 * 优先用验收锚点 `chat-task-workbench-composer`；它尚未实现时**退化到整个 `main`**——
 * 这样「两个麦克风」这条能拿到针对当前真实 DOM 的证据，而不是只报一句「锚点不存在」。
 *
 * 退化到 `main` 不会放宽判据：`/chat` 全页只有 composer 一处有麦克风语义元素
 * （2026-08-26 勘探：`chat-mic-button` @ `copilotkit-v2-panel.tsx:1617` 与
 * `chat-mic-device-select` @ `chat-composer-pickers.tsx:162`，两者都在 composer 那一行）。
 * 作用域取大只可能让计数**偏多**，而判据要求恰好 1——偏多只会让门控更严，不会假绿。
 * composer 容器锚点缺失本身，由本文件第一个用例独立记红。
 */
async function composerScope(page: import("@playwright/test").Page) {
  const anchored = page.getByTestId("chat-task-workbench-composer");
  if (await anchored.count()) return anchored.first();
  return page.locator("main").first();
}

test("TW-P0-5①②：单行输入随草稿增高，工具收在加号内", async ({ page }) => {
  await openFreshThread(page);

  await expectAnchor(
    page,
    "chat-task-workbench-composer",
    "TW-P0-5①",
    "没有统一 Composer 容器（当前是散落在 panel 里的若干独立控件）",
    30_000,
  );

  // 多行任务输入，不是单行 input——任务描述天然是多行的。
  const tag = await page.getByTestId("copilotkit-v2-input").evaluate((node) => node.tagName.toLowerCase());
  expect(
    tag,
    gapMessage("TW-P0-5①", "copilotkit-v2-input", "任务输入不是多行 textarea"),
  ).toBe("textarea");

  const tools = page.getByTestId("chat-composer-tools");
  await expect(page.getByTestId("chat-attachment-input")).toBeHidden();
  await tools.click();
  for (const [suffix, what] of [
    ["attach", "附件/材料入口"],
    ["mention-agent", "选择能力入口"],
    ["mention-skill", "/技能 入口"],
  ] as const) {
    await expectAnchor(page, `chat-task-workbench-composer-${suffix}`, "TW-P0-5②", `Composer 缺少${what}`, 15_000);
  }
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  const input = page.getByTestId("copilotkit-v2-input");
  await input.focus();
  expect(await input.evaluate((node) => {
    const style = getComputedStyle(node);
    return node.matches(":focus-visible") && style.getPropertyValue("--tw-ring-offset-width").trim() === "0px";
  })).toBe(true);

  const composer = page.getByTestId("chat-task-workbench-composer");
  const initialHeight = (await composer.boundingBox())!.height;
  expect(initialHeight).toBeLessThanOrEqual(60);
  const draft = (await input.boundingBox())!;
  for (const button of [tools, page.getByTestId("copilotkit-v2-send")]) {
    const rect = (await button.boundingBox())!;
    expect(Math.abs(draft.y + draft.height / 2 - rect.y - rect.height / 2)).toBeLessThan(4);
  }
  await input.fill("第一行\n第二行\n第三行");
  await expect.poll(async () => (await composer.boundingBox())!.height).toBeGreaterThan(initialHeight + 32);
  await input.fill("");
  await expect.poll(async () => (await composer.boundingBox())!.height).toBe(initialHeight);

  // issue #2770 —— 「任务模式」「每次都先计划」两个手动开关不得再出现：要不要先计划
  // 由内核 `TaskClassifierMiddleware` 自动判（Phase 14 F02），不是用户点开关。
  for (const removed of ["task-mode", "always-plan-first"] as const) {
    await expect(
      page.getByTestId(`chat-task-workbench-composer-${removed}`),
      `【回归 TW-P0-5②】chat-task-workbench-composer-${removed} 不应再出现：手动先计划开关已删（#2770），见 ${ACCEPTANCE_DOC}`,
    ).toHaveCount(0);
  }
});

test("TW-P0-5⑤：麦克风入口全局唯一（审计实测当前有两个）", async ({ page }) => {
  await openFreshThread(page);
  const scope = await composerScope(page);

  // 麦克风语义的可交互元素：按 testid、可访问名、aria-label 三路取并集，
  // 避免「换个 testid 就绕过门控」。
  const micEntries = await scope.evaluate((root) => {
    const hits: string[] = [];
    const seen = new Set<Element>();
    const record = (el: Element, why: string) => {
      if (seen.has(el) || !el.getClientRects().length) return;
      seen.add(el);
      const testId = el.getAttribute("data-testid") ?? "(no testid)";
      hits.push(`${testId} [${why}]`);
    };
    for (const el of Array.from(root.querySelectorAll("[data-testid]"))) {
      const testId = el.getAttribute("data-testid") ?? "";
      // 只数「入口」本身，不数录音状态提示行（connecting/listening/stopping/error）
      // 和下拉里的选项（listbox/option/empty）。
      if (!/mic/i.test(testId)) continue;
      // `-mic-devices` 是入口的二级菜单触发器（判据 ⑥ 要求它存在），不是第二个入口。
      if (/(connecting|listening|stopping|error|listbox|option|empty|devices)/i.test(testId)) continue;
      record(el, "testid 含 mic");
    }
    for (const el of Array.from(root.querySelectorAll("button, [role='button'], [role='combobox']"))) {
      const name = `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`;
      if (/麦克风|语音|microphone|\bmic\b/i.test(name)) record(el, "可访问名含麦克风语义");
    }
    return hits;
  });

  expect(
    micEntries,
    [
      `【差距 TW-P0-5⑤】Composer 顶层有 ${micEntries.length} 个麦克风入口，应当只有 1 个。`,
      `实测命中：${micEntries.join(" / ")}`,
      "审计原话：删除重复的麦克风入口（当前有两个），设备选择降为语音按钮的二级菜单。",
      "锚点待实现为 data-testid=chat-task-workbench-composer-mic（唯一入口）",
      "输入设备在打开录音设置后选择。",
      `判据见 ${ACCEPTANCE_DOC} 的 TW-P0-5 一节。`,
    ].join("\n"),
  ).toHaveLength(1);
});

test("TW-P0-5⑥：直接用默认设备录音，录音时显示计时/音量/取消/确认", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("workspacex.composer.silence-auto-pause", "0"));
  await openFreshThread(page, CHAT_READ_E2E.recordingControlsEmail);

  const mic = await expectAnchor(
    page,
    "chat-task-workbench-composer-mic",
    "TW-P0-5⑥",
    "没有唯一的语音按钮锚点",
    30_000,
  );

  const devices = page.getByTestId("chat-task-workbench-composer-mic-devices");
  await page.getByTestId("chat-composer-tools").click();
  await devices.click();
  const menu = page.getByTestId("chat-task-workbench-composer-mic-devices-listbox");
  await expect(menu.getByRole("menuitemradio", { name: /系统默认麦克风/ })).toBeChecked();
  await expect(menu.getByText(/云端实时转录/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  const composer = page.getByTestId("chat-task-workbench-composer");
  const composerChromeHeight = () => composer.evaluate((card) => {
    const draft = card.querySelector("textarea")!;
    const footer = card.nextElementSibling!;
    // Subtract the independently auto-growing transcript field. The footer
    // measurement includes its margin so an empty but visible row also fails.
    return card.getBoundingClientRect().height - draft.getBoundingClientRect().height
      + footer.getBoundingClientRect().height + parseFloat(getComputedStyle(footer).marginTop);
  });
  const initialChromeHeight = await composerChromeHeight();
  const desktopViewport = page.viewportSize()!;
  const narrowViewport = { width: 375, height: 812 };
  await page.setViewportSize(narrowViewport);
  await expect(composer).toBeVisible();
  const narrowChromeHeight = await composerChromeHeight();
  await page.setViewportSize(desktopViewport);

  // 录音态四件：计时 + 音量条在语音胶囊上；正在听 → 暂停 / 停止；暂停 → 丢弃 / 继续 / 完成。
  await mic.click();
  await page.getByTestId("chat-mic-confirm-start").click();
  await expect(mic).toHaveAttribute("data-voice-phase", "listening", { timeout: 30_000 });
  await expect(mic).toHaveAccessibleName("停止语音输入");
  await expect(page.getByTestId("chat-composer-recording-setup")).toHaveCount(0);
  expect(await composerChromeHeight()).toBeCloseTo(initialChromeHeight);
  for (const [suffix, what] of [
    ["timer", "录音计时"],
    ["level", "音量指示"],
    ["pause", "暂停"],
  ] as const) {
    await expectAnchor(page, `chat-task-workbench-composer-recording-${suffix}`, "TW-P0-5⑥", `录音态缺少${what}`, 15_000);
  }
  const level = page.getByTestId("chat-task-workbench-composer-recording-level");
  const desktopLevelWidth = (await level.boundingBox())!.width;
  await page.setViewportSize(narrowViewport);
  expect(await composerChromeHeight()).toBeCloseTo(narrowChromeHeight);
  expect(desktopLevelWidth).toBeGreaterThan((await level.boundingBox())!.width);
  const timer = page.getByTestId("chat-task-workbench-composer-recording-timer");
  expect(await timer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.getByTestId("chat-task-workbench-composer-recording-pause").click();
  await expectAnchor(page, "chat-task-workbench-composer-paused", "TW-P0-5⑥", "点「暂停」后没有暂停态", 30_000);
  await expect(mic).toHaveAccessibleName("继续语音输入");
  expect(await composerChromeHeight()).toBeCloseTo(narrowChromeHeight);
  await page.setViewportSize(desktopViewport);
  expect(await composerChromeHeight()).toBeCloseTo(initialChromeHeight);
  for (const [suffix, what] of [
    ["cancel", "丢弃"],
    ["confirm", "完成"],
  ] as const) {
    await expectAnchor(page, `chat-task-workbench-composer-recording-${suffix}`, "TW-P0-5⑥", `暂停态缺少${what}`, 15_000);
  }
  await page.getByTestId("chat-task-workbench-composer-recording-cancel").click();
  await expect(page.getByTestId("chat-task-workbench-composer-paused")).toHaveCount(0);
});

/*
 * ⚠ 诱发方式的一次修正（首轮实测教训）。
 *
 * 本条原本用 `page.route("**\/agents**", 503) + reload` 来构造「Agent 未就绪」。
 * 实测该做法把整张页面打死了：`copilotkit-v2-input` 再也没渲染出来，用例以 3.0m
 * 超时收场，报出来的是「输入框不见了」——一条与本判据毫无关系的噪声红。
 * 用一个会摧毁被测表面的手段去诱发状态，测不出任何东西。
 *
 * 改为用**天然可诱发**的禁用态（空输入）来钉住判据的真正内核：
 * **发送被禁用时，用户必须能读到原因，而不只是一个灰按钮。**
 * 「agent 未就绪」这个具体成因需要一个前端目前没有暴露的注入缝，缺口如实记在
 * 验收卡 TW-P0-5④ 里，不在这里用假手段假装测过。
 */
test("TW-P0-5④：发送被禁用时必须说明原因（不能只是灰掉）", async ({ page }) => {
  await openFreshThread(page);

  const send = page.getByTestId("copilotkit-v2-send");
  const input = page.getByTestId("copilotkit-v2-input");
  await expect(input).toBeVisible({ timeout: 30_000 });
  await input.fill("");
  // 2026-09-02 起"空输入"这条理由不常驻（placeholder 已经说了同一句话），
  // 用户**试图**发送——空输入按 Enter——那一刻才亮出来；其余理由（归档/运行中/上传中）仍常驻。
  await input.press("Enter");

  // 空输入是天然的禁用态；若此实现下发送并未禁用，本条判据无从谈起，如实说明。
  const disabled = await send.isDisabled();
  expect(
    disabled,
    "TW-P0-5④：空输入时发送按钮未禁用，无法在此诱发禁用态——需要另一个注入缝",
  ).toBe(true);

  const reason = await expectAnchor(
    page,
    "chat-task-workbench-composer-send-disabled-reason",
    "TW-P0-5④",
    "发送被禁用但没有说明原因（只是灰掉，用户不知道为什么点不动）",
    20_000,
  );
  expect((await reason.innerText()).trim().length, "禁用原因不能是空文本").toBeGreaterThan(0);
});
