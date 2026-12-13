/**
 * Organization member invitations, shared invite links, membership management, reviewer functions, and org profile operations.
 */
import { z } from "zod";
import { AssignableOrgRole, OrgRole } from "../identity";
import { AUTH_POLICY, AuthenticatedSession, EmailAddress } from "../auth";
import {
  OrgInboxInviteId,
  OrgInviteStatus,
  OrgInviteLinkExpiry,
  OrgInviteLinkStatus,
  SkillReviewerFunction,
  OrgInvite,
  ORG_ADMIN_FORBIDDEN_ROUTES,
} from "./schemas";

export const orgMemberOperations = {
  /* ══ 一、组织成员邀请与激活（UC-1.6）══════════════════════════ */

  /**
   * `InviteOrgMember` —— 管理员邀请一个人进组织
   *
   * New invitations always record ordinary consultant membership, regardless of a legacy requested role.
   * Success means the mail provider accepted this attempt; acceptance by the invitee remains required.
   * ⚠ 幂等：同 `(orgId, email)` 重复提交返回既有 `inviteId`，**不新建行、不重复扣额度**。
   * ⚠ `email` 是 `auth.EmailAddress`（invite-link-and-reads delta ③）：服务端权威校验，
   *   `a@` 这类垃圾在契约层 400 拒绝、不落库——前端预检只是体验优化，不是防线。
   */
  inviteOrgMember: {
    method: "POST",
    path: "/organizations/:orgId/invites",
    in: z
      .object({ orgId: z.string(), email: EmailAddress, orgRole: AssignableOrgRole.default("consultant"), teamId: z.string() })
      .strict(),
    out: z
      .object({
        inviteId: z.string(),
        status: OrgInviteStatus,
        /** 本次预留的未分配额度条数。⚠ 幂等重放时为 0（不重复扣） */
        quotaReserved: z.number().int().nonnegative(),
        /** ⚠ 恒为 false 当 `status = "awaiting-review"`——双人复核前不签发（I-3） */
        tokenIssued: z.boolean(),
        /** Compatibility field, now null: the activation bearer is delivered only by email. */
        activationToken: z.string().nullable(),
      })
      .strict(),
    err: [
      "PROJECT_ROLE_INSUFFICIENT",
      "INVITE_ALREADY_MEMBER",
      "INVITE_DUPLICATE",
      "QUOTA_EXHAUSTED",
      "MAIL_UNAVAILABLE",
      "VERSION_CHANGED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `ReviewAdminInvite` —— 双人复核（O-28 ⑥）
   *
   * ⚠ **组织内只有一名管理员时该邀请停在待批队列**，提示需平台运营方协助——
   *   **不得因无人复核而退化为单人可批**，否则规则形同虚设。
   *   ⇒ 契约面的表现是：这里**没有**「唯一管理员可自批」的入参分支。
   */
  reviewAdminInvite: {
    method: "POST",
    path: "/organizations/:orgId/invites/:inviteId/review",
    in: z
      .object({
        orgId: z.string(),
        inviteId: z.string(),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().nullable(),
      })
      .strict(),
    out: z.object({
      status: OrgInviteStatus,
      tokenIssued: z.boolean(),
      /**
       * 一次性激活令牌明文（invite-link-and-reads delta，coord-main 2026-08-11 D2 裁决 A：
       * 批准即签发的那一次响应把令牌回传给**批准人**，由他当场转交受邀人——否则批准人
       * 唯一的取链接路径是「重发」，会撞 60 秒冷却的死胡同）。
       *
       * ⚠ 语义与 `inviteOrgMember.out.activationToken` / `resendOrgInvite.out.activationToken`
       *   **完全一致**（同一事实一种写法）：只在签发的这一次响应里出现；`reject` 与幂等
       *   重放（重复 approve，`tokenIssued = false`）时为 null；`listOrgInvites`/`OrgInvite`
       *   实体恒不含它；并发第二个复核者收到 `VERSION_CHANGED`，什么都拿不到。
       */
      activationToken: z.string().nullable(),
    }).strict(),
    err: [
      "INVITE_SELF_REVIEW_FORBIDDEN",
      "PROJECT_ROLE_INSUFFICIENT",
      "INVITE_NOT_FOUND",
      "VERSION_CHANGED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `ResendOrgInvite` —— **重发 = 签发新令牌 + 作废旧令牌**（I-6）
   *
   * ⚠ 它**不是**「把同一条链接再发一次」，所以**不幂等**，
   *   故受 `RATE_LIMITED` 保护（`AUTH_POLICY.resendCooldownSeconds` / `resendDailyMax`）。
   */
  resendOrgInvite: {
    method: "POST",
    path: "/organizations/:orgId/invites/:inviteId/resend",
    in: z.object({ orgId: z.string(), inviteId: z.string() }).strict(),
    out: z.object({
      newTokenIssued: z.boolean(),
      cooldownSec: z.number().int().nonnegative(),
      /** Compatibility field, now null; the fresh bearer is delivered by email. */
      activationToken: z.string().nullable(),
    }).strict(),
    err: [
      "RATE_LIMITED",
      "INVITE_NOT_FOUND",
      "PROJECT_ROLE_INSUFFICIENT",
      "MAIL_UNAVAILABLE",
      "VERSION_CHANGED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /** `RevokeOrgInvite` —— **撤销是幂等的**：重复撤销返回同一 `revoked` 状态 */
  revokeOrgInvite: {
    method: "POST",
    path: "/organizations/:orgId/invites/:inviteId/revoke",
    in: z.object({ orgId: z.string(), inviteId: z.string() }).strict(),
    out: z.object({ status: OrgInviteStatus }).strict(),
    err: ["INVITE_NOT_FOUND", "PROJECT_ROLE_INSUFFICIENT", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `ActivateOrgMember` —— 受邀人点开激活链接
   *
   * 🔴 **本用例最大的越权面**：链接里明文写着组织与角色，客户端可改。
   *   ⇒ 请求里携带的 `orgId` / `orgRole` / `teamId` **一律忽略**，
   *     实际授予恒为**服务端记录值**（I-2），篡改尝试写安全审计。
   *   ⇒ 契约面的落地：`in` 里**根本没有**这三个字段。
   *     「忽略一个字段」是实现纪律（会被忘），「字段不存在」是契约事实。
   *
   * ⚠ 部分成功**禁止**：核销令牌 + 建 `org_member` + 写角色团队 + 初始化配额
   *   必须在**同一事务**内（I-1）。事务失败后 token 仍未核销。
   * ⚠ 幂等重放：同一 token 第二次调用返回 `INVITE_NOT_FOUND`，**不返回「已激活成功」**。
   * ⚠ 口令策略复用 phase-00（`AUTH_POLICY.passwordMinLen` + 弱口令库），**不另写一份**。
   */
  activateOrgMember: {
    method: "POST",
    path: "/org-invites/activate",
    in: z
      .object({
        token: z.string().min(1),
        mode: z.enum(["new-account", "existing-account"]),
        /** 仅 `new-account`。⚠ 口令长度门槛读 `AUTH_POLICY.passwordMinLen`，不在此写死 */
        profile: z.object({ name: z.string().min(1), password: z.string() }).strict().nullable(),
        /** 仅 `existing-account` */
        sessionId: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        userId: z.string(),
        orgId: z.string(),
        orgRole: OrgRole,
        teamId: z.string(),
        sessionId: z.string(),
        /** Bearer delivered only by this successful activation; sessionId alone cannot authenticate. */
        session: AuthenticatedSession,
      })
      .strict(),
    err: ["INVITE_NOT_FOUND", "INVITE_ALREADY_MEMBER", "INVITE_ACCOUNT_MISMATCH", "QUOTA_EXHAUSTED", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /* ══ 一.二、组织共享邀请链接（shared-invite-links delta，人类 2026-08-13 三条拍板）══
   *
   * Slack/Discord 式：一个链接谁点谁能加入，多次使用，直到过期 / 作废 / 用满。
   *
   * ⚠ **操作名带 `Org` 前缀是记录在案的技术判断**：派工单写的 `createInviteLink` /
   *   `revokeInviteLink` 与本束既有的项目链接操作（UC-1.3 `issueInviteLink` /
   *   `revokeInviteLink`）同名冲突——契约束是一个对象字面量，同名键互相覆盖，
   *   `contract-shape` 的 path 唯一门也会红。与 `createTeam` 撞路径门时改动作后缀
   *   是同一类处置（见该操作头注）。
   *
   * ⚠ **令牌语义与单人邀请 token（invite-link-and-reads delta ①）刻意不同**：
   *   单人 token 一次性、核销即死、明文落库短窗口；共享链接 token **多次使用、长期
   *   有效**，所以落库**只存 hash**（sha-256）——DB 泄露不可还原出可用链接。
   *   明文只在签发那一次响应出现（创建非 admin 级 / 复核批准），列表恒不含，
   *   与 #953 的一次性展示纪律同一条。
   *
   * ⚠ **错误码零新增**：失效各因（不存在/过期/已作废/待复核/已用满）统一
   *   `INVITE_NOT_FOUND`（V10 防枚举——长期有效凭据被枚举的价值更高，只紧不松）；
   *   邮箱已有账号或已是成员 → `INVITE_ALREADY_MEMBER`（明确拒绝、不重复建号，
   *   拍板①的查重要求；链接激活只走建新号分支，已有账号的人该去登录）；
   *   席位配额满 → `QUOTA_EXHAUSTED`（拍板①「文案指向配额」——刻意不并入防枚举：
   *   它发生在令牌校验通过之后，持有效令牌者本来就会在成功时知道组织存在）。
   */

  /**
   * `CreateOrgInviteLink` —— 管理员建一条共享邀请链接。
   *
   * New links are immediately active and grant ordinary consultant membership.
   * Historical pending-review links can be replaced; the review endpoint is retired.
   * ⚠ 建链**不占席位配额**：配额闸在加入时（`activateViaOrgInviteLink`），一条上限 50
   *   的链接不等于预定了 50 个座位。
   */
  createOrgInviteLink: {
    method: "POST",
    path: "/organizations/:orgId/invite-links",
    in: z
      .object({
        orgId: z.string(),
        orgRole: OrgRole,
        expiry: OrgInviteLinkExpiry,
        /** null = 无人数上限（拍板②的默认）。 */
        maxUses: z.number().int().positive().nullable(),
      })
      .strict(),
    out: z
      .object({
        linkId: z.string(),
        status: OrgInviteLinkStatus,
        /** 链接令牌明文——只在签发这一次响应出现；`pending-review` 时 null（令牌不存在）。 */
        linkToken: z.string().nullable(),
        /** `pending-review` 时 null：窗口从批准起算。 */
        expiresAt: z.string().nullable(),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `ListOrgInviteLinks` —— 链接列表（仅组织 admin，与 `listOrgInvites` 同一收窄）。
   *
   * ⚠ **恒不含令牌**（明文在库里根本不存在，hash 也不出仓储）；`status` 里的
   *   `expired` / `exhausted` 是服务端按 now 现算的派生态。
   * ⚠ `createdByUserId`：前端判「这条是不是我建的」——待复核行发起人不渲染批准/拒绝
   *   （I-4 自批禁止），照 invite-link-and-reads delta ② 消灭死按钮的先例。
   */
  listOrgInviteLinks: {
    method: "GET",
    path: "/organizations/:orgId/invite-links",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        links: z.array(
          z
            .object({
              linkId: z.string(),
              orgRole: OrgRole,
              status: OrgInviteLinkStatus,
              expiry: OrgInviteLinkExpiry,
              /** null = 待复核（窗口未起算）。 */
              expiresAt: z.string().nullable(),
              /** null = 无上限。 */
              maxUses: z.number().int().positive().nullable(),
              usedCount: z.number().int().nonnegative(),
              /** 建链人展示名（join credentials，兜底裸 id）。 */
              createdBy: z.string(),
              /** 建链人裸 user id——自批按钮抑制的判据（见头注）。 */
              createdByUserId: z.string(),
              createdAt: z.string(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `RevokeOrgInviteLink` —— 手动作废（拍板①「随时可手动作废」）。**幂等**：
   * 重复作废返回同一 `revoked`，不刷新时间戳（同 `revokeOrgInvite` 的处置）。
   * 待复核的链接同样可作废（建链人反悔不需要惊动第二位管理员）。
   */
  revokeOrgInviteLink: {
    method: "POST",
    path: "/organizations/:orgId/invite-links/:linkId/revoke",
    in: z.object({ orgId: z.string(), linkId: z.string() }).strict(),
    out: z.object({ status: OrgInviteLinkStatus }).strict(),
    err: [
      "NO_ORG_MEMBERSHIP",
      "PROJECT_ROLE_INSUFFICIENT",
      "INVITE_NOT_FOUND",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `ReviewOrgInviteLink` —— admin 级链接的双人复核（拍板③，O-28⑥ 适用点扩展）。
   *
   * ⚠ 发起人不可自批（I-4，`INVITE_SELF_REVIEW_FORBIDDEN`）——组织内只有一名管理员时
   *   链接停在待复核，**不得退化为单人可批**（同 `reviewAdminInvite` 的形状：这里
   *   没有「唯一管理员可自批」的入参分支）。
   * ⚠ `approve` 即签发：令牌在批准那一刻才产生，明文只回传给**批准人**这一次
   *   （同 D2 裁决 A 的语义——否则批准人没有任何取链接的路径）。`reject` → `revoked`。
   * ⚠ 已不在待复核态（别人先批/先拒、已作废）→ `VERSION_CHANGED`（`already-decided`
   *   先例），并发第二个复核者什么也拿不到。
   */
  reviewOrgInviteLink: {
    method: "POST",
    path: "/organizations/:orgId/invite-links/:linkId/review",
    in: z
      .object({
        orgId: z.string(),
        linkId: z.string(),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().nullable(),
      })
      .strict(),
    out: z
      .object({
        status: OrgInviteLinkStatus,
        /** 批准签发那一次回传给批准人；reject / 幂等重放为 null。 */
        linkToken: z.string().nullable(),
        expiresAt: z.string().nullable(),
      })
      .strict(),
    err: [
      "INVITE_SELF_REVIEW_FORBIDDEN",
      "NO_ORG_MEMBERSHIP",
      "PROJECT_ROLE_INSUFFICIENT",
      "INVITE_NOT_FOUND",
      "VERSION_CHANGED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `ActivateViaOrgInviteLink` —— 持链接者自助加入（`@Public()`，同 activate 先例：
   * 令牌本身就是这条端点的授权）。
   *
   * ⚠ 与 `activateOrgMember` 的关键差异：**邮箱是自填的**（共享链接不指向任何邮箱），
   *   所以 `in` 里有 `email`（`auth.EmailAddress` 服务端权威校验，delta ③ 先例）。
   *   查重是拍板①的硬要求：已有账号/已是成员 → `INVITE_ALREADY_MEMBER` 明确拒绝，
   *   **不重复建号**（`credentials` 行数不变是它的机械判据）。
   * ⚠ 部分成功禁止：校验令牌 + 判上限 + 判配额 + 建号 + 建成员 + `usedCount` 原子 +1
   *   在**同一事务**（I-1 同款）；任何一步失败 ⇒ 全回滚 ⇒ 计数与配额都不变。
   * ⚠ 授予角色恒为**链接行的服务端记录值**（I-2 同款）；`in` 里没有 orgId/orgRole，
   *   字段不存在是契约事实。
   * ⚠ `teamId` 恒为 `""`：共享链接不预分团队（建链表单没有团队选项——分团队是
   *   加入后的管理动作，不是链接属性；一条链接绑定一个团队会让它在团队重组后
   *   变成一枚指向已删除团队的凭据）。
   */
  /** Authenticated existing accounts explicitly accept; identity comes only from the guard. */
  acceptOrgInvite: {
    method: "POST", path: "/org-invites/accept",
    in: z.union([
      z.object({ token: z.string().min(1) }).strict(),
      z.object({ inboxInviteId: OrgInboxInviteId }).strict(),
    ]),
    out: z.object({ userId: z.string(), orgId: z.string(), orgRole: OrgRole, teamId: z.string(),
      sessionId: z.string(), session: AuthenticatedSession }).strict(),
    err: ["INVITE_NOT_FOUND", "INVITE_ALREADY_MEMBER", "INVITE_ACCOUNT_MISMATCH", "QUOTA_EXHAUSTED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },
  acceptOrgInviteLink: {
    method: "POST", path: "/org-invites/accept-via-link",
    in: z.object({ token: z.string().min(1) }).strict(),
    out: z.object({ userId: z.string(), orgId: z.string(), orgRole: OrgRole, teamId: z.string(),
      sessionId: z.string(), session: AuthenticatedSession }).strict(),
    err: ["INVITE_NOT_FOUND", "INVITE_ALREADY_MEMBER", "QUOTA_EXHAUSTED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  activateViaOrgInviteLink: {
    method: "POST",
    path: "/org-invites/activate-via-link",
    in: z
      .object({
        token: z.string().min(1),
        email: EmailAddress,
        profile: z.object({ name: z.string().min(1), password: z.string() }).strict(),
      })
      .strict(),
    out: z
      .object({
        userId: z.string(),
        orgId: z.string(),
        orgRole: OrgRole,
        teamId: z.string(),
        sessionId: z.string(),
        /** Bearer delivered only by this successful activation; sessionId alone cannot authenticate. */
        session: AuthenticatedSession,
      })
      .strict(),
    err: [
      "INVITE_NOT_FOUND",
      "INVITE_ALREADY_MEMBER",
      "QUOTA_EXHAUSTED",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /**
   * `RemoveOrgMember` —— 移除组织成员（O-29 ②）
   *
   * ⚠ **与 UC-17.2 的授权撤回结果相反，不得共用代码路径**：
   *   这里是「停用访问」，那里是「删除数据」。
   * ⚠ **停用访问 ≠ 删除产出**（I-8）：历史产出保留并归属组织、**署名保留**，
   *   界面显示「已离职」标记而非匿名化——匿名化会让历史决策失去可问责性。
   * ⚠ 路由是 `POST …/remove` 不是 `DELETE`：见 `ORG_ADMIN_FORBIDDEN_ROUTES` 的长注。
   * ⚠ `out.pendingTasks` 是**契约的一部分**：确认弹窗要显示「他还负责着哪些未完成任务」。
   */
  removeOrgMember: {
    method: "POST",
    path: "/organizations/:orgId/members/:userId/remove",
    in: z.object({ orgId: z.string(), userId: z.string() }).strict(),
    out: z
      .object({
        revokedSessions: z.number().int().nonnegative(),
        revokedInvites: z.number().int().nonnegative(),
        quotaReleased: z.number().int().nonnegative(),
        pendingTasks: z.array(z.object({ kind: z.string(), id: z.string(), label: z.string() }).strict()),
      })
      .strict(),
    err: ["PROJECT_ROLE_INSUFFICIENT", "VERSION_CHANGED", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `setOrgMemberRole` —— 组织管理员给一名**现有成员**改组织角色（member-role-management delta）。
   *
   * ## 这条为什么此前不存在
   * 成员的组织角色只在两处被写：邀请激活（`activateOrgMember`，入场即带）与建组织
   * （创建者恒为 admin）。入场之后要换角色，此前只有「移除再重邀」一条路——那会吊销他
   * 全部会话、作废邀请、丢掉 `joined_at`，对「顾问升项目负责人」这种日常动作是杀鸡用牛刀。
   *
   * ## 形状纪律
   * ⚠ **只改 `org_role` 一列**，不碰团队归属、不碰项目角色（两层正交，见文件头）——
   *   组织级团队 CRUD 已随 issue #2615 移除（人类裁决：团队是项目里的概念），
   *   `org_memberships.team_id` 列本身未删（数据库不动），但本束已没有写它的契约操作；
   *   改项目角色走 `project` 束。
   * ⚠ 路由是 `PATCH …/members/:userId/role`，动词明确；不是 `PATCH …/members/:userId`
   *   ——那会读作「成员行的通用补丁」，下一个人会往里塞 `teamId`，两件事又混成一件。
   * ⚠ `previousOrgRole` 回传：界面 toast 要说「顾问 → 项目负责人」，审计也要有前值。
   *   改成同一个角色不是错误——幂等重放返回 `previousOrgRole === orgRole`。
   * 管理员只能修改其他成员的角色。尝试修改自己的角色会得到 `PROJECT_ROLE_INSUFFICIENT`。
   * ⚠ 提升为 `admin` **不走**邀请路径那套双人复核（O-28 ⑥）——这是一处记录在案的裁定
   *   缺口，见 `KNOWN_CONTRACT_GAPS.OA13`，需要人类签核确认，而不是 agent 在这里替人选边。
   *
   * 失败面：非成员 `NO_ORG_MEMBERSHIP`；是成员但不是 admin `PROJECT_ROLE_INSUFFICIENT`
   * （`removeOrgMember` 的既有码，同一条授权面）；目标不在本组织 `MEMBER_NOT_FOUND`
   * （F160 `setMemberTokenQuota` 的既有码，同一语义）；降掉最后一名 admin `LAST_ADMIN`。
   */
  setOrgMemberRole: {
    method: "PATCH",
    path: "/organizations/:orgId/members/:userId/role",
    in: z.object({ orgId: z.string(), userId: z.string(), orgRole: AssignableOrgRole }).strict(),
    out: z
      .object({
        userId: z.string(),
        orgRole: OrgRole,
        previousOrgRole: OrgRole,
      })
      .strict(),
    err: [
      "NO_ORG_MEMBERSHIP",
      "PROJECT_ROLE_INSUFFICIENT",
      "MEMBER_NOT_FOUND",
      "LAST_ADMIN",
      "AUTH_SERVICE_UNAVAILABLE",
    ] as const,
  },

  /* ══ 一.六、Skill 审核人职能指派（issue #852 delta，skill-reviewer-function-assignment）══
   *
   * `skills/domain.md` 早已把 `ReviewerFunction`（`methodology-reviewer` /
   * `security-reviewer`）定义为「组织管理员指派、组织级职能授权」，但从未有过一条能
   * 到达 `skill_reviewer_functions` 表的写路径——`functionOf()` 在任何新组织里恒
   * 返回 null，skill 永远批不到「已启用」。三条操作放进本束是「跟着 `/admin/members`
   * 已建成的真实归属走」，见 delta `contract.md` §0。
   *
   * ⚠ 取值集合与 `apps/api/src/domain/skill/review-authorization.ts` 的
   *   `ReviewerFunctionValue` 逐字相同，本文件不重新定义第二份——`SkillReviewerFunction`
   *   是这份枚举在契约层的唯一声明。
   */

  /**
   * `assignSkillReviewerFunction` —— upsert 覆盖式指派。
   * ⚠ `assignedBy`/`assignedAt` **不进请求体**，服务端从认证 principal 与当前时间派生——
   *   同 `reviewSkillVersion` 的既有纪律（三个「谁」全部来自服务端事实）。
   * ⚠ PK 是 `(org_id, principal_id)`：改指派是同一行的更新，不是先撤销再指派。
   */
  assignSkillReviewerFunction: {
    method: "POST",
    path: "/organizations/:orgId/members/:userId/skill-reviewer-function",
    in: z
      .object({ orgId: z.string(), userId: z.string(), reviewerFunction: SkillReviewerFunction })
      .strict(),
    out: z
      .object({
        userId: z.string(),
        reviewerFunction: SkillReviewerFunction,
        assignedBy: z.string(),
        assignedAt: z.string(),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "MEMBER_NOT_FOUND"] as const,
  },

  /**
   * `revokeSkillReviewerFunction` —— 撤销一名成员的审核人职能（回到「无职能」）。
   * `NOT_ASSIGNED`：对一个从未被指派过的人调用，与「撤销成功」在数据上可区分。
   */
  revokeSkillReviewerFunction: {
    method: "POST",
    path: "/organizations/:orgId/members/:userId/skill-reviewer-function/revoke",
    in: z.object({ orgId: z.string(), userId: z.string() }).strict(),
    out: z.object({ userId: z.string(), revoked: z.literal(true) }).strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "MEMBER_NOT_FOUND", "NOT_ASSIGNED"] as const,
  },

  /**
   * `listSkillReviewerFunctions` —— 组织内全部审核人职能指派，**仅 admin 可读**
   * （同 `anotherMethodologyReviewerExists` 的既有纪律：「谁能审我」不是给提交人看的信息）。
   */
  listSkillReviewerFunctions: {
    method: "GET",
    path: "/organizations/:orgId/skill-reviewer-functions",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        assignments: z.array(
          z
            .object({
              userId: z.string(),
              reviewerFunction: SkillReviewerFunction,
              assignedBy: z.string(),
              assignedAt: z.string(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT"] as const,
  },

  /* ══ 一.五、组织资料 + 成员/邀请列表读（#363 delta，org-profile-membership）════ */

  /**
   * `listOrgMembers` —— 成员列表只读（delta §2：任何组织成员可读，不限 admin）。
   *
   * ⚠ delta §4① 的裁决落在这里：与 `listTeams` 同一处置——「看到组织里有谁」不是
   *   敏感操作，比它更敏感的操作（改角色、移除成员）本来就已经有 admin 限制。
   * ⚠ `err` 用 `NO_ORG_MEMBERSHIP`（非成员）而不是 delta 草案里写的泛化 `FORBIDDEN`——
   *   本束目前没有字面量 `FORBIDDEN` 这个码，`NO_ORG_MEMBERSHIP` 是同语义的既有码
   *   （`listTeams.err` 的先例）；见文件头「同一事实不得声明在两处」。
   */
  listOrgMembers: {
    method: "GET",
    path: "/organizations/:orgId/members",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        members: z.array(
          z
            .object({
              userId: z.string(),
              displayName: z.string(),
              email: z.string(),
              orgRole: OrgRole,
              teamId: z.string().nullable(),
              joinedAt: z.string(),
              status: z.enum(["active", "suspended"]),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `listOrgInvites` —— 邀请列表只读（delta §2：**仅组织 admin**，与成员列表权限不同）。
   *
   * ⚠ delta §4① 逐字：「未接受的邀请邮箱是否该让所有成员看到」——裁决收紧为仅
   *   admin，与 `listOrgMembers` **不共用同一条授权判定**（用例层各自判一次）。
   * ⚠ `err` 同上一条的映射理由：`PROJECT_ROLE_INSUFFICIENT` 是「是成员但不是 admin」
   *   的既有码（`mutateTeam.err` 的先例），`NO_ORG_MEMBERSHIP` 是「根本不是成员」。
   */
  listOrgInvites: {
    method: "GET",
    path: "/organizations/:orgId/invites",
    in: z.object({ orgId: z.string() }).strict(),
    out: z
      .object({
        invites: z.array(
          z
            .object({
              inviteId: z.string(),
              email: z.string(),
              status: OrgInviteStatus,
              /** 邀请人的展示名（经 `credentials.display_name` join，兜底裸 id）。 */
              invitedBy: z.string(),
              /**
               * 邀请人的裸 user id（invite-link-and-reads delta ②，coord-main 裁决）：
               * 前端用它判断「当前用户是不是发起人」——是则**不渲染**批准/拒绝按钮
               * （I-4 发起人不可自批），改显示「等待另一位管理员复核」，消灭那颗点了
               * 必 403 的死按钮。`invitedBy` 是给人看的展示名，做不了这个判定
               * （展示名可重名、可改），所以是新字段而不是改旧字段的语义。
               */
              invitedByUserId: z.string(),
              expiresAt: z.string(),
            })
            .strict(),
        ),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "AUTH_SERVICE_UNAVAILABLE"] as const,
  },

  /**
   * `uploadOrgAvatar` —— 组织头像上传的**第一步**（delta §1 ⚠②：同 `uploadOwnAvatar` 的
   * 纪律——对象存储 + PG 元数据，服务端重新做 magic-byte 嗅探，不信任客户端声明的
   * `contentType`/`sizeBytes`）。仅落对象存储与一张归属登记表，**不写 `organizations`
   * 行本身**——真正生效要靠第二步 `updateOrganization` 带着这里返回的
   * `orgAvatarArtifactId` 提交（与 `identity.updateOwnProfile` 的两步形状一致）。
   *
   * ⚠ 契约的 `in` 只有声明的元数据，**没有字节字段**——zod 只能验证 JSON 请求体，
   *   图片字节走请求的原始二进制体（`Content-Type` = 声明的 `contentType`），
   *   元数据经查询串传入后按本 schema 校验。这是一处记录在案的裁定（同
   *   `KNOWN_CONTRACT_GAPS` 的既有先例，如 F04 对 `saveDraft` 的处理），不是绕过——
   *   controller 侧的实现与理由见 `apps/api/src/interface/controllers/
   *   org-admin-management.controller.ts` 的 `uploadAvatar` 方法。
   */
  uploadOrgAvatar: {
    method: "POST",
    path: "/organizations/:orgId/avatar",
    in: z
      .object({
        orgId: z.string(),
        filename: z.string().min(1),
        sizeBytes: z
          .number()
          .int()
          .positive()
          .max(5 * 1024 * 1024),
        sha256: z.string(),
        contentType: z.enum(["image/png", "image/jpeg", "image/webp"]),
      })
      .strict(),
    out: z.object({ orgAvatarArtifactId: z.string(), avatarUrl: z.string() }).strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "FILE_TOO_LARGE", "UNSUPPORTED_CONTENT_TYPE"] as const,
  },

  /**
   * `updateOrganization` —— 组织资料编辑（名称/简介/头像提交），**仅组织 admin**
   * （delta §2，与 team-crud 先例一致）。
   *
   * ⚠ 简介**纯文本**（delta §4②裁决），前端不做 markdown 渲染，服务端也不做任何
   *   HTML/markdown 转换——存什么就是什么，长度上限 500 由 schema 断言。
   */
  updateOrganization: {
    method: "PATCH",
    path: "/organizations/:orgId",
    in: z
      .object({
        orgId: z.string(),
        name: z.string().min(1).optional(),
        description: z.string().max(500).optional(),
        avatarArtifactId: z.string().nullable().optional(),
      })
      .strict(),
    out: z
      .object({
        name: z.string(),
        description: z.string().nullable(),
        avatarUrl: z.string().nullable(),
      })
      .strict(),
    err: ["NO_ORG_MEMBERSHIP", "PROJECT_ROLE_INSUFFICIENT", "AVATAR_ARTIFACT_NOT_OWNED"] as const,
  },
} as const;
