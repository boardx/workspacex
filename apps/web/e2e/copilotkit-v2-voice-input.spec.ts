import { test, expect } from "@playwright/test";
import { CHAT_READ_E2E } from "./chat-read-fixture";

/**
 * DA-19g —— `/chat` 语音输入（评分循环第 1 轮第 5 项缺口，
 * `.harness/state/copilotkit-v2-ux-acceptance-score.md` 第 5 项：新面板此前完全没有
 * 麦克风入口，`grep -rni "mic|voice|audio|asr"` 零命中）。
 *
 * 判据（`.harness/instructions/chat-ux-acceptance-criteria.md` 第 5 项）："麦克风按钮
 * 是否能实时把语音转成文字填进输入框，转录过程中用户能看到实时文字更新（不是录完一段
 * 才整体填入），且转录结果可编辑后再发送"。
 *
 * 复用 `chat-main-shots.spec.ts` "#728 P8 语音实时转录取证" 同一条真实链路，不是重新
 * 打一套桩：真实 `getUserMedia`（本 config 的 `launchOptions.args` 全局挂了
 * `--use-fake-device-for-media-stream`，喂假音频源，采音代码是真实浏览器代码，不是
 * 打桩）→ `WS /chat/asr-draft` → `LOOPBACK_ASR_EMIT_DELTA`（本 config 专属打开，见
 * `playwright.chat-read.config.ts` 头注）驱动的确定性 ASR 替身逐块吐出
 * `CHAT_READ_E2E.asrTranscriptPrefix` 前缀的转录文本。三帧证据：
 *   ① 点击麦克风 → `chat-mic-listening`（"正在听……"）可见；
 *   ② **录音仍在进行时**（还没点停止）转录文字已经出现在 `copilotkit-v2-input` 里——
 *      这一帧才是"实时更新"本身的证据，不是靠猜时序；
 *   ③ 停止后转录文字仍在、可编辑（追加一段手打文字）、发送后作为消息内容出现在对话里。
 */
test.setTimeout(90_000);

