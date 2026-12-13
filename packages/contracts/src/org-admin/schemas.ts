/**
 * Shared constants, enums, error codes, policy re-exports, and entity schemas
 * for the org-admin contract.
 */
import { z } from "zod";
import { OrgRole, PermissionReason, ProjectRole } from "../identity";
import { AUTH_POLICY } from "../auth";

/** Canonical landing page and token parameters shared by email and browser invitation links. */
export const INBOX_INVITE_PARAM = "invite";
export const OrgInboxInviteId = z.string().regex(/^oi-[a-f0-9]{24}$/);
export const INVITATION_ACTIVATION_PATH = "/auth/activate";
export const INVITATION_TOKEN_PARAM = "t";
export const INVITATION_SHARED_TOKEN_PARAM = "lt";

/* ─────────────────────────── 枚举 ─────────────────────────── */

/**
 * Invitation lifecycle. awaiting-review is retained for historical records only.
 * New invitations are ordinary members, delivered by email without peer review (#6316).
 *
 * ⚠ 刻意**没有** `accepted`：激活成功后邀请行的终态是 `used`，
 *   而「这个人现在是不是成员」的事实在 `org_members`，不在邀请表。两处会漂移。
 */
export const OrgInviteStatus = z.enum(["pending", "awaiting-review", "revoked", "used", "send-failed"]);

/**
 * 组织共享邀请链接的有效期三档（shared-invite-links delta，人类 2026-08-13 拍板①②）。
 *
 * ⚠ 与 UC-1.3 的 `InviteLinkValidity`（项目链接：24h/7d/once）**不是同一个枚举**：
 *   那套服务工作坊参与者（免注册进场、含一次性档），这套服务**组织成员加入**
 *   （Slack/Discord 式多次使用，没有 once——一次性语义已由单人邀请 token 承担）。
 * ⚠ 默认 7d 由前端表单体现，契约不设 default：default 会让「没传」与「选了 7d」
 *   在服务端不可分辨，而审计恰好要分辨。
 */
export const OrgInviteLinkExpiry = z.enum(["1d", "7d", "30d"]);

/**
 * 共享链接五态。`pending-review` / `active` / `revoked` 是**存储事实**，
 * `expired` / `exhausted` 是**派生事实**（由 `expiresAt` 已过 / `usedCount ≥ maxUses`
 * 现算，不落库——落库就是同一事实两处声明，且「过期」这种随时间自动翻转的状态
 * 根本没有写入时机）。
 *
 * ⚠ `pending-review`（拍板③：O-28⑥ 复核前移到建链环节）：admin 级链接建后、
 *   另一位管理员批准前。这个状态下**令牌不存在**（不是「签了但拦着」）——与单人
 *   邀请 I-3 的落地同构，`org_invite_link_tokens` 里查无此行是它的机械判据。
 */
export const OrgInviteLinkStatus = z.enum(["pending-review", "active", "expired", "revoked", "exhausted"]);

/**
 * F161 —— 用量监控的四个统计窗口（token-quota-and-usage delta）。
 *
 * ⚠ 名字里带 `Stat`（统计窗口）是为了与 `apps/api/src/domain/agent/anomaly-detection.ts`
 *   里已有的 `UsageWindow`（F14 异常检测的限速观察窗，一个完全不同的概念）区分开——
 *   `contract-single-source` 的门控按**名字**判「后端重定义了契约类型」，两个同名不同义
 *   的类型撞在一起时，它红得对：那正是同一个词指两件事的开头。
 *
 * ⚠ 这四个值是**唯一事实源**：`apps/web` 的 tab 上显示的中文标签（最近 5 小时 / 今日 /
 *   本周 / 本月）从这个枚举映射出去，不在前端另立一份窗口列表。此前
 *   `lib/mock/admin-limits.USAGE_WINDOWS` 是中文字面量数组，那份随 F161 接线退役。
 */
export const UsageStatWindow = z.enum(["5h", "today", "week", "month"]);

/**
 * F162 —— 限额规则的三段定义：**谁 × 哪个模型 × 什么窗口**。
 *
 * ⚠ `LimitScopeKind` 五值与前端 `lib/mock/admin-limits.LimitScopeKind`（个人/角色/团队/
 *   Agent/模型）是**同一个集合**，此处为唯一事实源；数据库那侧的 CHECK 由测试从
 *   `pg_constraint` 读回来与本枚举断言相等（同 `agent_run_steps_kind_check` 的既有做法），
 *   杜绝「枚举在三处各写一遍」。
 *
 * ⚠ `LimitAction` 是**触顶之后做什么**，不是「失败」。原型的话逐字：「触顶后不是直接失败，
 *   而是按这里配置的动作降级或排队」。`degrade` 的目标模型必须已通过准入测试（F49），
 *   这条约束在用例层校验——契约只负责让「降级」这个动作存在且带得上目标。
 */
