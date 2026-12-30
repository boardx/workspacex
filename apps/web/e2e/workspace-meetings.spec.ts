import { readFile } from "node:fs/promises";
import { test, expect, type Page, type TestInfo, type Browser } from "@playwright/test";
import { FULLSTACK_E2E as users } from "./fullstack-smoke-fixture";

test.use({
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  },
});

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 60000 });
  const sessionToken = await page.evaluate(() => localStorage.getItem("wsx.sessionToken"));
  expect(sessionToken).toBeTruthy();
  return { authorization: "Bearer " + sessionToken };
}

test("三名成员入会，授权发言归属到当场会议并在结束后回看、导出和分享", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(210000);
  const contexts = await Promise.all(
    [1, 2, 3].map(() =>
      browser.newContext({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 900 } }),
    ),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  const [lead, member, admin] = pages as [Page, Page, Page];
  const shot = async (page: Page, name: string) => {
    await page.screenshot({ path: testInfo.outputPath(name + ".png") });
  };
  const tid = (id: string) => lead.getByTestId(id);
  try {
    const [headers] = await Promise.all([
      signIn(lead, users.email, users.password),
      signIn(member, users.memberEmail, users.memberPassword),
      signIn(admin, users.adminEmail, users.adminPassword),
    ]);
    const res = await lead.request.post("/__fullstack_api/messaging/channels", {
      headers,
      data: {
        name: "会议验收-" + Date.now(),
        kind: "private_channel",
        memberUserIds: [users.memberUserId, users.adminUserId],
      },
    });
    expect(res.ok()).toBeTruthy();
    const { roomId } = await res.json();
    const join = async (page: Page, record: boolean) => {
      await expect(page.getByTestId("meeting-lobby")).toBeVisible({ timeout: 35000 });
      await page.getByTestId("lobby-cam").click();
      await expect(page.locator(".mp-preview video")).toBeVisible();
      if (record) {
        await page.getByTestId("lobby-mic").click();
        await expect(page.getByTestId("lobby-mic")).toHaveAttribute("aria-pressed", "true");
        await page.getByTestId("lobby-record").click();
      }
      if (page === lead) {
        await page.getByRole("button", { name: "镜像预览" }).click();
        await shot(lead, "lobby");
      }
      await page.getByTestId("join-meeting").click();
      await expect(page.getByTestId("meeting-stage")).toBeVisible({ timeout: 20000 });
    };
    await lead.goto("/workspace/messages?room=" + roomId);
    await tid("start-meeting").click({ timeout: 40000 });
    await tid("start-video").click();
    await lead.getByLabel("会议主题").fill("产品周会 · 项目进展");
    await join(lead, true);
    await expect(lead.locator(".mt-tile video")).not.toHaveClass(/mirror/);
    await tid("meeting-invite").click();
    const link = await lead.getByLabel("会议链接").inputValue();
    await lead.getByRole("button", { name: "关闭", exact: true }).last().click();
    // One attendee follows the link. Another opens the persisted invitation
    // from the rail on the messages page after the meeting has started.
    await Promise.all([member.goto(link), admin.goto("/workspace/messages")]);
    await admin.getByTestId("task-notifications-trigger").click({ timeout: 30000 });
    const invite = admin.locator('[data-testid="notification-item"][data-kind="huddle"]').first();
    await expect(invite).toContainText("视频会议", { timeout: 20000 });
    await invite.getByRole("button").first().click();
    await expect(admin.getByLabel("会议主题")).toHaveValue("产品周会 · 项目进展");
    await Promise.all([join(member, false), join(admin, false)]);
    for (const p of pages) {
      await expect(p.getByTestId("meeting-tile")).toHaveCount(3, { timeout: 25000 });
      await expect
        .poll(
          () =>
            p
              .locator(".mt-tile video")
              .evaluateAll(
                (nodes) => nodes.filter((n) => {
                  const video = n as HTMLVideoElement;
                  return video.videoWidth > 0 && !video.paused && video.readyState >= 2;
                }).length,
              ),
          { timeout: 30000 },
        )
        .toBe(3);
    }
    await expect(tid("meeting-transcript").locator(".mt-cursor")).toBeVisible({ timeout: 20000 });
    await expect(member.getByTestId("remote-caption")).toBeVisible({ timeout: 12000 });
    await tid("meeting-mic").click();
    await expect(member.getByTestId("remote-caption")).toHaveCount(0);
    await expect(tid("meeting-transcript").locator("article")).toHaveCount(1, { timeout: 30000 });
    await expect(member.getByTestId("meeting-transcript").locator("article")).toHaveCount(1, {
      timeout: 30000,
    });
    const memberCamera = member.locator(".mt-tile video").first();
    const player = await memberCamera.elementHandle();
    await member.getByRole("button", { name: "切换到演讲者视图" }).click();
    await expect(member.locator(".mt-speaker")).toBeVisible();
    expect(await player?.evaluate((video) => video.isConnected)).toBe(true);
    await member.getByRole("button", { name: "切换到宫格视图" }).click();
    await tid("meeting-share").click();
    const shared = member.locator('.mt-tile[data-sharing="true"] video');
    await expect(shared).toBeVisible();
    const frameTime = () => shared.evaluate((el: HTMLVideoElement) =>
      el.videoWidth > 0 && !el.paused && el.readyState >= 2 ? el.currentTime : -1,
    );
    const first = await frameTime();
    await expect.poll(frameTime).toBeGreaterThan(Math.max(0, first) + 0.25);
    await expect(member.locator(".mt-speaker")).toBeVisible();
    await expect.poll(() => member.locator(".mt-tile video").evaluateAll((videos) =>
      videos.filter((node) => {
        const video = node as HTMLVideoElement;
        const rect = video.getBoundingClientRect();
        return video.readyState >= 2 && !video.paused && rect.width >= 100 && rect.height >= 75
          && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
      }).length,
    )).toBe(3);
    await shot(member, "shared-speaker");
    await member.getByRole("button", { name: "切换到宫格视图" }).click();
    await expect(member.locator(".mt-grid")).toBeVisible();
    await expect(shared).toBeVisible();
    await shot(member, "shared-grid");
    await admin.getByTestId("meeting-share").click();
    await expect(shared).toHaveCount(2);
    await expect(member.locator(".mt-grid")).toBeVisible();
    await shot(member, "two-shares");
    await tid("meeting-share").click();
    await expect(shared).toHaveCount(1);
    await expect(member.locator(".mt-grid")).toBeVisible();
    await admin.getByTestId("meeting-share").click();
    await expect(shared).toHaveCount(0);
    await expect(member.locator(".mt-tile video")).toHaveCount(3);
    await shot(lead, "meeting");
    await member.setViewportSize({ width: 390, height: 844 });
    await member.getByLabel("关闭侧栏").click();
    await expect(member.getByRole("button", { name: "设备设置" })).toBeVisible();
    await member.getByTestId("meeting-captions").click();
    await expect(member.getByTestId("meeting-captions")).toHaveAttribute("aria-pressed", "true");
    await shot(member, "mobile");
    const mobileTiles = await member
      .getByTestId("meeting-tile")
      .evaluateAll((tiles) => tiles.map((t) => t.getBoundingClientRect().width));
    expect(mobileTiles.every((w) => w > 340)).toBeTruthy();
    await Promise.all(pages.map((p) => p.getByTestId("meeting-camera").click()));
    await expect(lead.locator(".mt-tile video")).toHaveCount(0);
    await shot(lead, "audio");
    await member.getByTestId("meeting-hand").click();
    await tid("minimize-meeting").click();
    await expect(lead.locator(".mt-mini")).toContainText("1 人举手");
    await expect(lead.locator(".mt-mini")).not.toContainText("正在重试同步");
    const mini = await lead.locator(".mt-mini").boundingBox();
    const send = await lead.getByRole("button", { name: "发送消息", exact: true }).boundingBox();
    expect(mini && send && mini.y + mini.height <= send.y).toBe(true);
    await shot(lead, "minimized");
    await tid("resume-meeting").click();
    await tid("meeting-end").click();
    await tid("end-for-all").click();
    for (const p of pages) await expect(p.getByTestId("meeting-report")).toBeVisible({ timeout: 25000 });
    await expect(lead.locator(".wr-quote")).toHaveCount(1);
    await expect(lead.locator(".wr-quote p")).toHaveText(/\d+/);
    await shot(lead, "report");
    await lead.locator(".wr-citation").first().click();
    await expect(lead.locator(".wr-quote[data-active=true]")).toHaveCount(1);
    await lead.getByLabel("搜索逐字稿").fill("无匹配结果");
    await expect(lead.locator(".wr-quote")).toHaveCount(0);
    await lead.getByLabel("清除搜索").click();
    await shot(member, "mobile-report");
    const download = lead.waitForEvent("download");
    await lead.getByRole("button", { name: /导出/ }).click();
    expect((await download).suggestedFilename()).toContain(".md");
    await lead.getByRole("button", { name: /分享/ }).click();
    await lead.getByRole("button", { name: "确认分享" }).click();
    await expect(lead.getByText("已分享", { exact: true })).toBeVisible();
    await tid("report-back").click();
    await tid("start-meeting").click();
    await tid("meeting-history").click();
    await lead.locator(".mp-history-row").first().click();
    await expect(lead.locator(".wr-quote")).toHaveCount(1);
    await tid("report-back").click();
    await tid("start-meeting").click();
    await tid("start-audio").click();
    await expect(tid("lobby-record")).toHaveAttribute("aria-checked", "false");
    await tid("join-meeting").click();
    await expect(tid("meeting-tile")).toHaveCount(1);
    await expect(lead.locator(".mt-tile video")).toHaveCount(0);
    await tid("meeting-end").click();
    await tid("end-for-all").click();
    await expect(tid("meeting-report")).toBeVisible();
    await expect(lead.locator(".wr-quote")).toHaveCount(0);
    await admin.goto(link);
    await admin.getByRole("button", { name: "查看会议报告" }).click();
    await expect(admin.getByTestId("meeting-lobby")).toHaveCount(0);
    await expect(admin.locator(".wr-quote")).toHaveCount(1);
  } catch (error) {
    await Promise.all(
      pages.map(async (p, i) => {
        await shot(p, "failure-" + i);
        console.log(i, (await p.locator("body").innerText()).slice(-550));
      }),
    );
    throw error;
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});