test("DA-19g 真实实测：copilotkit-v2 面板麦克风实时转录进输入框、可编辑、发送后成为消息内容", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(CHAT_READ_E2E.voiceCreditEmail);
  await page.getByTestId("login-password").fill(CHAT_READ_E2E.password);
  await page.getByTestId("login-submit").click();
  await page.waitForURL(/\/home$/);

  // 同 `copilotkit-v2-hitl.spec.ts` 记录的编译预热坑：Next dev 首次编译窗口撞上
  // `/info` 探测会让整个 agent 被标记 `runtime_info_fetch_failed`，永久失败。
  await expect
    .poll(
      async () => (await page.request.get("/api/copilotkit/info")).status(),
      { timeout: 60_000, intervals: [500, 1_000, 2_000] },
    )
    .toBe(200);

  await page.goto("/chat");

  const micButton = page.getByTestId("chat-task-workbench-composer-mic");
  await expect(micButton).toBeVisible();
  await expect(micButton).toBeEnabled();

  // ── 录音前：没有转录，麦克风未在监听态 ─────────────────────────────
  const input = page.getByTestId("copilotkit-v2-input");
  await expect(input).toHaveValue("");
  await expect(page.getByTestId("chat-mic-listening")).toHaveCount(0);

  // ── ① 点击麦克风 → "正在听……" 可见（真实 getUserMedia + WS 握手，非 0 秒）──
  const draftSocket = page.waitForEvent("websocket", {
    predicate: (ws) => new URL(ws.url()).pathname.endsWith("/chat/asr-draft"),
    timeout: 15_000,
  });
  await micButton.click();
  await page.getByTestId("chat-mic-confirm-start").click();
  const socket = await draftSocket;
  let pcmBytes = 0;
  socket.on("framesent", ({ payload }) => {
    if (Buffer.isBuffer(payload)) pcmBytes += payload.length;
  });
  await expect(page.getByTestId("chat-mic-listening")).toBeVisible({ timeout: 15_000 });
  await expect(micButton).toHaveAttribute("data-mic-status", "listening");

  // ── ② 录音仍在进行时，转录文字已经出现在输入框——这一帧证明"实时更新"，
  //    不是"停止后整段落入" ──
  await expect
    .poll(async () => input.inputValue(), { timeout: 20_000 })
    .toContain(CHAT_READ_E2E.asrTranscriptPrefix);
  await expect.poll(() => pcmBytes).toBeGreaterThan(0);
  const midRecordingValue = await input.inputValue();

  /*
   * 证明"不是只更新一帧就不动了"。
   *
   * ⚠ 这里此前写的是 `laterValue.length >= midRecordingValue.length`，**那条断言
   * 不可能红**：`>=` 被"完全没有增长"满足，而它旁边的注释却写着"字节数持续增长"。
   * 更糟的是即便改成 `>`，用**长度**当信号也是错的——确定性 ASR 替身回的正文是
   * `[loopback-asr] <累计字节数>`（见 `loopback-asr-provider.ts`），1024 → 2048
   * 位数相同、长度一模一样，于是"转录卡在第一帧"这个要抓的失效照样漏过去。
   *
   * 真正会随"还在实时转录"而变的信号是那个**累计字节数本身**，它由替身按收到的每
   * 一块音频单调累加，因此只要录音还在继续就一定严格增长——是由构造保证的因果，
   * 不是"等一秒钟大概会变"的时序运气。
   */
  /* 前缀取自 `CHAT_READ_E2E`（同一份下发给替身的值），不在本文件里再写死一遍。 */
  const bytesPattern = new RegExp(
    `${CHAT_READ_E2E.asrTranscriptPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(\\d+)`,
  );
  const transcribedBytes = async (): Promise<number> => {
    const matched = bytesPattern.exec(await input.inputValue());
    return matched === null ? -1 : Number(matched[1]);
  };
  const midRecordingBytes = await transcribedBytes();
  expect(midRecordingBytes, `录音中的输入框正文里没有解析出累计字节数："${midRecordingValue}"`)
    .toBeGreaterThan(0);
  await expect
    .poll(transcribedBytes, { timeout: 20_000, intervals: [200, 500] })
    .toBeGreaterThan(midRecordingBytes);

  // Observe more than a short startup burst and verify the user-visible mirror keeps updating.
  const liveText = page.getByTestId("chat-task-workbench-composer-live-transcript");
  await expect.poll(transcribedBytes, { timeout: 30_000 }).toBeGreaterThanOrEqual(16_000 * 2 * 15);
  await expect(micButton).toHaveAttribute("data-voice-phase", "listening");
  await expect(liveText).toContainText(CHAT_READ_E2E.asrTranscriptPrefix);

  // ── ③ 停止录音：转录文字仍在（不是被清空），且可编辑 ──────────────────
  await micButton.click();
  await expect(page.getByTestId("chat-mic-listening")).toHaveCount(0, { timeout: 15_000 });
  await expect(micButton).toHaveAttribute("data-mic-status", "idle", { timeout: 15_000 });

  const receipt = page.getByTestId("chat-task-workbench-composer-transcribed");
  await expect(receipt).toBeVisible();
  expect(await receipt.evaluate((node) => {
    const label = node.lastElementChild;
    return label instanceof HTMLElement && label.scrollWidth <= label.clientWidth;
  })).toBe(true);

  const stoppedValue = await input.inputValue();
  expect(stoppedValue).toContain(CHAT_READ_E2E.asrTranscriptPrefix);
  /*
   * 停止录音之后，转录**不许倒退**——被清空、被截断成第一帧、或被 commit 那条
   * `.completed` 覆盖成一个更小的快照，都是这条路径上真实存在的失效形态，而它们
   * 在原来那句 `stoppedValue.length > 0` 底下全部可以过。
   */
  expect(await transcribedBytes(), "停止录音后转录内容倒退了——收尾覆盖掉了已经转出来的正文")
    .toBeGreaterThanOrEqual(midRecordingBytes);

  // 可编辑：追加一段人类手打文字，证明转录结果不是只读展示。
  const editedSuffix = " ——人工追加编辑";
  await input.fill(`${stoppedValue}${editedSuffix}`);
  await expect(input).toHaveValue(`${stoppedValue}${editedSuffix}`);

  // ── 发送后，转录+编辑的内容确实作为消息内容出现在对话里 ──────────────────
  const messages = page.getByTestId("copilotkit-v2-messages");
  await page.getByTestId("copilotkit-v2-send").click();
  await expect(input).toHaveValue("");
  await expect(messages).toContainText(CHAT_READ_E2E.asrTranscriptPrefix, { timeout: 20_000 });
  await expect(messages).toContainText("人工追加编辑");
});
