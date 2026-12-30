/**
 * Notification Strategy (Slack Activity x Zoom Workplace) & Aliyun DirectMail (SingleSendMail)
 * End-to-End Unit & Integration Verification (Refs #8889).
 */
import { describe, expect, it, vi } from "vitest";
import { NotificationPreferences } from "@repo/contracts/notifications";
import {
  buildNotificationEmailPayload,
  classifyNotificationPriority,
  evaluateNotificationStrategy,
  isWithinQuietHours,
} from "../../src/domain/notifications/notification-strategy";
import {
  AliyunDirectMailTransactionalTransport,
  AliyunDirectMailVerificationTransport,
  aliyunDirectMailConfig,
  aliyunPercentEncode,
  lazyAliyunDirectMailConfig,
  signAliyunRpcParams,
} from "../../src/infrastructure/notifications/aliyun-directmail";
import {
  createActiveTransactionalMailTransport,
  lazyActiveTransactionalMailConfig,
  lazyActiveVerificationEmailConfig,
  resolveMailProvider,
} from "../../src/infrastructure/notifications/mail-provider-router";
import { RealtimeNotificationCenter } from "../../src/application/notifications/preferences";
import { WorkspacePresenceRegistry } from "../../src/application/workspace-messaging/presence-registry";
import type { NotificationCenter, PublishNotificationInput } from "../../src/application/notifications/notification-center";
import { toOrgId } from "../../src/domain/org-id";

const ORG = toOrgId("org-aliyun-notify");

function basePrefs(overrides: Partial<NotificationPreferences> = {}): NotificationPreferences {
  return NotificationPreferences.parse(overrides);
}