test("独立会议中心：预约持久化、按原会议号加入并从首页回看报告", async ({
  page: lead,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(210000);
  const member = await browser.newPage({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 900 } });
  const tid = (id: string) => lead.getByTestId(id);
  const title = "研发团队周会 " + Date.now();
  try {
    const [headers] = await Promise.all([
      signIn(lead, users.email, users.password),
      signIn(member, users.memberEmail, users.memberPassword),
    ]);
    const response = await lead.request.post("/__fullstack_api/messaging/channels", {
      headers,
      data: { name: "周会验收-" + Date.now(), kind: "private_channel", memberUserIds: [users.memberUserId] },
    });
    expect(response.ok()).toBeTruthy();
    const { roomId } = await response.json();
    await expect(tid("rail-workspace-messaging")).toBeVisible({ timeout: 60000 });
    await tid("rail-workspace-meetings").click();
    await expect(tid("meeting-home")).toBeVisible({ timeout: 45000 });
    await tid("open-quick").click();
    await expect(tid("quick-room")).toHaveCount(0);
    await expect(lead.getByLabel("会议主题")).toHaveValue(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    await expect(tid("meeting-lobby")).toBeVisible();
    await expect(tid("lobby-cam")).toHaveAttribute("aria-pressed", "false");
    await lead.getByRole("button", { name: "取消", exact: true }).click();

    await tid("open-schedule").click();
    await tid("schedule-room").selectOption(roomId);
    await tid("schedule-title").fill(title);
    const tomorrow = await lead.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
    });
    await tid("schedule-date").fill(tomorrow);
    await tid("schedule-time").fill("14:00");
    await tid("schedule-save").click();
    const entry = lead.getByTestId(/^event-/).filter({ hasText: title });
    await expect(entry).toBeVisible();
    const code = (await entry.innerText()).match(/\d{3} \d{3} \d{3}/)?.[0];
    if (!code) throw new Error("缺少预约会议号");
    await lead.reload();
    await tid("open-query").click();
    await tid("plan-query").fill(title);
    await expect(entry).toContainText(code);
    await lead.screenshot({ path: testInfo.outputPath("agenda.png") });
    await entry.getByTestId(/^enter-/).click();
    await expect(tid("lobby-meeting-code")).toContainText(code);
    await expect(lead.getByLabel("会议主题")).toHaveValue(title);
    await tid("join-meeting").click();
    await expect(tid("meeting-stage")).toBeVisible();

    await member.goto("/workspace/meetings");
    await expect(member.getByTestId(/^event-/).filter({ hasText: title })).toContainText(code);
    await member.getByTestId("open-join").click();
    await member.getByTestId("join-id").fill(code.replaceAll(" ", ""));
    await member.getByTestId("join-next").click();
    await expect(member.getByTestId("lobby-meeting-code")).toContainText(code);
    await member.getByTestId("join-meeting").click();
    for (const page of [lead, member]) await expect(page.getByTestId("meeting-tile")).toHaveCount(2);
    await tid("meeting-end").click();
    await tid("end-for-all").click();
    await expect(tid("meeting-report")).toContainText(title);
    await tid("report-back").click();
    await lead.reload();
    await tid("open-query").click();
    await tid("plan-query").fill(title);
    await expect(lead.getByTestId(/^past-/).filter({ hasText: title })).toBeVisible();
    await expect(entry).toHaveCount(0);
    await lead.getByTestId(/^report-/).filter({ hasText: title }).click();
    await expect(tid("meeting-report")).toContainText(title);
  } catch (error) {
    await lead.screenshot({ path: testInfo.outputPath("center-error.png") });
    await member.screenshot({ path: testInfo.outputPath("member-error.png") });
    throw error;
  } finally {
    await member.close();
  }
});