export const LimitScopeKind = z.enum(["member", "role", "team", "agent", "model"]);
export const LimitWindowKind = z.enum(["hour", "day", "week", "month"]);
export const LimitAction = z.enum(["warn", "degrade", "block", "require_approval"]);

/**
 * 参与者身份四选（`upsertParticipantRoster` / `issueInviteLink`）。
 *
 * ⚠ `coFacilitator` 是**展示别名**，落库 `projectRole = "facilitator"`（O-03 / I-17），
 *   **不产生第五种取值**。因此本枚举与 `identity.ProjectRole` **不是同一个东西**：
 *   前者是界面上的四选，后者是入库的四值。合并会让「协同引导师」变成第五个角色。
 */
export const ParticipantIdentityChoice = z.enum(["member", "groupLead", "observer", "coFacilitator"]);

/**
 * Skill 审核人职能（issue #852 delta，skill-reviewer-function-assignment）。
 * ⚠ 取值集合与 `apps/api/src/domain/skill/review-authorization.ts` 的
 *   `ReviewerFunctionValue` 逐字相同——那是运行时判定用的 domain 类型，这是契约边界
 *   的 zod 校验，两处各自的存在理由不同（洋葱分层），但取值不得漂移，改一处必须同改。
 */
export const SkillReviewerFunction = z.enum(["methodology-reviewer", "security-reviewer"]);

/** 邀请链接三种有效期（R10 链接有效期统一表）。⚠ `once` = 一次性令牌 */
export const InviteLinkValidity = z.enum(["24h", "7d", "once"]);

/** 主链接 / 分组链接。分组链接必带 `groupId` */
export const InviteLinkKind = z.enum(["main", "group"]);

/** 群发渠道 */
export const BroadcastChannel = z.enum(["sms", "email", "both"]);

/**
 * 议程环节的四种终止方式（`expireTemporaryAccess`）。
 *
 * ⚠ **四种各一条断言**（I-28）：只测「正常结束」会漏掉跳过 / 合并 / 提前结束三条路径，
 *   而临时提权在那三条上同样必须**立即**失效。
 * ⚠ 与 `project.AgendaSegmentAdvanceAction` **不是同一个枚举**：那边是**动作词**
 *   （`advance` / `closeEarly` / `skip` / `merge`），这边是**终止事实**。
 *   本束是 `StageEventSource` 的**消费者不是定义者**（usecases.md 第六节逐字）。
 */
export const StageTerminationKind = z.enum(["completed", "skipped", "merged", "early-ended"]);

/**
 * 本束的失败面。分两段：
 *   ① 与 phase-00 `identity` 束**同码同义**（`_sharedWithIdentity` 是编译期门控）
 *   ② 本束新增的**业务类**码（`usecases.md` 第零节表格逐条，**这里不许多一条**）
 *
 * ⚠ 每一个成员都在下方某个操作的 `err` 里出现——
 *   一个不会被任何路径抛出的错误码读起来像覆盖，而它什么都没覆盖。
 */