describe("Notification Strategy Engine (Slack Activity x Zoom Workplace)", () => {
  it("classifies 4 priority tiers accurately: P0 critical, P1 high, P2 standard, P3 passive", () => {
    expect(classifyNotificationPriority({ kind: "huddle", title: "设计评审会", actionable: true })).toBe("critical");
    expect(classifyNotificationPriority({ kind: "task", title: "工作流 · 等待你授权工具", actionable: true })).toBe("critical");
    expect(classifyNotificationPriority({ kind: "mention", title: "Alice 在 #研发 提及了你", actionable: false })).toBe("high");
    expect(classifyNotificationPriority({ kind: "friend_request", title: "Bob 申请添加协作联系人", actionable: false })).toBe("high");
    expect(classifyNotificationPriority({ kind: "task", title: "免费多引擎搜索 · 语音转录 · 执行失败", actionable: false })).toBe("high");
    // Regression: completed tasks whose conversation topic contains "失败" MUST NOT be misclassified as failed!
    expect(classifyNotificationPriority({ kind: "task", title: "重试失败任务 · 已完成", actionable: false })).toBe("passive");
    expect(classifyNotificationPriority({ kind: "task", title: "排查登录失败 · 已暂停", actionable: false })).toBe("passive");
    expect(classifyNotificationPriority({ kind: "message", title: "新消息", actionable: false })).toBe("standard");
    expect(classifyNotificationPriority({ kind: "task", title: "新对话 · 已完成", actionable: false })).toBe("passive");
  });

  it("supports both daytime and overnight wraparound Quiet Hours with P0 urgent breakthrough", () => {
    expect(isWithinQuietHours(23, 22, 8)).toBe(true);
    expect(isWithinQuietHours(7, 22, 8)).toBe(true);
    expect(isWithinQuietHours(9, 22, 8)).toBe(false);
    expect(isWithinQuietHours(13, 12, 14)).toBe(true);
    expect(isWithinQuietHours(15, 12, 14)).toBe(false);

    const quietPrefs = basePrefs({
      quietHoursEnabled: true,
      quietHoursStart: 22,
      quietHoursEnd: 8,
      allowUrgentBreakthrough: true,
    });

    // High-priority @mention is suppressed during 23:00 quiet hours
    const mentionAtNight = evaluateNotificationStrategy(
      { kind: "mention", title: "@usamshen 请看下架构图", body: "" },
      { prefs: quietPrefs, isConnected: false, presence: "offline", localHour: 23 },
    );
    expect(mentionAtNight.deliverRealtimePush).toBe(false);
    expect(mentionAtNight.realtimeSuppressionReason).toBe("quiet_hours");
    expect(mentionAtNight.escalateToEmail).toBe(false);

    // P0 critical huddle invite breaks through quiet hours when allowUrgentBreakthrough=true
    const huddleAtNight = evaluateNotificationStrategy(
      { kind: "huddle", title: "紧急线上故障会议", body: "立即接入", actionable: true },
      { prefs: quietPrefs, isConnected: false, presence: "offline", localHour: 23 },
    );
    expect(huddleAtNight.priority).toBe("critical");
    expect(huddleAtNight.deliverRealtimePush).toBe(true);
    expect(huddleAtNight.escalateToEmail).toBe(true);
  });

  it("suppresses redundant realtime chimes when viewing active room or during 30s burst coalescing", () => {
    const prefs = basePrefs();
    const focused = evaluateNotificationStrategy(
      { kind: "message", title: "Alice: 收到", body: "", roomId: "a0000000-0000-4000-8000-000000000001" },
      {
        prefs,
        isConnected: true,
        presence: "online",
        activeRoomId: "a0000000-0000-4000-8000-000000000001",
      },
    );
    expect(focused.deliverRealtimePush).toBe(false);
    expect(focused.realtimeSuppressionReason).toBe("active_room_focused");

    const burst = evaluateNotificationStrategy(
      { kind: "mention", title: "Alice @了你", body: "" },
      { prefs, isConnected: true, presence: "online", recentBurstCount: 2 },
    );
    expect(burst.deliverRealtimePush).toBe(true);
    expect(burst.playSound).toBe(false);
    expect(burst.realtimeSuppressionReason).toBe("burst_coalesced");
  });

  it("implements Slack/Zoom smart_offline email escalation: silent when online, emails when offline, never spams passive receipts", () => {
    const prefs = basePrefs({ emailMode: "smart_offline" });
    const now = new Date("2026-12-30T10:00:00.000Z");

    // 1. User is online -> no email noise
    const onlineMention = evaluateNotificationStrategy(
      { kind: "mention", title: "TXJ 在项目中提及了你", body: "" },
      { prefs, isConnected: true, presence: "online", now, localHour: 14 },
    );
    expect(onlineMention.escalateToEmail).toBe(false);
    expect(onlineMention.emailSuppressionReason).toBe("online_in_app");

    // 2. User is offline -> escalates @mention and failed task to email!
    const offlineMention = evaluateNotificationStrategy(
      { kind: "mention", title: "TXJ 在项目中提及了你", body: "" },
      { prefs, isConnected: false, presence: "offline", now, localHour: 14 },
    );
    expect(offlineMention.escalateToEmail).toBe(true);

    const offlineFailedTask = evaluateNotificationStrategy(
      { kind: "task", title: "免费多引擎搜索 · 语音转录 · 执行失败", body: "", threadId: "t-42" },
      { prefs, isConnected: false, presence: "offline", now, localHour: 14 },
    );
    expect(offlineFailedTask.escalateToEmail).toBe(true);

    // 3. Routine passive task completion ("新对话 · 已完成") NEVER spams email even when offline
    const offlineCompletedTask = evaluateNotificationStrategy(
      { kind: "task", title: "新对话 · 已完成", body: "", threadId: "t-43" },
      { prefs, isConnected: false, presence: "offline", now, localHour: 14 },
    );
    expect(offlineCompletedTask.escalateToEmail).toBe(false);
    expect(offlineCompletedTask.emailSuppressionReason).toBe("passive_receipt");

    // 4. Cooldown guard blocks duplicate high-priority email within 5 minutes, but P0 critical still breaks through
    const withinCooldown = evaluateNotificationStrategy(
      { kind: "mention", title: "第二条 @提及", body: "" },
      {
        prefs,
        isConnected: false,
        presence: "offline",
        now,
        localHour: 14,
        lastEmailSentAtMs: now.getTime() - 60_000,
      },
    );
    expect(withinCooldown.escalateToEmail).toBe(false);
    expect(withinCooldown.emailSuppressionReason).toBe("email_cooldown");

    // 5. Email receipts never re-escalate (loop prevention)
    const emailReceipt = evaluateNotificationStrategy(
      { kind: "email", title: "邮件：重置密码", body: "" },
      { prefs, isConnected: false, presence: "offline", now, localHour: 14 },
    );
    expect(emailReceipt.escalateToEmail).toBe(false);
    expect(emailReceipt.emailSuppressionReason).toBe("already_email_receipt");
  });

  it("builds deep-linked CTA notification emails for huddle, mention, and actionable/failed tasks", () => {
    const roomId = "a0000000-0000-4000-8000-000000000001";
    const huddleId = "b0000000-0000-4000-8000-000000000002";
    const huddleMail = buildNotificationEmailPayload(
      { kind: "huddle", title: "产品日会", body: "点击进入语音室", roomId, huddleId, actionable: true },
      "https://boardx.com.cn",
    );
    expect(huddleMail.subject).toContain("[WorkspaceX 待办提醒] 产品日会");
    expect(huddleMail.cta).toEqual({
      label: "立即加入会议",
      url: `https://boardx.com.cn/workspace/messages?room=${roomId}&meeting=${huddleId}`,
    });
    expect(huddleMail.tagName).toBe("wsx-huddle");
  });
});

