import { readFile } from "node:fs/promises";
import { test, expect, type Page, type TestInfo, type Browser } from "@playwright/test";
import { HuddleSession, MeetingDetail, operations } from "@repo/contracts/workspace-messaging";
import { FULLSTACK_E2E as users } from "./fullstack-smoke-fixture";
import { createSurveyOrganization, surveyAccountFixture, switchSurveyOrganization } from "./support/survey-owned-organization";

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
    await openLinkedMeeting(lead, roomId);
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
    await expect(member.locator(".mt-speaker")).toBeVisible();
    await expectLiveVideos(member, 3, 1);
    await shot(member, "shared-speaker");
    await member.getByRole("button", { name: "切换到宫格视图" }).click();
    await expect(member.locator(".mt-grid")).toBeVisible();
    await expect(shared).toBeVisible();
    await shot(member, "shared-grid");
    await admin.getByTestId("meeting-share").click();
    await expect(shared).toHaveCount(2);
    await expect(member.locator(".mt-grid")).toBeVisible();
    await expectLiveVideos(member, 3, 2);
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
    await expect(tid("lobby-invite-conversation")).toHaveAttribute("aria-checked", "false");
    await expect(tid("lobby-record")).toHaveAttribute("aria-checked", "false");
    const personal = lead.waitForResponse((r) => r.url().endsWith(operations.startInstantMeeting.path));
    await tid("join-meeting").click();
    expect(HuddleSession.parse(await (await personal).json())).toMatchObject({ standalone: true, mode: "audio" });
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

async function joinWithPassword(page: Page, secret: string) {
  const field = page.getByTestId("meeting-password");
  const join = page.getByTestId("join-meeting");
  await field.fill("wrong-pass");
  await join.click();
  await expect(page.getByTestId("meeting-password-error")).toContainText("入会密码错误");
  await expect(field).toHaveValue("");
  await expect(page.getByTestId("meeting-stage")).toHaveCount(0);
  await field.fill(secret);
  await join.click();
  await expect(page.getByTestId("meeting-stage")).toBeVisible();
}

async function liveInvite(page: Page) {
  await page.getByTestId("meeting-invite").click();
  const link = await page.getByLabel("会议链接").inputValue();
  await page.getByRole("button", { name: "关闭", exact: true }).last().click();
  return link;
}

async function openLinkedMeeting(page: Page, roomId: string) {
  await page.goto("/workspace/messages?room=" + roomId);
  await page.getByTestId("start-meeting").click({ timeout: 40000 });
  await page.getByTestId("start-video").click();
  const invite = page.getByTestId("lobby-invite-conversation");
  await expect(invite).toHaveAttribute("aria-checked", "false");
  await invite.click();
}

test("快速会议入会密码，访客凭链接预览、输错后原地重试", async ({ page, browser, baseURL }, info) => {
  const guest = await browser.newPage({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 900 } });
  try {
    const { id, quick, join, end } = await openMeeting(page, info);
    await quick();
    const secret = "Quick-" + Date.now();
    await id("meeting-password-toggle").click();
    await id("meeting-password").fill(secret);
    await join();
    const link = await liveInvite(page);
    expect(link).not.toContain(secret);
    await guest.goto(link);
    await expect(guest.getByTestId("meeting-password")).toBeVisible();
    await guest.screenshot({ path: info.outputPath("guest-password.png") });
    await joinWithPassword(guest, secret);
    await expect(id("meeting-tile")).toHaveCount(2);
    await end();
  } finally {
    await guest.close();
  }
});

test("手机同账号改用访客入会，保留电脑端主持人席位并验证音视频", async ({ page, browser, baseURL }, info) => {
  const { id, quick, join, end } = await openMeeting(page, info);
  const mobile = await browser.newPage({
    baseURL, storageState: await page.context().storageState(), locale: "zh-CN",
    viewport: { width: 390, height: 765 }, isMobile: true, hasTouch: true,
  });
  const phone = (name: string) => mobile.getByTestId(name);
  try {
    await quick();
    const secret = "Mobile-" + Date.now();
    await id("meeting-password-toggle").click();
    await id("meeting-password").fill(secret);
    await id("lobby-cam").click();
    await expect(id("lobby-cam")).toHaveAttribute("aria-pressed", "true");
    await id("lobby-mic").click();
    await expect(id("lobby-mic")).toHaveAttribute("aria-pressed", "true");
    await join();
    await mobile.goto(await liveInvite(page));
    const owner = () => mobile.evaluate(() => localStorage.getItem("wsx.sessionToken"));
    const original = await owner();
    expect(!!original).toBe(true);
    await phone("meeting-display-name").fill("手机旁听");
    await phone("meeting-password").fill(secret);
    await phone("join-meeting").click();
    await expect(phone("join-as-guest")).toBeInViewport();
    await mobile.screenshot({ path: info.outputPath("mobile-conflict.png") });
    await phone("meeting-password").fill(secret + "x");
    await phone("join-as-guest").click();
    await expect(phone("meeting-password-error")).toContainText("入会密码错误");
    await expect(id("meeting-tile")).toHaveCount(1);
    await phone("meeting-password").fill(secret);
    await phone("join-as-guest").click();
    await expect(phone("meeting-stage")).toBeVisible();
    await expect(phone("meeting-mic")).toHaveText("解除静音");
    await expect(phone("meeting-camera")).toHaveText("开启视频");
    await expect(phone("meeting-end")).toHaveText("离开会议");
    await expect(phone("meeting-transcript")).toHaveCount(0);
    await expect(id("meeting-end")).toHaveText("结束会议");
    await expect(id("meeting-tile")).toHaveCount(2);
    await expect(id("meeting-tile").filter({ hasText: "手机旁听" })).toBeVisible();
    await expect.poll(() => mobile.locator(".mt-tile video").evaluateAll((els) =>
      els.some((e) => e instanceof HTMLVideoElement && e.videoWidth > 0 && e.currentTime > 0 && !e.paused),
    )).toBe(true);
    await expect(phone("retry-meeting-media")).toHaveCount(0);
    await mobile.screenshot({ path: info.outputPath("mobile-guest.png") });
    await phone("meeting-end").click();
    await phone("meeting-leave").click();
    await expect(id("meeting-tile")).toHaveCount(1);
    expect(await owner() === original).toBe(true);
    await end();
  } finally {
    await mobile.close();
  }
});