// Independent journeys, each with new browser storage, private room and live call.
// No simulated responses in the client. The fullstack fixture supplies the ASR loopback.
async function openMeeting(page: Page, info: TestInfo) {
  test.setTimeout(180000);
  const title = info.title + "-" + Date.now();
  const shot = () => page.screenshot({ path: info.outputPath(info.title.split(" ")[0] + ".png") });
  const id = (name: string) => page.getByTestId(name);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const headers = await signIn(page, users.email, users.password);

  const result = await page.request.post("/__fullstack_api/messaging/channels", {
    headers,
    data: { name: title, kind: "private_channel", memberUserIds: [users.memberUserId] },
  });
  expect(result.ok()).toBe(true);
  const { roomId } = await result.json();
  await page.goto("/workspace/meetings");
  await expect(id("meeting-home")).toBeVisible({ timeout: 30000 });

  const quick = async (mode: "video" | "audio" = "video") => {
    await id("open-quick").click();
    if (mode === "audio") await id("quick-audio").click();
    await id("quick-invite").click();
    await id("quick-room").selectOption(roomId);
    await expect(id("lobby-mic")).toHaveAttribute("aria-pressed", "false");
    await expect(id("lobby-cam")).toHaveAttribute("aria-pressed", "false");
    await expect(id("lobby-record")).toHaveAttribute("aria-checked", "false");
    await page.getByLabel("会议主题").fill(title);
  };
  const join = async () => {
    await id("join-meeting").click();
    await expect(id("meeting-stage")).toBeVisible({ timeout: 25000 });
  };
  const end = async () => {
    await id("meeting-end").click();
    await id("end-for-all").click();
    await expect(id("meeting-report")).toContainText(title, { timeout: 25000 });
  };
  const schedule = async (time: string, date?: string) => {
    await id("open-schedule").click();
    await id("schedule-room").selectOption(roomId);
    await id("schedule-title").fill(title);
    if (date) await id("schedule-date").fill(date);
    else await id("schedule-tomorrow").click();
    await id("schedule-time").fill(time);
    await id("schedule-duration").selectOption("30");
  };
  const book = async (time: string) => {
    await schedule(time);
    const booked = await id("schedule-date").inputValue();
    await id("schedule-note").fill("复盘材料" + roomId);
    await id("schedule-save").click();
    const entry = page.getByTestId(/^event-/).filter({ hasText: title });
    await expect(entry).toBeVisible();
    const code = (await entry.innerText()).match(/\d{3} \d{3} \d{3}/)?.[0];
    if (!code) throw new Error("会议号未显示");
    const dashed = code.replaceAll(" ", "-");

    return { entry, booked, code, dashed };
  };
  const withPeer = async (browser: Browser, video: boolean, interact: (peer: Page) => Promise<void>) => {
    const baseURL = new URL(page.url()).origin;
    const peer = await browser.newPage({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 900 } });
    try {
      await signIn(peer, users.memberEmail, users.memberPassword);
      await peer.goto("/workspace/meetings");
      await peer.getByTestId("open-quick").click();
      await peer.getByTestId("quick-invite").click();
      await peer.getByTestId("quick-room").selectOption(roomId);
      await expect(peer.getByTestId("join-meeting")).toHaveText("加入会议");
      if (video) await peer.getByTestId("lobby-cam").click();
      await peer.getByTestId("join-meeting").click();
      await expect(id("meeting-tile")).toHaveCount(2, { timeout: 25000 });

      await interact(peer);
      await peer.getByTestId("meeting-end").click();
      await peer.getByTestId("meeting-leave").click();
      await expect(id("meeting-tile")).toHaveCount(1);
    } finally {
      await peer.close();
    }
  };
  const transcribe = async (onLive?: () => Promise<void>) => {
    await quick();
    await id("lobby-mic").click();
    await id("lobby-record").click();
    await join();
    const transcript = id("meeting-transcript");
    await expect(transcript.locator(".mt-cursor")).toBeVisible({ timeout: 25000 });

    await onLive?.();
    await id("meeting-mic").click();
    await expect(transcript.locator(".mt-cursor")).toHaveCount(0);
    await expect(transcript.locator("article .mt-person button")).toHaveCount(1, { timeout: 25000 });
    const text = await transcript.locator("article p").innerText();
    expect(text).toContain(users.asrTranscriptPrefix);
    expect(Number(text.slice(users.asrTranscriptPrefix.length).trim())).toBeGreaterThan(0);

    return { transcript, text };
  };
  return { id, title, roomId, button, quick, book, schedule, join, end, shot, withPeer, transcribe };
}

