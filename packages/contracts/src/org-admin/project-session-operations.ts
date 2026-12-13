/**
 * Project participant roster, project invite links, check-in board, live session controls, and phone withdrawal operations.
 */
import { z } from "zod";
import { ProjectRole } from "../identity";
import { AUTH_POLICY } from "../auth";
import {
  ParticipantIdentityChoice,
  InviteLinkValidity,
  InviteLinkKind,
  BroadcastChannel,
  ParticipantRef,
  StagePosition,
} from "./schemas";

export const projectSessionOperations = {
  /* ══ 二、项目邀请链接（UC-1.3）══════════════════════════════ */

  /**
   * `UpsertParticipantRoster` —— 按邮箱/手机号批量邀请
   *
   * ⚠ **部分成功是一等返回形态**（E3）：格式非法 / 重复项逐条标出并允许改正后重提，
   *   **不整批失败，也不静默丢弃**。所以 `out` 三段齐全，`err` 里**没有**「批量失败」的码。
   */
  upsertParticipantRoster: {
    method: "POST",
    path: "/projects/:projectId/participants",
    in: z
      .object({
        projectId: z.string(),
        /** 「邮箱或手机号，逗号分隔」拆开后的数组 */
        recipients: z.array(z.string()),
        identity: ParticipantIdentityChoice,
      })
      .strict(),
    out: z
      .object({
        created: z.array(ParticipantRef),
        /** 按 A2 去重掉的原始值 */
        deduped: z.array(z.string()),
        invalid: z.array(z.object({ value: z.string(), reason: z.string() }).strict()),
      })
      .strict(),
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `IssueInviteLink` —— 签发主链接 / 分组链接 / 邀请码
   *
   * ⚠ 幂等：同 `(projectId, kind, groupId, identity, validity)` 返回**同一条**有效链接，
   *   不每次新签——否则「单条撤销」会被稀释成「撤销其中一条」。
   * ⚠ `token` 恒非空（I-10）；`?r=member` 只是展示层可读参数，
   *   **权威在服务端的 `linkId → projectRole` 映射**。
   * ⚠ **观察者的只读约束落在服务端角色判定上**（identity 束 `authorize`），
   *   **不为链接单做一套过滤**——两处会漂移。
   * ⚠ 邀请码长度读 `AUTH_POLICY.inviteCodeLength`，**本束不写死**。
   */
  issueInviteLink: {
    method: "POST",
    path: "/projects/:projectId/invite-links",
    in: z
      .object({
        projectId: z.string(),
        kind: InviteLinkKind,
        /** `kind: "group"` 时非空 */
        groupId: z.string().nullable(),
        identity: ParticipantIdentityChoice,
        validity: InviteLinkValidity,
        /** Optional delivery of the same bearer link; acceptance still requires organization login. */
        recipientEmail: z.string().trim().email().max(320).optional(),
      })
      .strict(),
    out: z
      .object({
        linkId: z.string(),
        url: z.string(),
        /** ⚠ 恒非空（I-10）。没有令牌的链接不是链接，是一个公开入口 */
        token: z.string().min(1),
        inviteCode: z.string().nullable(),
        qrPayload: z.string().nullable(),
        emailDelivery: z.enum(["sent", "failed"]).optional(),
      })
      .strict(),
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `AcceptProjectInvite` —— **已登录的组织成员**用一条项目邀请链接把自己加进项目
   * （项目中枢 R2，用户直接交办 2026-09-27）。
   *
   * 与 `joinByGroupLink`（免注册 · 手机号名单 · 建访客身份）是两条不同的进场路径：
   * 这里的调用者已经有账号、已经是本组织成员，要的只是「项目是受邀才能进的容器」这一步——
   * 核销令牌（F15 `consume`，一次性 / 撤销 / 过期判定全在那一条 WHERE 里）→ 以链接记录的
   * `projectRole` 落一行 `project_memberships`。两步在同一个用例里，调用方不需要再打
   * `addProjectMember(subject: inviteToken)` 第二枪。
   *
   * ⚠ `orgId` 取自 principal；令牌所属组织与 principal 所在组织不一致 ⇒ `INVITE_NOT_FOUND`
   *   （不泄露别的组织有没有这条链接）。
   * ⚠ 已经是成员 ⇒ **不是错误**：`alreadyMember: true` 幂等返回（重复点同一条链接不弹红条）。
   * ⚠ 项目已归档 ⇒ `FORBIDDEN`（归档冻结在 PG RESTRICTIVE 策略，见 `archiveProject`）。
   */
  acceptProjectInvite: {
    method: "POST",
    path: "/project-invites/accept",
    in: z.object({ token: z.string().min(1) }).strict(),
    out: z
      .object({
        projectId: z.string(),
        projectRole: ProjectRole,
        groupId: z.string().nullable(),
        alreadyMember: z.boolean(),
      })
      .strict(),
    err: [
      "LINK_TOKEN_REQUIRED",
      "INVITE_NOT_FOUND",
      "LINK_REVOKED",
      "LINK_EXPIRED",
      "LINK_ALREADY_USED",
      "NO_ORG_MEMBERSHIP",
      "FORBIDDEN",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `BroadcastInvites` —— 群发
   *
   * 🔴 **不得把部分失败呈现为整批成功**（E4）。`delivered` 与 `failed` **同时**返回，
   *   失败项可单条重试。`PARTIAL_DELIVERY` 在 `err` 里，是为了让「整批成功」在契约上不合法。
   * ⚠ 渠道与模板尚未定（uc-1-3 R10 `[待确认]`）→ `KNOWN_CONTRACT_GAPS.OA5`。
   */
  broadcastInvites: {
    method: "POST",
    path: "/projects/:projectId/invite-links/broadcast",
    in: z
      .object({ projectId: z.string(), participantIds: z.array(z.string()), channel: BroadcastChannel })
      .strict(),
    out: z
      .object({
        delivered: z.array(z.string()),
        failed: z.array(z.object({ id: z.string(), reason: z.string() }).strict()),
      })
      .strict(),
    err: [
      "PARTIAL_DELIVERY",
      "SMS_UNAVAILABLE",
      "MAIL_UNAVAILABLE",
      "RATE_LIMITED",
      "PROJECT_ROLE_INSUFFICIENT",
    ] as const,
  },

  /**
   * `RevokeInviteLink` / `ResetAllInviteLinks` —— **一个操作两个语义**（`linkId` 省略 = 重置全部）
   *
   * ⚠ **撤销作用于令牌，不作用于人**（I-12 ~ I-15）：
   *   · 新访问 ≤5 秒内失效
   *   · **已在场者不被立即踢出**，其 `LiveSession` 保留至 `survivesUntilStageId` 结束
   *   · `[重置全部]` 与逐人移出**立即生效，不等环节结束**（紧急手段）
   * ⚠ `out.onsiteSessions` 是**契约的一部分**：二次确认弹层要显示
   *   「已在场的 N 人不会被踢出，但这 M 条链接的新访问将立即失效」——
   *   没有这个数，那句话就得由前端猜。
   */
  revokeInviteLink: {
    method: "POST",
    path: "/projects/:projectId/invite-links/revoke",
    in: z.object({ projectId: z.string(), linkId: z.string().nullable() }).strict(),
    out: z
      .object({
        revokedLinkIds: z.array(z.string()),
        onsiteSessions: z.number().int().nonnegative(),
        /** null = 无在场会话需要保留到某环节结束 */
        survivesUntilStageId: z.string().nullable(),
      })
      .strict(),
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `GetCheckinBoard` —— 分组与签到
   *
   * ⚠ **管理面与现场面共用同一份数据**，不得实现成两套链接（uc-1-3 R8）。
   * ⚠ 观察者视角下 `roster` **不含任何手机号与令牌明文**（I-16），至多脱敏聚合。
   *   ⇒ `ParticipantRef.masked` 是脱敏值不是原值；这一条靠**投影**保证，不靠前端不渲染。
   * ⚠ 实时通道不可用时降级轮询并**显示「非实时」**——`realtime: false` 就是那个显示位。
   *   不得伪装已同步。
   */
  getCheckinBoard: {
    method: "GET",
    path: "/projects/:projectId/checkin-board",
    in: z.object({ projectId: z.string() }).strict(),
    out: z
      .object({
        groups: z.array(
          z
            .object({
              groupId: z.string(),
              title: z.string(),
              present: z.number().int().nonnegative(),
              total: z.number().int().nonnegative(),
              links: z.array(z.object({ url: z.string(), qrPayload: z.string().nullable() }).strict()),
              roster: z.array(
                z.object({ alias: z.string(), attendance: z.enum(["present", "absent"]) }).strict(),
              ),
            })
            .strict(),
        ),
        overall: z
          .object({ present: z.number().int().nonnegative(), total: z.number().int().nonnegative() })
          .strict(),
        /** false = 已降级为轮询，界面**必须**显示「非实时」 */
        realtime: z.boolean(),
      })
      .strict(),
    err: ["NO_PROJECT_ROLE", "PROJECT_ROLE_INSUFFICIENT", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /* ══ 三、免注册进场（UC-1.2）════════════════════════════════ */

  /**
   * `RequestJoinCode` —— 落地页填手机号取验证码
   *
   * ⚠ 验证码仅用于**证明手机号本人持有**，**不构成账号认证**，
   *   且**不得用于登录正式账号**（正式登录只走 phase-00 auth）。
   * ⚠ 三种链接失效对参与者渲染为**同一句**「找引导师重发」，
   *   不泄露该项目/组是否存在（E1）——三个码在契约上分开，在**呈现上合并**。
   * ⚠ 频率上限阈值见 `AUTH_POLICY`，本束不另立数值。
   */
  requestJoinCode: {
    method: "POST",
    path: "/live/join-code",
    in: z.object({ linkToken: z.string().min(1), phone: z.string().min(1) }).strict(),
    out: z
      .object({
        sent: z.literal(true),
        /** 例：`138 •••• 2049`。⚠ **不回显原值** */
        maskedPhone: z.string(),
        cooldownSec: z.number().int().nonnegative(),
      })
      .strict(),
    err: [
      "LINK_TOKEN_REQUIRED",
      "LINK_REVOKED",
      "LINK_EXPIRED",
      "LINK_ALREADY_USED",
      "RATE_LIMITED",
      "SMS_UNAVAILABLE",
    ] as const,
  },

  /**
   * `JoinByGroupLink` —— 免注册进场（D-01 名单实名 + O-06 令牌）
   *
   * 🔴 **两个条件同时成立才放行**（I-19）：令牌有效 ∧ 手机号在本场名单内。
   *   只验令牌 = 链接一转发全网可进；只验名单 = 令牌成了装饰。
   * ⚠ **不创建账号**（I-18）——验收断言是「账号表行数前后相等」，不是「界面没跳注册」。
   * ⚠ 落地组号恒取**名单条目**的 `groupId`（I-20）；打开别组链接**不报错**，
   *   `redirectedFromLinkGroup = true` 并提示「你在第 2 组」（AC3）。
   * ⚠ 已是组织成员者直接免登，其项目角色仍由链接授予，
   *   **不因组织角色自动升级**（承接「管理员不是超级用户」）。
   * ⚠ 部分成功**禁止**：建身份 + 授项目角色 + 写到场状态在同一事务。
   */
  joinByGroupLink: {
    method: "POST",
    path: "/live/join",
    in: z
      .object({
        linkToken: z.string().min(1),
        phone: z.string().nullable(),
        code: z.string().nullable(),
        /** 已是组织成员时走免登分支，不再要手机号 */
        existingSessionId: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        guestIdentityId: z.string(),
        projectId: z.string(),
        groupId: z.string(),
        projectRole: ProjectRole,
        alias: z.string(),
        stage: StagePosition,
        redirectedFromLinkGroup: z.boolean(),
      })
      .strict(),
    err: [
      "LINK_TOKEN_REQUIRED",
      "LINK_REVOKED",
      "LINK_EXPIRED",
      "LINK_ALREADY_USED",
      "PHONE_NOT_ON_ROSTER",
      "RATE_LIMITED",
      "SMS_UNAVAILABLE",
      "AUTH_SERVICE_UNAVAILABLE",
      "WITHDRAWAL_IN_PROGRESS",
    ] as const,
  },

  /**
   * `ApplyForJoin` —— 名单外访客申请加入
   *
   * ⚠ **批准前该访客不进入任何组、读不到任何内容**（I-21）——
   *   断言是「返回 0 行」而不是「界面上没渲染」。
   */
  applyForJoin: {
    method: "POST",
    path: "/live/join-applications",
    in: z.object({ linkToken: z.string().min(1), phone: z.string().min(1) }).strict(),
    out: z
      .object({ applicationId: z.string(), status: z.enum(["pending", "approved", "rejected"]) })
      .strict(),
    err: ["JOIN_PENDING_APPROVAL", "LINK_TOKEN_REQUIRED", "LINK_REVOKED", "LINK_EXPIRED", "RATE_LIMITED"] as const,
  },

  /** `ReviewJoinApplication` —— 引导师批准或拒绝。批准 = 写入名单并指定组号 */
  reviewJoinApplication: {
    method: "POST",
    path: "/projects/:projectId/join-applications/:applicationId/review",
    in: z
      .object({
        projectId: z.string(),
        applicationId: z.string(),
        decision: z.enum(["approve", "reject"]),
        /** `approve` 时必填 */
        groupId: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({ applicationId: z.string(), status: z.enum(["pending", "approved", "rejected"]) })
      .strict(),
    err: ["PROJECT_ROLE_INSUFFICIENT", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `ResumeLiveSession` —— 掉线 / 换设备
   *
   * ⚠ **不依赖浏览器 Cookie**（I-23）：恢复凭据是「已验证手机号 + 名单条目」。
   *   依赖 Cookie 的实现在换设备时必然失败，而那正是本用例存在的理由。
   * ⚠ 换设备接管后**旧设备会话立即失效并提示**。
   */
  resumeLiveSession: {
    method: "POST",
    path: "/live/resume",
    in: z
      .object({
        linkToken: z.string().min(1),
        phone: z.string().min(1),
        code: z.string().min(1),
        deviceId: z.string().min(1),
      })
      .strict(),
    out: z
      .object({
        guestIdentityId: z.string(),
        groupId: z.string(),
        stage: StagePosition,
        /** 被接管的旧设备；null = 未发生接管 */
        takeoverOf: z.string().nullable(),
      })
      .strict(),
    err: [
      "LINK_TOKEN_REQUIRED",
      "LINK_REVOKED",
      "LINK_EXPIRED",
      "LINK_ALREADY_USED",
      "PHONE_NOT_ON_ROSTER",
      "RATE_LIMITED",
      "SMS_UNAVAILABLE",
      "AUTH_SERVICE_UNAVAILABLE",
      "WITHDRAWAL_IN_PROGRESS",
    ] as const,
  },

  /**
   * `SetMicrophoneState` —— 麦克风开关
   *
   * ⚠ **拒绝或关闭麦克风不阻断进场**（I-25），只关闭本人语音转写；
   *   工作台需**常驻可见**的开关与当前状态。
   *   ⇒ `transcribing` 与 `enabled` 是**两个布尔**：麦克风开着但转写服务挂了是一种真实状态。
   */
  setMicrophoneState: {
    method: "POST",
    path: "/live/microphone",
    in: z.object({ guestIdentityId: z.string(), enabled: z.boolean() }).strict(),
    out: z.object({ enabled: z.boolean(), transcribing: z.boolean() }).strict(),
    err: ["NO_PROJECT_ROLE", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `ArchiveGuestIdentities` —— 项目结束，免注册身份自动归档
   *
   * ⚠ 归档后该身份**不可再进场**，其产出仍按项目留存策略保留并可追溯到名单条目（I-24）。
   *   归档**不是删除**（同 `project.archiveProject` 的取向）。
   */
  archiveGuestIdentities: {
    method: "POST",
    path: "/projects/:projectId/guest-identities/archive",
    in: z.object({ projectId: z.string() }).strict(),
    out: z.object({ archived: z.number().int().nonnegative() }).strict(),
    err: ["VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `WithdrawParticipantPhone` —— 手机号纳入撤回与删除范围（D-01 + D-13/D-15）
   *
   * ⚠ **两个时限一律引用 D-13/D-15 的单一事实源**（`apps/web/lib/withdrawal-flow.ts`，
   *   由 `lint-withdrawal-flow.mjs` 门控），**本束不另立数值**——
   *   撤回链 SLA 已经是本仓五次「同一事实两处声明」中的一次。
   * ⚠ 级联引擎本体属 22-files 与 17-gov，本束只负责**触发与手机号接入**。
   * ⚠ `ackImpact` 必须为 true：界面须先展示影响范围并由本人勾选。
   *   ⇒ 用 `z.literal(true)` 而不是 `z.boolean()`：**false 在契约上就不合法**。
   */
  withdrawParticipantPhone: {
    method: "POST",
    path: "/projects/:projectId/participants/:participantId/withdraw",
    in: z
      .object({
        projectId: z.string(),
        participantId: z.string(),
        requestedBy: z.enum(["data-subject", "facilitator"]),
        ackImpact: z.literal(true),
      })
      .strict(),
    out: z
      .object({
        queuedAt: z.string(),
        /** ⚠ 两个 deadline 的**数值**来自 withdrawal-flow 单源，此处只搬运不定义 */
        logicalRetireDeadline: z.string(),
        physicalDeleteDeadline: z.string(),
        affectedReportSegments: z.array(z.object({ kind: z.string(), id: z.string() }).strict()),
      })
      .strict(),
    err: ["WITHDRAWAL_IN_PROGRESS", "NO_PROJECT_ROLE", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },
} as const;