export const OrgAdminError = z.enum([
  /* ── ① identity 束同码同义 ─────────────────────────────────── */
  "NO_ORG_MEMBERSHIP",
  "ORG_SCOPE_DENIED",
  /** ⚠ **正常状态不是异常**（identity I-11）；与「无项目上下文」禁止合并 */
  "NO_PROJECT_ROLE",
  "PROJECT_ROLE_INSUFFICIENT",
  /** ⚠ 只用于 `purpose:"work"` 的越权读；`purpose:"audit"` 是放行 + 留痕（O-04 反转） */
  "ADMIN_NOT_SUPERUSER",
  "PERSONAL_LAYER_CLOSED",
  /** ⚠ 判定服务不可用**一律拒绝，不得降级放行** */
  "AUTH_SERVICE_UNAVAILABLE",

  /* ── ② 本束新增（usecases.md 第零节）────────────────────────── */
  /**
   * 邀请令牌无效 / 过期 / 已使用 / 已撤销。
   * ⚠ **四种情况必须返回逐字节相同的响应**（V10 防枚举），
   *   响应体**不含组织名与任何成员信息**——否则它就是一个组织存在性探测器。
   */
  "INVITE_NOT_FOUND",
  "INVITE_ALREADY_MEMBER",
  /** Valid live invitation, but the authenticated account has a different email. No recipient details are returned. */
  "INVITE_ACCOUNT_MISMATCH",
  /** 并发：两名管理员同时邀同一邮箱，**恰好一条成功**（I-5），第二路收到它 */
  "INVITE_DUPLICATE",
  /** 管理员邀请待另一名管理员批准，**此时链接尚未签发** */
  "INVITE_AWAITING_REVIEW",
  /** 发起人不可自批（I-4） */
  "INVITE_SELF_REVIEW_FORBIDDEN",
  /** ⚠ 响应**必须**含直达 `[调整]` 的入口标识——阻断要伴随可执行的下一步 */
  "QUOTA_EXHAUSTED",
  /**
   * 越权（非 admin）。⚠ issue #2615（组织去掉团队概念）之前，这个码专属团队自助
   * CRUD（`createTeam`/`renameTeam`/`deleteTeam`，与旧 `mutateTeam` 的
   * `PROJECT_ROLE_INSUFFICIENT` 是两个码，用自己的码不复用旧操作的，越权信息不因为
   * 共享同一张表而混同）——团队 CRUD 已随本轮一并移除，这个码继续留着是因为它同时是
   * `getTokenQuotas`/`setMemberTokenQuota` 等 `requireOrgAdmin` 判定失败的既有码
   * （见 `err` 里其余出现处），不是团队 CRUD 专属，删不得。
   */
  "FORBIDDEN",
  /* ── ③ F160 token 配额（design-delta `token-quota-and-usage`，等人类签）────── */
  /**
   * 逐人分配之和将超过组织额度。
   * ⚠ 与 `QUOTA_EXHAUSTED` **不是同一个码**：那一条是 F11 的人数配额用尽
   * （「不能再邀人」），这一条是 token 额度超分配（「这个数分不出来」）。
   * 合并会让界面无法说清是哪种额度出了问题——两种额度在同一屏上并存。
   * ⚠ 响应体必须带 `remainingTokens`（还剩多少可分），同 O-29⑤ 的纪律。
   */
  "QUOTA_OVERALLOCATED",
  /** 组织额度被调到低于已分配之和。不静默截断谁的额度——那是管理员要亲自做的决定。 */
  "BUDGET_BELOW_ALLOCATED",
  /** 给一个不在本组织的 userId 设额度。 */
  "MEMBER_NOT_FOUND",
  /** F162：改/删一条不存在的限额规则。 */
  "LIMIT_RULE_NOT_FOUND",
  /**
   * F162：`action = "degrade"` 却没给降级目标模型。
   * ⚠ 「降级」而不说降到哪，等于运行时静默换模型——I-28 那条「绝不静默换模型」
   *   的反面。所以这不是可选字段的缺省，是一个拒绝。
   */
  "DEGRADE_TARGET_REQUIRED",

  /** O-06：令牌是必需的不是装饰。去掉 `?t=` 直接访问被拒 */
  "LINK_TOKEN_REQUIRED",
  /** ⚠ 三码对**参与者**统一渲染为「找引导师重发」，不泄露项目/组是否存在（E1） */
  "LINK_REVOKED",
  "LINK_EXPIRED",
  "LINK_ALREADY_USED",
  /** ⚠ **不是错误页**，是「门口页」+ `[向引导师申请加入]`（E2） */
  "PHONE_NOT_ON_ROSTER",
  /** 申请加入待批中。⚠ 待批期间读任何本组资源**返回 0 行**（I-21，不是「界面上没渲染」） */
  "JOIN_PENDING_APPROVAL",
  /** ⚠ **不得静默成功**；须给「让引导师直接把我加进来」兜底路径（E5/V9） */
  "SMS_UNAVAILABLE",
  /** 邀请记录标 `send-failed` 并可重试，**不产生可激活链接的假象**（V12） */
  "MAIL_UNAVAILABLE",
  /** ⚠ 阈值**不写死**：`AUTH_POLICY.resendCooldownSeconds` / `resendDailyMax`（O-28 ④） */
  "RATE_LIMITED",
  /** 临时读权已随议程环节失效 */
  "STAGE_GRANT_EXPIRED",
  /** 乐观并发：目标已被他人修改，**不静默覆盖** */
  "VERSION_CHANGED",
  /**
   * 群发部分失败。⚠ **不是错误，是一等返回形态**——
   * `broadcastInvites.out` 同时带 `delivered` 与 `failed`，失败项可单条重试。
   * 它出现在 `err` 里，是为了让「整批成功」这种呈现在契约上就不合法（E4）。
   */
  "PARTIAL_DELIVERY",
  /** 目标处于撤回/待删除队列中。⚠ 撤回中的对象**不得被新引用** */
  "WITHDRAWAL_IN_PROGRESS",

  /* ── ③ org-profile-membership delta（#363 收拢 + 组织资料编辑）──────────── */
  /** `uploadOrgAvatar`：服务端重新算出的实际字节数超限（不信任客户端声明的 `sizeBytes`）。 */
  "FILE_TOO_LARGE",
  /** `uploadOrgAvatar`：magic-byte 嗅探结果与声明的 `contentType` 不一致，或不在白名单内。 */
  "UNSUPPORTED_CONTENT_TYPE",
  /** `updateOrganization`：`avatarArtifactId` 不是这个组织通过 `uploadOrgAvatar` 产出的。 */
  "AVATAR_ARTIFACT_NOT_OWNED",

  /* ── ④ issue #852 delta（skill-reviewer-function-assignment）─────────────── */
  /** `revokeSkillReviewerFunction`：目标人此前从未被指派过职能——与「撤销成功」可区分。 */
  "NOT_ASSIGNED",

  /* ── ⑤ member-role-management delta（两级成员管理：组织级 + 平台级）──────── */
  /**
   * `setOrgMemberRole`：这次改动会把组织里**最后一名** `admin` 降成别的角色。
   * ⚠ 硬拒绝，不是警告——一个没有管理员的组织没有任何人能再改角色、邀人、批复核，
   *   它从此只能靠平台运维救；而平台运维改角色走的也是同一条判定
   *   （`platformMembers.setPlatformMemberOrgRole`），所以这条码在两级都会出现。
   *   先把另一个人提成 admin，再降这一个，是唯一的正确顺序。
   */
  "LAST_ADMIN",
]);