test("R01 跨日与带横线的会议号", async ({ page }, info) => {
  const { id, title, roomId, book, shot, join, end } = await openMeeting(page, info);
  const { entry, booked, code, dashed } = await book("23:50");
  const tomorrow = new Date(booked + "T00:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  await id("after").click();
  await expect(id("date-" + tomorrow.toISOString().slice(0, 10))).toHaveAttribute("aria-pressed", "true");
  await expect(entry).toContainText("次日 00:20");
  await expect(entry).toBeVisible();
  await page.reload();
  await id("open-query").click();
  await id("plan-query").fill("复盘材料" + roomId);
  await expect(entry).toBeVisible();
  await id("plan-query").fill(dashed);
  await expect(entry).toContainText(code);
  await shot();
  await entry.getByTestId(/^enter-/).click();
  await expect(id("lobby-meeting-code")).toContainText(code);
  await expect(page.getByLabel("会议主题")).toHaveValue(title);
  await join();
  await end();
});

test("R02 冲突避让与整段邀请", async ({ page }, info) => {
  const { id, title, book, schedule, shot, join, end } = await openMeeting(page, info);
  const { booked, code, dashed } = await book("16:00");
  await schedule("16:00", booked);
  await expect(id("schedule-conflict")).toContainText(title);
  await id("next-free").click();
  await expect(id("schedule-conflict")).toHaveCount(0);
  await expect(id("schedule-time")).toHaveValue("16:30");
  await id("cancel-dialog").click();
  await id("keep-draft").click();
  await expect(id("schedule-time")).toHaveValue("16:30");
  await expect(id("schedule-title")).toHaveValue(title);
  await id("cancel-dialog").click();
  await id("discard-draft").click();
  await id("open-join").click();
  await id("join-id").fill("邀请你参加会议 会议号 " + dashed + "，16:00 开始");
  await shot();
  await id("join-next").click();
  await expect(id("lobby-meeting-code")).toContainText(code);
  await expect(page.getByLabel("会议主题")).toHaveValue(title);
  await join();
  await end();
});

test("R03 入会隐私与设备预览", async ({ page }, info) => {
  const { id, quick, shot, join, end } = await openMeeting(page, info);
  await quick();
  await id("lobby-cam").click();
  await expect(id("lobby-camera-size")).toContainText("×", { timeout: 20000 });
  const camera = await page
    .locator(".mp-preview video")
    .evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0]!);
  await id("lobby-cam").click();
  await expect.poll(() => camera.evaluate((t) => t.readyState)).toBe("ended");
  await expect(page.locator(".mp-preview video")).toHaveCount(0);
  await expect(page.getByText(/静音且关闭视频入会/)).toBeVisible();
  await shot();
  await join();
  await expect(page.locator(".mt-tile video")).toHaveCount(0);
  await end();
});