test("个人预约切换组织后可改为免密，访客用预约时的链接入会", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(210000);
  const fixture = surveyAccountFixture();
  const guest = await browser.newPage({ baseURL, locale: "zh-CN" });
  const id = (name: string) => page.getByTestId(name);
  const title = "预约验证 " + Date.now();
  const secret = "Edit-" + Date.now();
  try {
    const account = fixture.seed();
    const identity = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/identity/me"));
    await signIn(page, account.email, account.password);
    const identityUrl = (await identity).url();
    await page.goto("/workspace/meetings");
    await id("open-schedule").click();
    await id("schedule-title").fill(title);
    await id("schedule-tomorrow").click();
    await id("meeting-password-toggle").click();
    await id("meeting-password").fill(secret);
    await id("schedule-save").click();
    const event = page.getByTestId(/^event-/).filter({ hasText: title });
    const details = event.getByTestId(/^detail-/);
    await details.click();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await id("copy-invite").click();
    await expect(page.getByText("邀请已复制")).toBeVisible();
    const invitation = await page.evaluate(() => navigator.clipboard.readText());
    expect(invitation).not.toContain(secret);
    expect(invitation).toContain("入会密码");
    const link = invitation.split("\n").at(-1)!;
    expect(link).toMatch(/\/m\/[a-zA-Z0-9_-]{22}$/);

    await page.goto("/home");
    expect(await createSurveyOrganization(page, identityUrl)).not.toBe(account.orgId);
    await expect(page).toHaveURL(/\/projects(?:\?.*)?$/, { timeout: 90000 });
    await page.goto("/workspace/meetings");
    await id("open-query").click();
    await id("plan-query").fill(title);
    await details.click();
    await id("edit-event").click();
    await expect(id("meeting-password")).toHaveValue("");
    await id("meeting-password-toggle").click();
    await id("schedule-save").click();
    await expect(event.getByLabel("需要入会密码")).toHaveCount(0);
    await event.getByTestId(/^enter-/).click();
    await id("join-meeting").click();
    expect(await liveInvite(page)).toBe(link);
    await guest.goto(link);
    await expect(guest.getByTestId("lobby-meeting-code")).toBeVisible();
    await expect(guest.getByTestId("meeting-password")).toHaveCount(0);
    await guest.getByTestId("join-meeting").click();
    await expect(id("meeting-tile")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("personal-switched.png") });
    await id("meeting-end").click();
    await id("end-for-all").click();
    await expect(id("meeting-report")).toContainText(title);
  } finally {
    await guest.close();
    fixture.cleanup();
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
    const secret = "Plan-" + Date.now();
    await Promise.all([
      signIn(lead, users.email, users.password),
      signIn(member, users.memberEmail, users.memberPassword),
    ]);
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
    await expect(tid("schedule-room")).toHaveCount(0);
    await tid("meeting-password-toggle").click();
    await tid("meeting-password").fill(secret);
    await tid("schedule-title").fill(title);
    const tomorrow = await lead.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
    });
    await tid("schedule-date").fill(tomorrow);
    await tid("schedule-time").fill("14:00");
    await expect(tid("meeting-password-toggle")).toHaveAttribute("aria-checked", "true");
    await lead.screenshot({ path: testInfo.outputPath("personal-booking.png"), animations: "disabled" });
    const creating = lead.waitForResponse((r) => r.url().endsWith(operations.createMeetingPlan.path)
      && r.request().method() === "POST");
    await tid("schedule-save").click();
    const response = await creating;
    expect(response.request().postDataJSON()).not.toHaveProperty("roomId");
    const payload = await response.json();
    expect(JSON.stringify(payload)).not.toContain(secret);
    const plan = operations.createMeetingPlan.out.parse(payload);
    expect(plan).toMatchObject({ standalone: true, passwordRequired: true, roomId: plan.planId });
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
    await expect(member.getByTestId("meeting-home")).toBeVisible();
    await expect(member.getByTestId(/^event-/).filter({ hasText: title })).toHaveCount(0);
    await member.getByTestId("open-join").click();
    await member.getByTestId("join-id").fill(code.replaceAll(" ", ""));
    await member.getByTestId("join-next").click();
    await expect(member.getByTestId("lobby-meeting-code")).toContainText(code);
    await joinWithPassword(member, secret);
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

