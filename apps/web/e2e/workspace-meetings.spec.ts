import { test, expect, type Page } from "@playwright/test";
import { FULLSTACK_E2E as users } from "./fullstack-smoke-fixture";

test.use({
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
    await tid("quick-room").selectOption(roomId);
    await tid("quick-next").click();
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