test("R04 语音电平和开麦状态", async ({ page }, info) => {
  const { id, quick, shot, join, end } = await openMeeting(page, info);
  await quick("audio");
  await id("lobby-mic").click();
  await expect(id("lobby-input-level")).toBeVisible();
  await expect
    .poll(() =>
      id("lobby-input-level")
        .locator("meter")
        .evaluate((m: HTMLMeterElement) => m.value),
      { intervals: [83, 101, 117], timeout: 10000 },
    )
    .toBeGreaterThan(0);
  await shot();
  await join();
  await expect(id("meeting-mic")).toHaveText("静音");
  await id("meeting-mic").click();
  await expect(id("meeting-mic")).toHaveText("解除静音");
  await id("meeting-mic").click();
  await expect(id("meeting-mic")).toHaveText("静音");

  await end();
});

test("R05 摄像头清晰度切换", async ({ page }, info) => {
  const { id, quick, shot, join, end } = await openMeeting(page, info);
  await quick();
  await id("lobby-cam").click();
  await expect(id("lobby-camera-size")).toBeVisible({ timeout: 20000 });
  await id("lobby-video-quality").selectOption("economy");
  await expect(id("lobby-video-quality")).toHaveValue("economy");
  await expect(id("lobby-camera-size")).toContainText(/× (360|480)/);
  await id("lobby-video-quality").selectOption("hd");
  await expect(id("lobby-camera-size")).toContainText("720");
  await shot();
  await join();
  await expect
    .poll(() => page.locator(".mt-tile video").evaluate((v: HTMLVideoElement) => v.videoHeight))
    .toBeGreaterThanOrEqual(720);

  await end();
});