type OrgAdminErrorT = z.infer<typeof OrgAdminError>;
type PermissionReasonT = z.infer<typeof PermissionReason>;

/**
 * **跨束同码同义的编译期门控**（`pnpm --filter @repo/contracts run typecheck` 会红）。
 *
 * 交集类型 `PermissionReasonT & OrgAdminErrorT` 只接受**两个枚举都有**的字面量：
 * 任何一侧改名、拼错、或有人在本束「另起一份名字」，这里立刻不通过类型检查。
 *
 * ⚠ 为什么不直接 import 枚举本身：`identity` 是更内层的束，
 *   直接 import 会让本束的失败面随它变动。这里要的是「同名是刻意的」的**证明**，
 *   不是依赖（同 `auth.ts` 对 `NO_ORG_MEMBERSHIP` 的处理、同 `project.ts`）。
 */
const _sharedWithIdentity = [
  "NO_ORG_MEMBERSHIP",
  "ORG_SCOPE_DENIED",
  "NO_PROJECT_ROLE",
  "PROJECT_ROLE_INSUFFICIENT",
  "ADMIN_NOT_SUPERUSER",
  "PERSONAL_LAYER_CLOSED",
  "AUTH_SERVICE_UNAVAILABLE",
] as const satisfies readonly (PermissionReasonT & OrgAdminErrorT)[];

/**
 * **邀请与验证码的策略数值一律从 `auth.AUTH_POLICY` 读，本束不写死。**
 *
 * `usecases.md` 里出现的「7 天」「60 秒冷却 / 每日 5 次」「≥12 位」「14 位邀请码」
 * 全部已在 phase-00 `AUTH_POLICY` 声明过一次。在这里再写一遍就是第六次
 * 「同一事实声明在两处」，而漂移方向是**有人改了 AUTH_POLICY，本束纹丝不动**。
 *
 * ⚠ 这个 re-export 是**引用不是副本**：改 `AUTH_POLICY` 这里跟着变。
 * ⚠ 唯一一个**没有**出处的数值是「组织邀请链接 7 天有效期」——
 *   `AUTH_POLICY` 里只有 `resetLinkHours: 1`（重置密码），没有邀请链接的天数。
 *   见 `KNOWN_CONTRACT_GAPS.OA3`。
 */