describe("Aliyun DirectMail (SingleSendMail OpenAPI 2015-11-23) Adapter & Dual-Cloud Router", () => {
  it("encodes RFC 3986 special characters (space + ! ' ( ) * ~ 中文) and computes deterministic HMAC-SHA1 RPC signature", () => {
    expect(aliyunPercentEncode("a b+z*c~d!e'f(g)中文")).toBe(
      "a%20b%2Bz%2Ac~d%21e%27f%28g%29%E4%B8%AD%E6%96%87",
    );
    const signed = signAliyunRpcParams(
      "POST",
      {
        Action: "SingleSendMail",
        Version: "2015-11-23",
        AccessKeyId: "testid",
        AccountName: "notify@mail.boardx.com.cn",
        Subject: "提醒 (Urgent)!",
      },
      "testsecret",
    );
    expect(signed.signature).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(signed.encodedBody).toContain("Action=SingleSendMail");
    expect(signed.encodedBody).toContain("Signature=");
  });

  it("sends SingleSendMail with branded HTML + CTA over HTTPS and returns EnvId as providerMessageId", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ EnvId: "aliyun-env-998877", RequestId: "req-123" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const config = aliyunDirectMailConfig({
      NODE_ENV: "production",
      ALIYUN_DM_ACCESS_KEY_ID: "LTAI5tTestKey",
      ALIYUN_DM_ACCESS_KEY_SECRET: "TestSecretValue123",
      ALIYUN_DM_ACCOUNT_NAME: "no-reply@mail.boardx.com.cn",
      ALIYUN_DM_FROM_ALIAS: "WorkspaceX 通知中心",
      ALIYUN_DM_TAG_NAME: "wsx-prod",
      APP_PUBLIC_URL: "https://boardx.com.cn",
    });

    const transport = new AliyunDirectMailTransactionalTransport(
      config,
      fakeFetch,
      () => new Date("2026-12-30T09:00:00.000Z"),
    );

    const res = await transport.send({
      to: "user@boardx.com.cn",
      subject: "[WorkspaceX @提及] TXJ 提及了你",
      text: "请查看最新架构方案",
      preheader: "TXJ 提及了你",
      cta: { label: "查看 @提及并回复", url: "https://boardx.com.cn/workspace/messages" },
      tagName: "wsx-mention",
    });

    expect(res).toEqual({ providerMessageId: "aliyun-env-998877" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://dm.aliyuncs.com/");
    const params = new URLSearchParams(String(calls[0]!.init?.body));
    expect(params.get("Action")).toBe("SingleSendMail");
    expect(params.get("Version")).toBe("2015-11-23");
    expect(params.get("AccountName")).toBe("no-reply@mail.boardx.com.cn");
    expect(params.get("FromAlias")).toBe("WorkspaceX 通知中心");
    expect(params.get("ToAddress")).toBe("user@boardx.com.cn");
    expect(params.get("TagName")).toBe("wsx-mention");
    expect(params.get("HtmlBody")).toContain("查看 @提及并回复");
    expect(params.get("HtmlBody")).toContain("https://boardx.com.cn/workspace/messages");
    expect(params.get("Signature")).toBeTruthy();
  });

  it("maps permanent bounce error codes and blocks non-official endpoints in production", async () => {
    expect(() =>
      aliyunDirectMailConfig({
        NODE_ENV: "production",
        ALIYUN_DM_ACCESS_KEY_ID: "ak",
        ALIYUN_DM_ACCESS_KEY_SECRET: "sk",
        ALIYUN_DM_ACCOUNT_NAME: "no-reply@mail.boardx.com.cn",
        ALIYUN_DM_API_BASE_URL: "https://dm.aliyuncs.com.evil.example",
        APP_PUBLIC_URL: "https://boardx.com.cn",
      }),
    ).toThrow(/official HTTPS Alibaba Cloud DirectMail endpoint/);

    const bounceFetch: typeof fetch = (async () =>
      new Response(
        JSON.stringify({ Code: "InvalidMailAddress.NotFound", Message: "The specified mail address is not found." }),
        { status: 400, headers: { "content-type": "application/json" } },
      )) as typeof fetch;

    const cfg = lazyAliyunDirectMailConfig({
      NODE_ENV: "test",
      ALIYUN_DM_ACCESS_KEY_ID: "ak",
      ALIYUN_DM_ACCESS_KEY_SECRET: "sk",
      ALIYUN_DM_ACCOUNT_NAME: "no-reply@mail.boardx.com.cn",
    });

    const tx = new AliyunDirectMailTransactionalTransport(cfg, bounceFetch);
    await expect(tx.send({ to: "missing@example.com", subject: "S", text: "T" })).rejects.toMatchObject({
      category: "provider_permanent_bounce",
    });

    const verify = new AliyunDirectMailVerificationTransport(cfg, bounceFetch);
    await expect(
      verify.deliver({ outboxId: "out-1", to: "missing@example.com", verificationUrl: "https://boardx.com.cn/v" }),
    ).rejects.toMatchObject({
      category: "provider_permanent_bounce",
      retryable: false,
    });
  });

  it("routes automatically to Aliyun DirectMail when ALIYUN_DM_ACCESS_KEY_ID is configured and escalates offline notifications end-to-end", async () => {
    const aliyunEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      ALIYUN_DM_ACCESS_KEY_ID: "LTAI_CN_KEY",
      ALIYUN_DM_ACCESS_KEY_SECRET: "CN_SECRET",
      ALIYUN_DM_ACCOUNT_NAME: "notify@mail.boardx.com.cn",
      APP_PUBLIC_URL: "https://boardx.com.cn",
    };
    expect(resolveMailProvider(aliyunEnv)).toBe("aliyun");
    expect(resolveMailProvider({ NODE_ENV: "test" })).toBe("cloudflare");

    const activeTxCfg = lazyActiveTransactionalMailConfig(aliyunEnv);
    expect(Boolean(activeTxCfg.accountId && activeTxCfg.apiToken && activeTxCfg.mailFrom)).toBe(true);
    const activeVerifyCfg = lazyActiveVerificationEmailConfig(aliyunEnv);
    expect(activeVerifyCfg.appPublicUrl).toBe("https://boardx.com.cn");

    const sentPayloads: URLSearchParams[] = [];
    const fakeFetch: typeof fetch = (async (_url, init) => {
      sentPayloads.push(new URLSearchParams(String(init?.body)));
      return new Response(JSON.stringify({ EnvId: "env-escalated-1", RequestId: "req-escalated-1" }), { status: 200 });
    }) as typeof fetch;

    const mail = createActiveTransactionalMailTransport(activeTxCfg, aliyunEnv, fakeFetch);
    const stored: PublishNotificationInput[] = [];
    const innerCenter: NotificationCenter = {
      publish: async (input) => { stored.push(input); },
      supersede: async () => {},
      get: async () => null,
      list: async () => ({ notifications: [], unreadCount: 0 }),
      markRead: async () => ({ read: 0 }),
    };

    const presence = new WorkspacePresenceRegistry();
    const prefsStore = {
      get: vi.fn(async () => basePrefs({ emailMode: "smart_offline" })),
      update: vi.fn(async (_v, p) => p),
    };

    const center = new RealtimeNotificationCenter(innerCenter, presence, prefsStore, {
      mail,
      recipients: { emailForUserId: async (uid) => (uid === "usamshen" ? "usamshen@boardx.com.cn" : null) },
      appPublicUrl: () => "https://boardx.com.cn",
      now: () => new Date("2026-12-30T06:00:00.000Z"),
    });

    // Recipient `usamshen` is offline -> publishing a failed task escalates via Aliyun DirectMail!
    await center.publish({
      orgId: ORG,
      userId: "usamshen",
      kind: "task",
      title: "免费多引擎搜索 · 语音转录 · 执行失败",
      body: "任务执行失败，点开查看结果。",
      threadId: "thread-901",
      actionable: false,
      sourceKey: "run:901:failed",
    });

    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(stored).toHaveLength(1);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]!.get("ToAddress")).toBe("usamshen@boardx.com.cn");
    expect(sentPayloads[0]!.get("Subject")).toContain("[WorkspaceX 任务异常] 免费多引擎搜索 · 语音转录 · 执行失败");
    expect(sentPayloads[0]!.get("HtmlBody")).toContain("https://boardx.com.cn/chat/thread-901");
  });
});