test("R06 共享聚焦和恢复布局", async ({ page, browser }, info) => {
  const { button, quick, shot, join, withPeer, end } = await openMeeting(page, info);
  await quick();
  await page.getByTestId("lobby-cam").click();
  await join();
  await withPeer(browser, true, async (peer) => {
    const tile = page.locator(".mt-tile").filter({ hasText: "（我）" });
    await tile.locator(".mt-focus").click();
    await peer.getByTestId("meeting-share").click();
    const share = page.locator('.mt-tile[data-sharing="true"][data-primary="true"] video');
    await expect(share).toBeVisible({ timeout: 25000 });
    const frame = () =>
      share.evaluate((v: HTMLVideoElement) => (v.videoWidth && !v.paused ? v.currentTime : 0));
    const start = await frame();
    await expect.poll(frame, { timeout: 25000 }).toBeGreaterThan(start + 0.25);
    const player = await share.elementHandle();
    await button("放大共享画面").click();
    await expect(page.getByText("125%")).toBeVisible();
    await page.getByLabel(/方向键滚动/).press("ArrowRight");
    await expect.poll(() => page.getByLabel(/方向键滚动/).evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await button("适应窗口").click();
    await button("隐藏参会人画面").click();
    await expect(tile).toBeHidden();
    await button("显示参会人画面").click();
    await expect(tile).toBeVisible();
    await button("全屏会议").click();
    await button("退出全屏").click();
    expect(await player?.evaluate((v) => v.isConnected)).toBe(true);
    await shot();
    await peer.getByTestId("meeting-share").click();
    await expect(tile).toHaveAttribute("data-primary", "true");
  });
  await end();
});

test("R07 举手筛选与会话草稿", async ({ page, browser }, info) => {
  const { id, quick, shot, join, withPeer, end } = await openMeeting(page, info);
  await quick();
  await join();
  await withPeer(browser, false, async (peer) => {
    await id("meeting-chat").click();
    const input = page.getByRole("textbox", { name: /发送到/ });
    await input.fill("草稿");
    await input.press("Shift+Enter");
    await input.pressSequentially("OK");
    await peer.getByTestId("meeting-hand").click();
    await id("meeting-members").click();
    await page.getByLabel("按参会状态筛选").selectOption("已举手");
    await expect(page.getByRole("heading", { name: /1 \/ 2 人/ })).toBeVisible();
    await page.getByRole("button", { name: /^固定成员/ }).click();
    await id("meeting-chat").click();
    await expect(input).toHaveValue("草稿\nOK");
    await input.press("Enter");
    await expect(page.locator(".mt-chat time")).toBeVisible();
    await peer.getByTestId("meeting-chat").click();
    await expect(peer.locator(".mt-chat")).toContainText("草稿", { timeout: 15000 });
    await shot();
  });
  await end();
});

test("R08 发言授权和字幕", async ({ page }, info) => {
  const { transcribe, shot, end } = await openMeeting(page, info);
  await transcribe(async () => {
    await page.getByLabel("切换字幕字号，当前标准").click();
    await expect(page.getByLabel("切换字幕字号，当前大")).toBeVisible();
    await expect(page.locator(".mt-captions")).toContainText(/\d+/);
    await shot();
  });
  await end();
});

test("R09 按人搜索定稿", async ({ page }, info) => {
  const { transcribe, shot, end } = await openMeeting(page, info);
  const { transcript, text } = await transcribe();
  await page.getByLabel("暂停跟随").click();
  await page.getByLabel("恢复跟随").click();
  await page.getByLabel("搜索转录").click();
  await page.getByLabel("按发言人筛选").selectOption(users.userId);
  await page.getByLabel("搜索发言").fill(text.slice(0, 2));
  await expect(transcript.locator("mark").first()).toBeVisible();
  await shot();

  await end();
});

test("R10 逐字稿和历史报告", async ({ page }, info) => {
  const { transcribe, shot, id, title, end } = await openMeeting(page, info);
  await transcribe();
  await end();
  await expect(page.locator(".wr-quote")).toHaveCount(1);
  await page.getByLabel("按发言人筛选").selectOption(users.userId);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /TXT/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.txt$/);
  const content = await readFile(await file.path(), "utf8");
  const quote = await page.locator(".wr-quote p").innerText();
  expect(content).toContain(title + " · 筛选结果");
  expect(content).toContain("包含 1 / 1 条定稿");
  expect(content).toContain(quote);
  await shot();
  await id("report-back").click();
  await page.reload();
  await id("open-query").click();
  await id("plan-query").fill(title);
  await page
    .getByTestId(/^past-/)
    .filter({ hasText: title })
    .click();
  await expect(page.locator(".wr-quote p")).toHaveText(quote);
});