// Independent journeys, each with new browser storage and a live call.
// No simulated responses in the client. The fullstack fixture supplies the ASR loopback.
async function openMeeting(page: Page, info: TestInfo) {
  test.setTimeout(180000);
  const title = info.title + "-" + Date.now();
  const shot = () => page.screenshot({ path: info.outputPath(info.title.split(" ")[0] + ".png") });
  const id = (name: string) => page.getByTestId(name);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const headers = await signIn(page, users.email, users.password);

  const note = "复盘材料" + Date.now();
  await page.goto("/workspace/meetings");
  await expect(id("meeting-home")).toBeVisible({ timeout: 30000 });

  const quick = async (mode: "video" | "audio" | "linked" = "video") => {
    if (mode === "linked") {
      const result = await page.request.post("/__fullstack_api" + operations.createChannel.path, {
        headers,
        data: { name: title, kind: "private_channel", memberUserIds: [users.memberUserId] },
      });
      expect(result.ok()).toBe(true);
      await openLinkedMeeting(page, operations.createChannel.out.parse(await result.json()).roomId);
    } else {
      await id("open-quick").click();
      if (mode === "audio") await id("quick-audio").click();
      await expect(id("quick-room")).toHaveCount(0);
    }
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
    await expect(id("schedule-room")).toHaveCount(0);
    await id("schedule-title").fill(title);
    if (date) await id("schedule-date").fill(date);
    else await id("schedule-tomorrow").click();
    await id("schedule-time").fill(time);
    await id("schedule-duration").selectOption("30");
  };
  const book = async (time: string) => {
    await schedule(time);
    const booked = await id("schedule-date").inputValue();
    await id("schedule-note").fill(note);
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
      await peer.goto(await liveInvite(page));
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
  return { id, title, note, button, quick, book, schedule, join, end, shot, withPeer, transcribe };
}

test("R01 跨日与带横线的会议号", async ({ page }, info) => {
  const { id, title, note, book, shot, join, end } = await openMeeting(page, info);
  const { entry, booked, code, dashed } = await book("23:50");
  const tomorrow = new Date(booked + "T00:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  await id("after").click();
  await expect(id("date-" + tomorrow.toISOString().slice(0, 10))).toHaveAttribute("aria-pressed", "true");
  await expect(entry).toContainText("次日 00:20");
  await expect(entry).toBeVisible();
  await page.reload();
  await id("open-query").click();
  await id("plan-query").fill(note);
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
  await quick("linked");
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

async function cameraAndMic(p: Page) {
  await p.getByTestId("lobby-cam").click();
  await p.getByTestId("lobby-mic").click();
  await expect(p.getByTestId("lobby-camera-size")).toContainText("×");
  await expect(p.getByTestId("lobby-mic")).toHaveAttribute("aria-pressed", "true");
}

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
    // Visitors can choose to sign in before joining. Keep the exact invitation.
    await peer.goto(link);
    await peer.getByTestId("guest-login").click();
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

for (const linked of [false, true]) {
  test(`${linked ? "关联" : "独立"}会议最小化后切换组织，双端保持同一音视频轨道、计时和主持人身份`, async ({
    page, browser, baseURL,
  }, info) => {
    test.setTimeout(240000);
    // Use a disposable verified account. Never add a second organization to the
    // shared smoke accounts, whose other tests require single-org membership.
    const fixture = surveyAccountFixture();
    const peer = await browser.newPage({ baseURL, locale: "zh-CN", permissions: ["microphone", "camera"] });
    const id = (key: string) => page.getByTestId(key);
    const remote = (p: Page) => p.locator(".mt-tile video:not(.mirror)");
    const frames = (p: Page) => remote(p).evaluate((v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames);
    const audio = (p: Page) => p.locator("audio").filter({ visible: false });
    const playerTime = (p: Page) => audio(p).evaluate((a: HTMLAudioElement) => a.paused ? -1 : a.currentTime);
    const timer = async () => {
      const value = await page.locator(".mt-time, .mt-resume small").innerText();
      return value.slice(0, 8).split(":").reduce((seconds, part) => 60 * seconds + Number(part), 0);
    };
    try {
      const account = fixture.seed();
      const identity = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/identity/me"));
      const [headers] = await Promise.all([
        signIn(page, account.email, account.password),
        signIn(peer, users.memberEmail, users.memberPassword),
      ]);
      const identityUrl = (await identity).url();
      const secondOrg = await createSurveyOrganization(page, identityUrl);
      expect(secondOrg).not.toBe(account.orgId);
      await expect(page).toHaveURL(/\/projects(?:\?.*)?$/, { timeout: 90000 });
      let sourceRoom: string | undefined;
      if (linked) {
        const created = await page.request.post("/__fullstack_api" + operations.createChannel.path, {
          headers, data: { name: "切组回归频道", kind: "private_channel" },
        });
        expect(created.ok()).toBe(true);
        sourceRoom = operations.createChannel.out.parse(await created.json()).roomId;
      }
      if (sourceRoom) await openLinkedMeeting(page, sourceRoom);
      else {
        await page.goto("/workspace/meetings");
        await id("open-quick").click();
      }
      await cameraAndMic(page);
      const path = sourceRoom ? operations.startOrJoinHuddle.path.replace(":roomId", sourceRoom) : operations.startInstantMeeting.path;
      const started = page.waitForResponse((r) => r.url().endsWith(path));
      await id("join-meeting").click();
      const original = HuddleSession.parse(await (await started).json());
      expect(original.hostUserId).toBe(account.userId);
      await id("meeting-invite").click();
      const link = await page.getByLabel("会议链接").inputValue();
      await page.getByRole("button", { name: "关闭", exact: true }).last().click();
      await peer.goto(link);
      await expect(peer.getByLabel("会议主题")).toHaveValue(original.title);
      await cameraAndMic(peer);
      await peer.getByTestId("join-meeting").click();

      // Retain track objects, not just IDs. The host video elements are expected
      // to be re-created on restore, but a replacement stream must fail.
      const checks = await Promise.all([page, peer].map(async (p) => {
        await expect.poll(() => frames(p), { timeout: 30000 }).toBeGreaterThan(1);
        await expect.poll(() => playerTime(p)).toBeGreaterThan(0);
        const tracks = await Promise.all([p.locator(".mt-tile video.mirror"), remote(p), audio(p)].map(async (element) => {
          const before = await element.evaluateHandle((el: HTMLMediaElement) => (el.srcObject as MediaStream).getTracks()[0]!);
          return async () => {
            expect(await element.evaluate((el: HTMLMediaElement, originalTrack) =>
              originalTrack.readyState === "live" && (el.srcObject as MediaStream).getTracks()[0] === originalTrack, before,
            )).toBe(true);
          };
        }));
        const time = await playerTime(p);
        return async () => {
          for (const sameTrack of tracks) await sameTrack();
          await expect.poll(() => playerTime(p)).toBeGreaterThan(time);
          const count = await frames(p);
          await expect.poll(() => frames(p)).toBeGreaterThan(count);
        };
      }));
      const elapsed = await timer();
      await id("minimize-meeting").click();
      const decoded = await frames(peer);
      await switchSurveyOrganization(page, identityUrl, account.orgId);
      await expect(page).toHaveURL(/\/projects(?:\?.*)?$/, { timeout: 90000 });
      await expect(id("resume-meeting")).toContainText(original.title);
      await expect.poll(timer).toBeGreaterThan(elapsed);
      await expect.poll(() => frames(peer)).toBeGreaterThan(decoded);
      await page.screenshot({ path: info.outputPath("switched-org-mini.png") });
      await id("resume-meeting").click();
      await expect(id("meeting-tile")).toHaveCount(2);
      for (const check of checks) await check();
      const session = await page.evaluate(() => JSON.parse(localStorage.getItem("wsx.session") ?? "null"));
      expect(session).toMatchObject({ currentOrgId: account.orgId, userId: account.userId });
      const token = await page.evaluate(() => localStorage.getItem("wsx.sessionToken"));
      const report = await page.request.get("/__fullstack_api" + operations.getMeeting.path.replace(":huddleId", original.huddleId), {
        headers: { authorization: "Bearer " + token },
      });
      const live = MeetingDetail.parse(await report.json()).session;
      expect(live?.roomId).toBe(original.huddleId);
      await expect(id("meeting-chat")).toHaveCount(0);
      expect(live).toMatchObject({ huddleId: original.huddleId, startedAt: original.startedAt, hostUserId: account.userId });
      expect(live?.participants.find((p) => p.userId === account.userId)?.joinedAt).toBe(original.participants[0]!.joinedAt);
      await id("meeting-hand").click();
      await expect(peer.getByTestId("meeting-members").locator(".mt-hands")).toHaveText("1");
      if (sourceRoom) {
        await id("minimize-meeting").click();
        await switchSurveyOrganization(page, identityUrl, secondOrg);
        await id("resume-meeting").click();
        await expect(id("meeting-chat")).toBeVisible();
        await expect(peer.getByTestId("meeting-chat")).toHaveCount(0);
        for (const check of checks) await check();
        await id("meeting-hand").click();
        await expect(peer.getByTestId("meeting-members").locator(".mt-hands")).toHaveCount(0);

        // Delay only the identity response. The server has switched already
        // while the mini window still has the original channel address.
        await id("minimize-meeting").click();
        const newIdentity = (url: URL) => url.pathname.endsWith("/identity/me") &&
          url.searchParams.get("orgId") === account.orgId;
        let resumeIdentity!: () => void;
        const pause = new Promise<void>((resolve) => { resumeIdentity = resolve; });
        await page.route(newIdentity, async (route) => {
          await pause;
          await route.continue();
        }, { times: 1 });
        try {
          const pending = page.waitForRequest((request) => newIdentity(new URL(request.url())));
          await id("org-switcher").click();
          await id(`org-switcher-option-${account.orgId}`).click();
          await pending;
          const patch = page.waitForResponse((r) => r.request().method() === "PATCH" &&
            r.url().endsWith("/huddle/me") && r.request().postDataJSON()?.muted === true);
          await page.locator(".mt-mini").getByRole("button", { name: "静音", exact: true }).click();
          const response = await patch;
          expect(response.ok()).toBe(true);
          expect(HuddleSession.parse(await response.json())).toMatchObject({ roomId: original.huddleId, standalone: true });
        } finally {
          resumeIdentity();
        }
        await expect.poll(() => page.evaluate(() =>
          JSON.parse(localStorage.getItem("wsx.session") ?? "null")?.currentOrgId)).toBe(account.orgId);
        await id("resume-meeting").click();
        await expect(id("meeting-mic")).toHaveText("解除静音");
        await expect(id("meeting-chat")).toHaveCount(0);
      }
      await id("meeting-end").click();
      await id("end-for-all").click();
      for (const p of [page, peer]) await expect(p.getByTestId("meeting-report")).toContainText(original.title);
    } finally {
      await peer.close();
      fixture.cleanup();
    }
  });
}

// These identities each have exactly one organization. Switching the invitee
// to the host's tenant (or granting them membership) must never be necessary.
async function expectAccount(page: Page, userId: string, orgId: string) {
  const account = await page.evaluate(() => JSON.parse(localStorage.getItem("wsx.session") ?? "null"));
  expect(account).toMatchObject({ userId, currentOrgId: orgId, orgs: [orgId] });
}

for (const linked of [false, true]) {
  test(`跨组织${linked ? "关联" : "独立"}会议，短链接入会、9 位号重入、字幕与个人报告不授予聊天权限`, async ({
    page, browser, baseURL,
  }, info) => {
    test.setTimeout(210000);
    const peer = await browser.newPage({ baseURL, locale: "zh-CN", permissions: ["microphone", "camera"] });
    const host = (key: string) => page.getByTestId(key);
    const guest = (key: string) => peer.getByTestId(key);
    const title = "跨团队交流 " + Date.now();
    const roomName = "私密频道-" + Date.now();
    const checkGuest = () => expectAccount(peer, users.workflowRunsUserId, users.workflowRunsOrgId);
    try {
      const headers = await signIn(page, users.email, users.password);
      await expectAccount(page, users.userId, users.orgId);
      expect(users.workflowRunsOrgId).not.toBe(users.orgId);
      let roomId: string | undefined;
      if (linked) {
        const response = await page.request.post("/__fullstack_api" + operations.createChannel.path, {
          headers, data: { name: roomName, kind: "private_channel", memberUserIds: [users.memberUserId] },
        });
        expect(response.ok()).toBe(true);
        roomId = operations.createChannel.out.parse(await response.json()).roomId;
      }
      if (roomId) await openLinkedMeeting(page, roomId);
      else {
        await page.goto("/workspace/meetings");
        await host("open-quick").click();
      }
      await page.getByLabel("会议主题").fill(title);
      await host("lobby-cam").click();
      await expect(host("lobby-camera-size")).toContainText("×");
      // The facilitator fixture owns the ASR wallet. Wait to unmute until
      // the other account has rejoined, so we test a live remote caption.
      await host("lobby-record").click();
      await expect(host("lobby-record")).toHaveAttribute("aria-checked", "true");
      const startPath = roomId
        ? operations.startOrJoinHuddle.path.replace(":roomId", roomId)
        : operations.startInstantMeeting.path;
      const started = page.waitForResponse((r) => r.url().endsWith(startPath));
      await host("join-meeting").click();
      const { huddleId } = HuddleSession.parse(await (await started).json());
      if (linked) await expect(host("meeting-chat")).toBeVisible();
      await host("meeting-invite").click();
      const link = await page.getByLabel("会议链接").inputValue();
      const code = (await page.locator(".mt-code b").innerText()).replace(/\D/g, "");
      expect(code).toMatch(/^[1-9]\d{8}$/);
      expect(new URL(link).pathname).toMatch(/^\/m\/[\w-]+$/);
      await page.getByRole("button", { name: "关闭", exact: true }).last().click();

      await peer.goto(link);
      await guest("guest-login").click();
      await guest("login-email").fill(users.workflowRunsEmail);
      await guest("login-password").fill(users.workflowRunsPassword);
      await guest("login-submit").click();
      await expect(peer.getByLabel("会议主题")).toHaveValue(title, { timeout: 60000 });
      await checkGuest();
      await expect(guest("meeting-lobby")).not.toContainText(roomName);
      await expect(guest("lobby-meeting-code")).toContainText(code.match(/.../g)!.join(" "));
      const token = await peer.evaluate(() => localStorage.getItem("wsx.sessionToken"));
      const readAsGuest = (path: string) => peer.request.get("/__fullstack_api" + path, {
        headers: { authorization: "Bearer " + token },
      });
      const reportPath = operations.getMeeting.path.replace(":huddleId", huddleId);
      expect((await readAsGuest(reportPath)).status()).toBe(404);
      const enter = async () => {
        const response = peer.waitForResponse((r) => r.url().endsWith(
          operations.startOrJoinHuddle.path.replace(":roomId", huddleId),
        ));
        await guest("join-meeting").click();
        const joined = HuddleSession.parse(await (await response).json());
        expect(joined).toMatchObject({ huddleId, roomId: huddleId, standalone: true });
        expect(joined.roomName).not.toContain(roomName);
        expect(joined.participants.map((p) => p.userId).sort()).toEqual([users.userId, users.workflowRunsUserId].sort());
        await expect(host("meeting-tile")).toHaveCount(2);
        await expect(guest("meeting-tile")).toHaveCount(2);
        await expect(guest("meeting-chat")).toHaveCount(0);
        await checkGuest();
      };
      await expect(guest("meeting-display-name")).not.toHaveValue("");
      await guest("meeting-display-name").fill("外部顾问");
      await guest("lobby-cam").click();
      await expect(guest("lobby-camera-size")).toContainText("×");
      await enter();
      await expect(host("meeting-tile").filter({ hasText: "外部顾问" })).toBeVisible();
      for (const viewer of [page, peer]) {
        const video = viewer.locator(".mt-tile video:not(.mirror)");
        await expect.poll(() => video.evaluate(
          (v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames,
        ), { timeout: 30000 }).toBeGreaterThan(2);
      }
      if (roomId) {
        const messages = operations.listMessages.path.replace(":roomId", roomId);
        expect((await page.request.get("/__fullstack_api" + messages, { headers })).status()).toBe(200);
        expect((await readAsGuest(messages)).status()).toBe(404);
      }
      await peer.screenshot({ path: info.outputPath("external-video.png") });
      await guest("meeting-end").click();
      await guest("meeting-leave").click();
      await expect(host("meeting-tile")).toHaveCount(1);
      await expect(guest("meeting-stage")).toHaveCount(0);

      await guest("open-join").click();
      await guest("join-id").fill(code);
      await guest("join-next").click();
      await expect(peer.getByLabel("会议主题")).toHaveValue(title);
      await enter();
      await host("meeting-mic").click();
      await expect(guest("remote-caption")).toBeVisible({ timeout: 25000 });
      await host("meeting-mic").click();
      const quote = guest("meeting-transcript").locator("article p").first();
      await expect(guest("remote-caption")).toHaveCount(0);
      await expect(quote).toContainText(users.asrTranscriptPrefix, { timeout: 30000 });
      const text = await quote.innerText();
      await host("meeting-end").click();
      await host("end-for-all").click();
      for (const viewer of [page, peer]) {
        await expect(viewer.getByTestId("meeting-report")).toContainText(title, { timeout: 30000 });
        await expect(viewer.locator(".wr-quote p").first()).toHaveText(text);
      }
      await expect(guest("meeting-report").getByRole("button", { name: /分享/ })).toHaveCount(0);
      const report = MeetingDetail.parse(await (await readAsGuest(reportPath)).json());
      expect(report).toMatchObject({ huddleId, roomId: huddleId, standalone: true, session: null });
      expect(report.segments[0]).toMatchObject({ userId: users.userId, text });
      await peer.screenshot({ path: info.outputPath("external-report.png") });
      await peer.reload();
      await expect(peer.getByTestId(/^past-/).filter({ hasText: title })).toBeVisible({ timeout: 60000 });
      await checkGuest();
    } finally {
      await peer.close();
    }
  });
}

test("访客入口在桌面和窄屏上将品牌插图与入会标题分开显示", async ({ page }, info) => {
  await page.goto("/workspace/meetings");
  const entry = page.getByTestId("guest-meeting");
  const title = entry.getByRole("heading", { name: "加入会议" });
  await expect(title).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1380, 375, 320]) {
    await page.setViewportSize({ width, height: 840 });
    const banner = await entry.locator(".mg-brand").boundingBox();
    const label = await entry.locator(".mg-brand strong").boundingBox();
    const heading = await title.boundingBox();
    await page.screenshot({ path: info.outputPath(`guest-entry-${width}.png`) });
    if (!banner || !label || !heading) throw new Error("访客入口缺少品牌或标题");
    expect(banner.height).toBeGreaterThan(0);
    expect(label.y + label.height).toBeLessThanOrEqual(banner.y + banner.height);
    expect(banner.y + banner.height).toBeLessThan(heading.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("主持人与两位未登录访客通过链接和会议号入会，音轨不重复，主持人可关闭其他人的设备", async ({
  page, browser, baseURL,
}, info) => {
  test.setTimeout(270000);
  const options = { baseURL, locale: "zh-CN", permissions: ["camera", "microphone"] };
  const visitors = await Promise.all([browser.newPage(options), browser.newPage(options)]);
  const [first, second] = visitors as [Page, Page];
  const host = (id: string) => page.getByTestId(id);
  const guest = (id: string) => first.getByTestId(id);
  const api = "/__fullstack_api";
  const hasSession = (p: Page) => p.evaluate(() => [localStorage.getItem("wsx.session"), localStorage.getItem("wsx.sessionToken")]);
  try {
    const headers = await signIn(page, users.email, users.password);
    await page.goto("/workspace/meetings");
    await host("open-quick").click();
    await expect(host("meeting-display-name")).not.toHaveValue("");
    await host("meeting-display-name").fill("林老师");
    await page.screenshot({ path: info.outputPath("host-name.png") });
    await cameraAndMic(page);
    const started = page.waitForResponse((r) => r.url().endsWith(operations.startInstantMeeting.path));
    await host("join-meeting").click();
    const original = HuddleSession.parse(await (await started).json());
    const detail = api + operations.getMeeting.path.replace(":huddleId", original.huddleId);
    const infoForHost = async () => MeetingDetail.parse(await (await page.request.get(detail, { headers })).json());
    await host("meeting-invite").click();
    const link = await page.getByLabel("会议链接").inputValue();
    const code = await page.locator(".mt-code b").innerText();
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();

    const pass = first.waitForResponse((r) => r.url().endsWith(operations.createMeetingGuest.path) && r.ok());
    await first.goto(link);
    await second.goto("/workspace/meetings");
    await second.getByTestId("guest-code").fill(code);
    await second.getByTestId("guest-preview").click();
    const response = await (await pass).json();
    expect(response.meeting).not.toHaveProperty("startedByUserId");
    expect(response.meeting).not.toHaveProperty("participants");
    const { token, userId } = operations.createMeetingGuest.out.parse(response);
    const visitorHeaders = { authorization: "Bearer " + token };
    for (const p of visitors) {
      await expect(p.getByTestId("lobby-meeting-code")).toContainText(code);
      await expect(p.getByTestId("lobby-record")).toHaveCount(0);
      await expect(p.getByTestId("lobby-mic")).toHaveAttribute("aria-pressed", "false");
      await expect(p.getByTestId("lobby-cam")).toHaveAttribute("aria-pressed", "false");
      expect(await hasSession(p)).toEqual([null, null]);
    }
    await expect(guest("meeting-display-name")).toHaveValue(response.displayName);
    await guest("meeting-display-name").fill("  小顾  ");
    const secondName = await second.getByTestId("meeting-display-name").inputValue();
    expect(secondName).toMatch(/^访客/);
    await first.screenshot({ path: info.outputPath("guest-preview.png") });
    expect((await infoForHost()).session?.participants).toHaveLength(1);
    expect((await first.request.get(detail, { headers: visitorHeaders })).ok()).toBe(false);
    for (const p of visitors) {
      await cameraAndMic(p);
      await p.getByTestId("join-meeting").click();
      await expect(p.getByTestId("meeting-stage")).toBeVisible();
      await expect(p.getByTestId("meeting-chat")).toHaveCount(0);
      await expect(p.getByTestId("meeting-record")).toHaveCount(0);
    }
    for (const p of [page, ...visitors]) {
      await expect(p.getByTestId("meeting-tile")).toHaveCount(3);
      for (const name of ["林老师", "小顾", secondName]) {
        await expect(p.getByTestId("meeting-tile").filter({ hasText: name })).toBeVisible();
      }
      await expect.poll(() => p.locator(".mt-tile video").evaluateAll((nodes) =>
        nodes.filter((el) => (el as HTMLVideoElement).videoWidth > 0 && (el as HTMLVideoElement).currentTime > 0).length,
      )).toBe(3);
      await expect.poll(() => p.locator("audio").evaluateAll((nodes) => {
        const playing = (nodes as HTMLAudioElement[]).filter((el) => el.srcObject && !el.paused && !el.muted && el.currentTime > 0);
        const tracks = playing.map((el) => (el.srcObject as MediaStream).getAudioTracks()[0]?.id);
        return [playing.length, new Set(tracks).size, playing.every((el) => el.volume > 0 && el.volume < 1)];
      })).toEqual([2, 2, true]);
      await expect.poll(() => p.locator(".mt-tile video").evaluateAll((nodes) =>
        nodes.every((el) => (el as HTMLVideoElement).muted))).toBe(true);
    }
    const report = await infoForHost();
    const visitor = report.session!.participants.find((p) => p.userId === userId)!;
    const leader = report.session!.participants.find((p) => p.userId === original.hostUserId)!;
    expect(visitor.displayName).toBe("小顾");
    expect(leader.displayName).toBe("林老师");
    expect(visitor.record).toBe(false);
    expect((await first.request.get(api + operations.listMeetings.path, { headers: visitorHeaders })).ok()).toBe(false);
    expect((await first.request.patch(api + operations.updateHuddleParticipant.path.replace(":roomId", original.huddleId), {
      headers: visitorHeaders, data: {
        expectedId: original.huddleId, moderate: {
          hostJoinedAt: visitor.joinedAt, device: "mic",
          targets: [{ userId: leader.userId, joinedAt: leader.joinedAt, version: 0 }],
        },
      },
    })).ok()).toBe(false);
    await guest("meeting-members").click();
    await expect(guest("host-mute-all")).toHaveCount(0);
    await host("meeting-members").click();
    await expect(page.getByRole("group", { name: /小顾，访客/ })).toBeVisible();
    const mute = host("host-mute-" + userId);
    const camera = host("host-camera-" + userId);
    await expect(mute).toBeEnabled();
    await expect(camera).toBeEnabled();
    await page.screenshot({ path: info.outputPath("guest-three.png") });
    await mute.click();
    await expect(guest("meeting-mic")).toHaveText("解除静音");
    await camera.click();
    await expect(guest("meeting-camera")).toHaveText("开启视频");
    await expect(second.getByTestId("meeting-mic")).toHaveText("静音");
    await expect(host("meeting-mic")).toHaveText("静音");
    await expect.poll(async () => (await infoForHost()).session?.participants.find((p) => p.userId === userId))
      .toMatchObject({ muted: true, cameraOn: false });
    await first.screenshot({ path: info.outputPath("guest-muted.png") });
    await guest("meeting-mic").click();
    await guest("meeting-camera").click();
    await expect(guest("meeting-mic")).toHaveText("静音");
    await expect.poll(async () => (await infoForHost()).session?.participants.find((p) => p.userId === userId))
      .toMatchObject({ muted: false, cameraOn: true });
    await host("host-mute-all").click();
    await host("host-camera-all").click();
    for (const p of visitors) {
      await expect(p.getByTestId("meeting-mic")).toHaveText("解除静音");
      await expect(p.getByTestId("meeting-camera")).toHaveText("开启视频");
      expect(await hasSession(p)).toEqual([null, null]);
    }
    await expect(host("meeting-mic")).toHaveText("静音");
    await expect(page.locator(".mt-tile video.mirror")).toBeVisible();
    await host("meeting-end").click();
    await host("end-for-all").click();
    await expect(host("meeting-report")).toBeVisible();
    for (const p of visitors) {
      await expect(p.getByTestId("meeting-stage")).toHaveCount(0);
      await expect(p.getByTestId("meeting-report")).toHaveCount(0);
      const exit = p.getByTestId("guest-departure");
      await expect(exit.getByRole("heading")).toHaveText("会议已结束");
      await expect(exit.getByRole("button", { name: "重新加入" })).toHaveCount(0);
      await exit.getByRole("link", { name: "加入其他会议" }).click();
      await expect(p.getByTestId("guest-code")).toBeVisible();
    }
    expect((await first.request.get(detail, { headers: visitorHeaders })).ok()).toBe(false);
    await first.goto(link);
    await expect(guest("guest-meeting").getByRole("alert")).toContainText(/已结束|不存在/);
    await expect(guest("join-meeting")).toHaveCount(0);
  } finally {
    await Promise.all(visitors.map((p) => p.close()));
  }
});

test("访客停止共享、离会和会议结束均释放屏幕并恢复正确的界面", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(180000);
  const visitor = await browser.newPage({ baseURL, locale: "zh-CN" });
  const host = (id: string) => page.getByTestId(id);
  const guest = (id: string) => visitor.getByTestId(id);
  const share = guest("meeting-share");
  const exit = guest("guest-departure");
  const normalColor = (p: Page) => p.getByTestId("meeting-invite").evaluate(el => getComputedStyle(el).color);
  const startSharing = async () => {
    await expect(share).toHaveAttribute("aria-pressed", "false");
    await expect(share).toHaveCSS("color", await normalColor(visitor));
    await share.click();
    await expect(share).toHaveAttribute("aria-pressed", "true");
    await expect(share).not.toHaveCSS("color", await normalColor(visitor));
    await expect(host("meeting-share")).toHaveText("同时共享");
    await expect(host("meeting-share")).toHaveCSS("color", await normalColor(page));
    const preview = visitor.locator('.mt-tile[data-sharing="true"] video');
    await expect(preview).toBeVisible();
    const track = await preview.evaluateHandle((video: HTMLVideoElement) => {
      const source = (video.srcObject as MediaStream).getVideoTracks()[0];
      if (!source || source.readyState !== "live") throw new Error("未捕获屏幕视频轨道");
      return source;
    });
    return track;
  };
  const join = async () => {
    await expect(guest("lobby-mic")).toHaveAttribute("aria-pressed", "false");
    await expect(guest("lobby-cam")).toHaveAttribute("aria-pressed", "false");
    await guest("join-meeting").click();
    await expect(host("meeting-tile")).toHaveCount(2);
  };
  try {
    await signIn(page, users.email, users.password);
    await page.goto("/workspace/meetings");
    await host("open-quick").click();
    await host("join-meeting").click();
    await host("meeting-invite").click();
    const link = await page.getByLabel("会议链接").inputValue();
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    await visitor.goto(link);
    await join();
    const first = await startSharing();
    await visitor.screenshot({ path: info.outputPath("sharing.png") });
    await share.click();
    await expect.poll(() => first.evaluate(t => t.readyState)).toBe("ended");
    await expect(host("meeting-sharing")).toHaveCount(0);
    await expect(share).toHaveText("共享屏幕");
    await expect(share).toHaveCSS("color", await normalColor(visitor));
    await visitor.screenshot({ path: info.outputPath("share-stopped.png") });

    const second = await startSharing();
    await guest("meeting-end").click();
    await guest("meeting-leave").click();
    await expect(exit.getByRole("heading")).toHaveText("你已离开会议");
    expect(await second.evaluate(t => t.readyState)).toBe("ended");
    await expect(host("meeting-tile")).toHaveCount(1);
    await expect(guest("guest-code")).toHaveCount(0);
    const brand = await visitor.locator(".mg-brand").boundingBox();
    const heading = await exit.getByRole("heading").boundingBox();
    if (!brand || !heading) throw new Error("缺少访客离会提示");
    expect(brand.height).toBeGreaterThan(0);
    expect(brand.y + brand.height).toBeLessThan(heading.y);
    await visitor.screenshot({ path: info.outputPath("guest-left.png") });

    await exit.getByRole("button", { name: "重新加入" }).click();
    await join();
    const last = await startSharing();
    await host("meeting-end").click();
    await host("end-for-all").click();
    await expect(exit.getByRole("heading")).toHaveText("会议已结束");
    expect(await last.evaluate(t => t.readyState)).toBe("ended");
    await visitor.screenshot({ path: info.outputPath("guest-ended.png") });
  } finally {
    await visitor.close();
  }
});

// Check the rendered players together. A second view of the same track, a
// frozen frame or a black camera hidden behind the recovery overlay must fail.
async function expectLiveVideos(page: Page, cameras: number, shares: number) {
  const initial = new Map<string, { frames: number; time: number }>();
  await expect.poll(async () => {
    const samples = await page.locator(".mt-tile video").evaluateAll((nodes) => {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 9;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      return nodes.flatMap((node) => {
        const video = node as HTMLVideoElement;
        const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
        const tile = video.closest<HTMLElement>(".mt-tile")!;
        const rect = video.getBoundingClientRect();
        if (!track || !track.enabled || track.muted || track.readyState !== "live" ||
            video.paused || video.readyState < 2 || !video.videoWidth || !video.videoHeight ||
            rect.width < 100 || rect.height < 75 || rect.left < 0 || rect.right > innerWidth ||
            rect.top < 0 || rect.bottom > innerHeight || tile.querySelector(".mt-video-status")) return [];
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        if (!pixels.some((value, i) => i % 4 !== 3 && value > 32)) return [];
        return [{
          id: track.id, share: tile.dataset.sharing === "true",
          frames: video.getVideoPlaybackQuality().totalVideoFrames, time: video.currentTime,
        }];
      });
    });
    const playing = samples.filter((sample) => {
      const before = initial.get(sample.id);
      if (!before) initial.set(sample.id, sample);
      return before && sample.frames > before.frames && sample.time > before.time + 0.25;
    });
    return {
      cameras: playing.filter((v) => !v.share).length,
      shares: playing.filter((v) => v.share).length,
      distinct: new Set(playing.map((v) => v.id)).size,
    };
  }, { timeout: 30000 }).toEqual({ cameras, shares, distinct: cameras + shares });
}

test("访客共享时双方摄像头持续播放，切换主画面及中途加入不打断共享", async ({
  page, browser, baseURL,
}, info) => {
  test.setTimeout(210000);
  const presenter = await browser.newPage({ baseURL, locale: "zh-CN", permissions: ["camera"] });
  const late = await browser.newPage({ baseURL, locale: "zh-CN" });
  const host = (id: string) => page.getByTestId(id);
  const screen = (p: Page) => p.locator('.mt-tile[data-sharing="true"]');
  const camera = (p: Page, self: boolean) => p.locator(`.mt-tile[data-sharing="false"][data-self="${self}"]`);
  const both = (cameras: number, shares: number) =>
    Promise.all([page, presenter].map((p) => expectLiveVideos(p, cameras, shares)));
  const join = async (p: Page) => {
    await p.getByTestId("lobby-cam").click();
    await expect(p.getByTestId("lobby-camera-size")).toContainText("×");
    await p.getByTestId("join-meeting").click();
    await expect(p.getByTestId("meeting-stage")).toBeVisible();
  };
  try {
    await signIn(page, users.email, users.password);
    await page.goto("/workspace/meetings");
    await host("open-quick").click();
    await join(page);
    await host("meeting-invite").click();
    const link = await page.getByLabel("会议链接").inputValue();
    await page.getByRole("button", { name: "关闭", exact: true }).last().click();
    await presenter.goto(link);
    await join(presenter);
    await both(2, 0);
    await host("meeting-members").click();
    await presenter.getByTestId("meeting-share").click();
    await both(2, 1);
    await expect(presenter.getByTestId("meeting-sharing")).not.toContainText(/摄像头已暂停|摄像头已关闭/);
    for (const p of [page, presenter]) {
      await expect(p.getByTestId("meeting-tile")).toHaveCount(3);
      await expect(screen(p)).toHaveAttribute("data-primary", "true");
      await expect(screen(p)).toHaveAttribute("data-self", String(p === presenter));
      await expect(camera(p, true).locator("video")).toBeVisible();
      await expect(camera(p, false).locator("video")).toBeVisible();
      await p.screenshot({ path: info.outputPath(p === presenter ? "sharing-self.png" : "sharing-viewer.png") });
    }
    const screenId = (p: Page) => screen(p).locator("video").evaluate((v: HTMLVideoElement) =>
      (v.srcObject as MediaStream).getVideoTracks()[0]!.id);
    const screens = await Promise.all([page, presenter].map(screenId));
    await page.getByRole("button", { name: "查看视频", exact: true }).click();
    await expect(camera(page, false)).toHaveAttribute("data-primary", "true");
    await page.getByRole("button", { name: "查看共享", exact: true }).click();
    await expect(screen(page)).toHaveAttribute("data-primary", "true");
    await camera(page, false).locator(".mt-focus").click();
    await expect(camera(page, false)).toHaveAttribute("data-primary", "true");
    await expectLiveVideos(page, 2, 1);
    await page.screenshot({ path: info.outputPath("presenter-camera.png") });
    await screen(page).locator(".mt-focus").click();
    await expect(screen(page)).toHaveAttribute("data-primary", "true");

    // Closing the camera locally or from the host's controls must leave the
    // same presentation track running at both ends.
    const toggle = presenter.getByTestId("meeting-camera");
    for (const stop of [toggle, page.getByRole("button", { name: /^关闭 .+ 的摄像头$/ })]) {
      await stop.click();
      await expect(camera(presenter, true).locator("video")).toHaveCount(0);
      await expect(camera(page, false).locator("video")).toHaveCount(0);
      await both(1, 1);
      await toggle.click();
      await both(2, 1);
      expect(await Promise.all([page, presenter].map(screenId))).toEqual(screens);
    }

    await late.goto(link);
    await late.getByTestId("join-meeting").click();
    await expect(late.getByTestId("meeting-tile")).toHaveCount(4);
    await expect(camera(late, true).locator("video")).toHaveCount(0);
    await expectLiveVideos(late, 2, 1);
    await late.screenshot({ path: info.outputPath("sharing-late.png") });
    await presenter.getByTestId("meeting-share").click();
    await Promise.all([page, presenter, late].map(async (p) => {
      await expect(screen(p)).toHaveCount(0);
      await expectLiveVideos(p, 2, 0);
    }));

    // Choose a monitor in Chromium's fake picker. Keep the real capture,
    // encoding and playback paths so hiding the preview cannot stop sending.
    await presenter.evaluate(() => {
      const devices = navigator.mediaDevices;
      const capture = devices.getDisplayMedia.bind(devices);
      devices.getDisplayMedia = (options) => capture({
        ...options,
        video: {
          ...(typeof options?.video === "object" ? options.video : {}),
          displaySurface: "monitor",
        },
      });
    });
    await presenter.getByTestId("meeting-share").click();
    const preview = presenter.getByTestId("meeting-screen-preview");
    await expect(preview).toHaveAttribute("aria-pressed", "false");
    await expect(screen(presenter)).toHaveCount(0);
    await expectLiveVideos(presenter, 2, 0);
    await expectLiveVideos(page, 2, 1);
    await expectLiveVideos(late, 2, 1);
    const received = await screenId(page);
    await presenter.screenshot({ path: info.outputPath("monitor-presenter.png") });
    await page.screenshot({ path: info.outputPath("monitor-viewer.png") });
    await preview.click();
    await expect(preview).toHaveAttribute("aria-pressed", "true");
    await both(2, 1);
    await preview.click();
    await expect(screen(presenter)).toHaveCount(0);
    await expectLiveVideos(page, 2, 1);
    expect(await screenId(page)).toBe(received);
    await presenter.getByTestId("meeting-share").click();
    await expect(preview).toHaveCount(0);
    await expect(screen(page)).toHaveCount(0);
    await host("meeting-end").click();
    await host("end-for-all").click();
    await expect(host("meeting-report")).toBeVisible();
  } finally {
    await Promise.all([presenter.close(), late.close()]);
  }
});