export const ORG_ADMIN_POLICY = AUTH_POLICY;

/**
 * D-15 两级撤回 SLA 的**可计算**形态（F14）。
 *
 * ⚠ 这不是第六次「同一事实两处声明」：唯一的**展示字符串**事实源仍然是
 *   `apps/web/lib/withdrawal-flow.ts` 的 `WITHDRAWAL_SLA_SUMMARY`
 *   （`"≤5 分钟"` / `"≤30 天"`，由 `lint-withdrawal-flow.mjs` 门控它在前端不出现第二份）。
 *   那份是**给人看的**，不能拿来做 `deadline = queuedAt + ?` 的日期运算。
 *   这里是同一条 D-15 裁决换算成毫秒的**唯一**数值形态，后端（`withdraw-participant-phone.ts`）
 *   算两个 deadline 只从这里取，不再手写 `5 * 60_000` / `30 * 86_400_000`。
 * ⚠ 若 D-15 改期，这两处都要跟着改；但改的永远是「同一个数字的两种表达」
 *   （字符串 vs 毫秒），而不是两个可能互相打架的裁决来源。
 */
export const WITHDRAWAL_SLA_MS = {
  /** ≤5 分钟：逻辑失效（关联可识别信息退出检索 + 报告段落标失效的触发）。 */
  logicalRetire: 5 * 60_000,
  /** ≤30 天：物理删除并出回执。 */
  physicalDelete: 30 * 24 * 60 * 60_000,
} as const;

/* ─────────────────────────── 实体 ─────────────────────────── */

/** 一条组织邀请的对外形状。⚠ **不含 token**——token 只在签发响应里出现一次 */
export const OrgInvite = z
  .object({
    inviteId: z.string(),
    orgId: z.string(),
    email: z.string(),
    orgRole: OrgRole,
    teamId: z.string(),
    status: OrgInviteStatus,
    invitedBy: z.string(),
    /** null = 尚未发出（`awaiting-review`）或发送失败 */
    sentAt: z.string().nullable(),
  })
  .strict();

/** 名单条目引用。⚠ 观察者视角下**不含手机号明文**（I-16），由 RLS/投影保证 */
export const ParticipantRef = z
  .object({
    participantId: z.string(),
    /** 脱敏展示值，例如 `138 •••• 2049`。**不是原值** */
    masked: z.string(),
    identity: ParticipantIdentityChoice,
    /** 落库的项目角色。⚠ `coFacilitator` 在这里恒为 `facilitator`（O-03） */
    projectRole: ProjectRole,
    groupId: z.string().nullable(),
  })
  .strict();

/** 现场议程环节的位置。⚠ 结构来自 06-现场协作，本束**只读不定义** */
export const StagePosition = z
  .object({ id: z.string(), index: z.number().int().nonnegative(), total: z.number().int().positive() })
  .strict();

/** 管理员项目读取日志。⚠ 三方（管理员本人 / 项目负责人 / 审计）查到的是**同一条**（I-29） */
export const AdminAccessLogEntry = z
  .object({
    logId: z.string(),
    adminId: z.string(),
    projectId: z.string(),
    objectRef: z.string(),
    readAt: z.string(),
  })
  .strict();

/**
 * **禁止存在的路由**（本束）。
 *
 * ⚠ 这一条是写本文件时**撞出来**的，不是抄来的：
 *   `RemoveOrgMember` 的自然 REST 形状是 `DELETE /organizations/:orgId/members/:userId`，
 *   而 `tests/no-forbidden-routes.test.ts` 已有一条 `^DELETE\s+\/organizations` 的禁令
 *   （UC-0.5 I-2/I-3：个人本地组织不可删、不可退出）。那条禁令是**前缀**匹配，
 *   于是「移除成员」会被它误伤。
 *   ⇒ 本束把移除成员写成 `POST …/remove`。**这不是风格选择**：
 *     把禁令收窄成「只匹配组织本身」会让 `DELETE /organizations/:id/…` 整片重新开放，
 *     而那正是它想守住的东西。用动词路由避开，比放宽禁令便宜。
 */
export const ORG_ADMIN_FORBIDDEN_ROUTES = [
  {
    route: "DELETE /organizations/:orgId",
    why: "UC-0.5 I-2/I-3：个人本地组织恒定存在、不可删除、不可退出、不可转让。已由 no-forbidden-routes.test.ts 守住。",
  },
] as const;