test("独立快速会议可直接确认，改名后跨模块保持同一双向音视频通话", async ({
  page, browser, baseURL,
}, info) => {
  test.setTimeout(240000);
  const peer = await browser.newPage({ baseURL, locale: "zh-CN", permissions: ["camera", "microphone"] });
  const id = (key: string) => page.getByTestId(key);
  const shot = (key: string) => page.screenshot({ path: info.outputPath(key + ".png") });
  const rename = async (title: string) => {
    await id("meeting-rename").click();
    await id("meeting-title-input").fill(title);
    await id("meeting-title-save").click();
    await expect(id("meeting-title-input")).toHaveCount(0);
  };
  const cameraAndMic = async (p: Page) => {
    await p.getByTestId("lobby-cam").click();
    await p.getByTestId("lobby-mic").click();
    await expect(p.getByTestId("lobby-camera-size")).toContainText("×");
    await expect(p.getByTestId("lobby-mic")).toHaveAttribute("aria-pressed", "true");
  };
  try {
    await signIn(page, users.email, users.password);
    await id("rail-workspace-meetings").click();
    await id("open-quick").click();
    await expect(id("quick-room")).toHaveCount(0);
    const title = await page.getByLabel("会议主题").inputValue();
    expect(title).toMatch(/^视频会议 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    await expect(id("join-meeting")).toBeEnabled();
    await page.locator("dialog.mp-lobby").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await shot("instant");
    await cameraAndMic(page);
    await id("join-meeting").click();
    await expect(id("meeting-stage")).toContainText(title);
    await expect(id("meeting-chat")).toHaveCount(0);
    await id("meeting-invite").click();
    const link = await page.getByLabel("会议链接").inputValue();
    expect(new URL(link).pathname).toMatch(/^\/m\/[\w-]{22}$/);
    const number = (await id("stage-meeting-code").innerText()).replace(/\D/g, "");
    expect(number).toMatch(/^[1-9]\d{8}$/);
    await expect(page.locator(".mt-code b")).toHaveText(number.match(/.../g)!.join(" "));
    await shot("invitation");
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    // A fresh context first has to authenticate. The invitation must survive the redirect.
    await peer.goto(link);
    await peer.getByTestId("login-email").fill(users.memberEmail);
    await peer.getByTestId("login-password").fill(users.memberPassword);
    await peer.getByTestId("login-submit").click();
    await expect(peer.getByLabel("会议主题")).toHaveValue(title, { timeout: 60000 });
    await expect(peer.getByTestId("lobby-meeting-code")).toContainText(number.match(/.../g)!.join(" "));
    await peer.screenshot({ path: info.outputPath("invite-after-login.png") });
    await cameraAndMic(peer);
    await peer.getByTestId("join-meeting").click();
    await expect(peer.getByTestId("meeting-tile")).toHaveCount(2);
    await expect(peer.getByTestId("meeting-rename")).toHaveCount(0);
    const edited = "产品讨论 " + Date.now();
    await rename(edited);
    await expect(peer.getByTestId("meeting-stage")).toContainText(edited);
    await expect(page.locator(".mt-tile video")).toHaveCount(2);
    await expect(peer.locator(".mt-tile video")).toHaveCount(2);
    // Retain object references on both ends. A page reload, replacement track
    // or a reconnect with the same title cannot satisfy these assertions.
    const remote = peer.locator(".mt-tile video:not(.mirror)");
    const decoded = () => remote.evaluate((v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames);
    await expect.poll(decoded).toBeGreaterThan(1);
    const received = await remote.evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0]!);
    const sent = await page.locator(".mt-tile video.mirror")
      .evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0]!);
    const audio = await page.locator("audio").filter({ visible: false }).evaluateHandle((v: HTMLAudioElement) => v);
    await expect.poll(() => audio.evaluate((v) => v.currentTime)).toBeGreaterThan(0);
    await id("minimize-meeting").click();
    let frames = await decoded();
    for (const moduleKey of ["home", "workspace-messaging", "workspace-meetings"]) {
      const before = await audio.evaluate((v) => v.currentTime);
      await id("rail-" + moduleKey).click();
      await expect(id("rail-" + moduleKey)).toHaveAttribute("aria-current", "page", { timeout: 90000 });
      await expect(id("resume-meeting")).toContainText(edited);
      await expect.poll(() => page.locator(".mt-thumb video").evaluate((v: HTMLVideoElement) => v.videoWidth))
        .toBeGreaterThan(0);
      await expect.poll(() => audio.evaluate((v) => v.isConnected && !v.paused ? v.currentTime : -1)).toBeGreaterThan(before);
      await expect.poll(decoded).toBeGreaterThan(frames);
      frames = await decoded();
      expect(await sent.evaluate((track) => track.readyState)).toBe("live");
      expect(await received.evaluate((track) => track.readyState)).toBe("live");
      await expect(peer.getByTestId("meeting-tile")).toHaveCount(2);
      if (moduleKey === "home") await expect(id("home-screen")).toBeVisible();
      await shot(moduleKey);
    }
    await id("resume-meeting").click();
    await expect(id("meeting-tile")).toHaveCount(2);
    expect(await page.locator(".mt-tile video.mirror")
      .evaluate((v: HTMLVideoElement, track) => (v.srcObject as MediaStream).getVideoTracks()[0] === track, sent)).toBe(true);
    await shot("resumed");
    await id("meeting-end").click();
    await id("end-for-all").click();
    await expect(id("meeting-report")).toContainText(edited);
    await expect.poll(() => sent.evaluate((track) => track.readyState)).toBe("ended");
    await expect(id("resume-meeting")).toHaveCount(0);
    const finalTitle = edited + " · 复盘";
    await rename(finalTitle);
    await id("report-back").click();
    const history = page.getByTestId(/^past-/).filter({ hasText: finalTitle });
    await expect(history).toBeVisible();
    await page.reload();
    await expect(history).toBeVisible({ timeout: 60000 });
  } catch (error) {
    await Promise.allSettled([shot("host-error"), peer.screenshot({ path: info.outputPath("peer-error.png") })]);
    throw error;
  } finally {
    await peer.close();
  }
});

test("9 位号与旧邀请可加入同一场，虚化及自定义背景随视频发送", async ({ page, browser, baseURL }, info) => {
  const peer = await browser.newPage({ baseURL, locale: "zh-CN" });
  const id = (key: string) => page.getByTestId(key);
  const shot = (key: string) => page.screenshot({ path: info.outputPath(key + ".png") });
  try {
    await Promise.all([signIn(page, users.email, users.password), signIn(peer, users.memberEmail, users.memberPassword)]);
    await page.goto("/workspace/meetings");
    await id("open-quick").click();
    const title = await page.getByLabel("会议主题").inputValue();
    await id("lobby-cam").click();
    await expect(id("lobby-camera-size")).toContainText("×");
    await id("background-blur").click();
    await expect(id("background-blur")).toHaveAttribute("aria-pressed", "true");
    await shot("blur-preview");
    const started = page.waitForResponse((response) => response.url().endsWith("/messaging/meetings/instant"));
    await id("join-meeting").click();
    const { huddleId } = await (await started).json() as { huddleId: string };
    await expect(id("stage-meeting-code")).toBeVisible();
    const code = (await id("stage-meeting-code").innerText()).replace(/\D/g, "");
    expect(code).toHaveLength(9);

    // Previously issued links still work and do not open a different call.
    await peer.goto("/workspace/meetings?room=" + huddleId + "&meeting=" + huddleId);
    await expect(peer.getByLabel("会议主题")).toHaveValue(title);
    await peer.getByRole("button", { name: "取消", exact: true }).click();
    await peer.getByTestId("open-join").click();
    await peer.getByTestId("join-id").fill(code);
    await peer.getByTestId("join-next").click();
    await expect(peer.getByLabel("会议主题")).toHaveValue(title);
    await peer.getByTestId("join-meeting").click();
    await expect(id("meeting-tile")).toHaveCount(2);
    const remote = peer.locator(".mt-tile video:not(.mirror)");
    const frames = () => remote.evaluate((v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames);
    await expect.poll(frames).toBeGreaterThan(2);
    await id("meeting-background").click();
    await expect(id("background-blur")).toHaveAttribute("aria-pressed", "true");
    // A solid custom background lets us check actual decoded WebRTC pixels. A
    // local preview-only effect, black video or raw fake-camera stream must fail.
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#a12be3";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL().split(",")[1]!;
    });
    const receivedColor = () => remote.evaluate((video: HTMLVideoElement) => {
      if (video.readyState < 2) return false;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(video, 0, 0, 20, 12);
      const [r, g, b] = ctx.getImageData(1, 1, 1, 1).data;
      return Math.abs(r! - 161) < 25 && Math.abs(g! - 43) < 25 && Math.abs(b! - 227) < 25;
    });
    await id("background-file").setInputFiles({ name: "violet.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await expect(id("background-image")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(receivedColor).toBe(true);
    await shot("custom-camera");
    await peer.screenshot({ path: info.outputPath("received-background.png") });
    await id("background-none").click();
    await expect(id("background-none")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(receivedColor).toBe(false);
    const before = await frames();
    await expect.poll(frames).toBeGreaterThan(before);
    await page.getByRole("button", { name: "完成", exact: true }).click();
    await id("meeting-end").click();
    await id("end-for-all").click();
    await expect(id("meeting-report")).toBeVisible();
  } catch (error) {
    await Promise.allSettled([shot("fx-error"), peer.screenshot({ path: info.outputPath("fx-peer.png") })]);
    throw error;
  } finally {
    await peer.close();
  }
});
