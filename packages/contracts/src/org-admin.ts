/**
 * 契约束 `org-admin` — ③ API 契约（**唯一事实源**）
 *
 * ADR-020：这一份生成四样东西，任何一样都不许手写第二份——
 *   后端 DTO + ValidationPipe · 前端 client 类型 · OpenAPI · 前端 mock。
 *
 * 覆盖 feature：见 `contracts/org-admin/design-signoff.md` frontmatter `covers:`（权威）。
 * 依据：同目录 `usecases.md`（本文件是它逐条的落地）、`domain.md`。
 *
 * ## 本束的两条形状纪律
 *
 * ⚠ **两层正交角色**：组织角色（`identity.OrgRole`：管理员 / 项目负责人 / 顾问 / 合规）
 *   × 项目角色（`identity.ProjectRole`：引导师 / 组长 / 组员 / 观察者）。
 *   **后者只属工作坊**（人类 2026-07-30 裁决，与 `project` 束 U-1 同源）——
 *   本束凡出现项目角色的操作，其对象都是工作坊；研究项目 / 用户洞察走 `project` 束的
 *   `NonWorkshopMemberRole`（操作 `listNonWorkshopMembers` / `addNonWorkshopMember` /
 *   `removeNonWorkshopMember`，#4499 起；此前的缺口档案见 `project.KNOWN_CONTRACT_GAPS.P2`）。
 *
 * ⚠ **管理员不是超级用户，但 `purpose:"audit"` 是「放行 + 留痕」不是 403**。
 *   这条断言方向被 **O-04 反转过一次**：照旧稿写 `expect(403)` 会写出**方向错误的绿灯**——
 *   测试全绿，而实现里那条审计读取路径根本没被实现过，因为没人断言过它应该成功。
 *   ⇒ `recordAdminProjectAccess` 的正例是 **200 + 恰好一条日志 + 该日志对项目负责人可见**；
 *   `ADMIN_NOT_SUPERUSER` 只用于**无项目角色下的常规内容读取**（`purpose:"work"`）。
 *
 * ## 失败码归属（usecases.md 第零节逐字）
 * 权限类**一律复用** phase-00 `identity.PermissionReason`，本束不另立一套；
 * 下方 `_sharedWithIdentity` 是这条纪律的**编译期门控**。
 * 本束新增的只有业务类码。
 */
export * from "./org-admin/schemas";

import { orgMemberOperations } from "./org-admin/org-member-operations";
import { projectSessionOperations } from "./org-admin/project-session-operations";
import { accessQuotaOperations } from "./org-admin/access-quota-operations";

/**
 * Aggregated org-admin contract operations re-exported from cohesive domain sub-modules.
 */
export const operations = {
  ...orgMemberOperations,
  ...projectSessionOperations,
  ...accessQuotaOperations,
} as const;

/**
 * 本束落地时撞到的契约缺口，逐条登记在契约自己身上。
 *
 * ⚠ 这不是 TODO 列表，是**需要人类签核才能补**的东西
 * （`design-signoff.md` 的 `status` 只能由人类改，agent 不许动）。
 */
export const KNOWN_CONTRACT_GAPS = {
  /**
   * **设备与会话整块（UC-1.1 / F03）是「原型确认缺失」。**
   * 30 天有效期、设备指纹、踢下线三项全部出自 `[Backlog]`，登录页与后台各屏
   * 已逐字段抽取、无任何设备/会话入口。`usecases.md` 自己写着
   * 「在补画并裁决前不得当作已确认需求实现」。
   * ⇒ `listDeviceSessions` / `kickDeviceSession` 的形状**是提案不是裁决**。
   */
  OA1: "device/session management (UC-1.1, F03) is 'prototype confirmed missing'; the 30-day validity, device fingerprint and kick-session capabilities all originate from [Backlog] and the two operations here are a proposal, not a ruling",
  /**
   * **「合规负责人」这个角色在四值项目角色枚举里缺位。**
   * `identity.OrgRole` 有 `compliance`（组织角色），`identity.ProjectRole` 只有四值。
   * `files` 束的待删除队列、legal hold 都要求「合规负责人」，本束的 `withdrawParticipantPhone`
   * 同样触及。**它是组织角色还是项目角色，没有出处。**
   * ⇒ 本束把撤回触发的 `pre` 留在 `NO_PROJECT_ROLE` 一档，**不发明第五个项目角色**。
   */
  OA2: "the 'compliance owner' actor required by withdrawal / legal-hold flows has no home: identity.OrgRole has `compliance` but identity.ProjectRole is a closed four-value set; whether it is an org role or a project role is unsourced",
  /**
   * **组织邀请链接的 7 天有效期 —— 2026-07-31 已裁：域常量即单一事实源，现状不动。**
   * （yanbin shen，经会话记录，2026-07-31T14:56:11+08:00）
   * 不并入 `AUTH_POLICY`：那会是第二处策略数值声明点，且 `AUTH_POLICY` 管的是
   * 认证凭据类策略（密码重置），邀请链接是组织管理类策略，语义域不同。
   * 权威落在 `apps/api/src/domain/auth/org-invite.ts` 与 `invite-link.ts` 各自的域常量，
   * 两处常量值须相等（已有断言钉住）。本条目保留在此仅作历史索引，不再是「待裁缺口」。
   */
  OA3: "[裁定] the 7-day org-invite link validity is authoritative as a domain constant in apps/api/src/domain/auth/{org-invite,invite-link}.ts; not merged into AUTH_POLICY (different policy domain: auth-credential vs org-management)",
  /**
   * **`?r=member` 这类展示层可读参数与服务端映射的关系，只在散文里说过。**
   * `usecases.md` 写「权威在服务端的 `linkId → projectRole` 映射」，
   * 但契约里**没有任何东西**能让「前端读了 `?r=` 就当真」这件事变红。
   * ⇒ 需要一条断言：同一 `linkId` 在 `?r=` 被篡改后授予的角色不变。本契约表达不了它。
   */
  OA4: "no contract-level assertion prevents trusting the display-only `?r=` query param; the 'authority is the server-side linkId→projectRole map' rule lives only in prose",
  /**
   * **群发的渠道与模板未定**（uc-1-3 R10 `[待确认]`，与 uc-1-2 的短信服务商同一条）。
   * `broadcastInvites.in.channel` 三取值是**形状上的占位**，不是裁决。
   */
  OA5: "broadcast channel/template is [待确认] (uc-1-3 R10); the three-value channel enum is a placeholder shape, not a ruling",
  /**
   * **两处「原型未画，需补」直接落在本束的响应体上。**
   * ① `renderRoleView.out.roleBanner` 的两层身份条；② `listProjectAccessLog` 的
   * 「谁读过我的项目」视图。两者的字段在这里已经定形，**但没有界面材料支撑**——
   * 签核第 ① 件通过时请一并确认，否则这是「后端契约在画界面时被顺手创造出来」的原样复现。
   */
  OA6: "two response shapes here (roleBanner two-layer identity strip; the project-owner 'who read my project' view) have no UI material — signoff item ① must cover them explicitly",
  /**
   * **`RATE_LIMITED` 的阈值在参与者侧（免注册进场）没有出处。**
   * `AUTH_POLICY.resendCooldownSeconds` / `resendDailyMax` 是**正式账号**侧的策略；
   * `usecases.md` 的 `RequestJoinCode` 明写「阈值见 domain [待定 B]」。
   * ⇒ 本束复用 `AUTH_POLICY` 是**取其默认值**，不是说两条策略已确认相同。
   */
  OA7: "the guest-side (registration-free entry) rate-limit thresholds are [待定 B]; reusing AUTH_POLICY here is taking its default, not a ruling that the two policies are the same",
  /**
   * **`once` 这一档有没有时间上限，没有出处。**
   * `InviteLinkValidity` 三档里，`24h` / `7d` 的时长写在成员名字本身
   * （`domain/auth/invite-link.ts` 直接解析字面量，因此不存在第二份数值），
   * 而 `once` 只说了「按次失效」。原型的有效期三档同样只有这三个选项、无时限说明。
   * ⇒ 实现取「一次性链接不按时间失效」，迁移 0025 有 CHECK 钉住
   *   `validity = 'once' ⇒ expires_at IS NULL`。**这是缺席不是裁定**：
   *   若安全上要求一次性链接也有兜底时限，那是新增一条策略数值，需人裁。
   */
  OA8: "whether a `once` invite link additionally expires by time is unsourced; 24h/7d carry their duration in the enum literal itself, `once` carries none, and the implementation takes 'no time bound' as the absence of a ruling, not as one",
  /**
   * **项目邀请码的长度与形态与 `AUTH_POLICY.inviteCodeLength` 对不上。**
   * `inviteCodeLength: 14` 的出处是 UC-1.5 / O-29 ①，那是**建组织**的邀请码；
   * 而原型上的项目邀请码 `KCK-8F21-EU24` 是 **12 个字母数字**分成 3 组、带连字符。
   * `issueInviteLink` 的注释要求「长度读 AUTH_POLICY.inviteCodeLength，本束不写死」，
   * 实现照办（生成 14 位），连字符仅作展示、不进库、不参与比较。
   * ⇒ **两个数字都有出处，出处不同**，需人裁：要么它们本来就是同一枚码，
   *   要么 `AUTH_POLICY` 需要第二个字段。agent 不在这里替人选边。
   */
  OA9: "the project invite code's length/shape is contradictory: AUTH_POLICY.inviteCodeLength = 14 comes from UC-1.5 (the org-creation code) while the prototype's project code `KCK-8F21-EU24` is 12 alphanumerics in three dashed groups; the implementation follows the contract's 'read AUTH_POLICY.inviteCodeLength' instruction and treats dashes as display-only",
  /**
   * **F11 落地时撞到的三处「契约里没有专属码/字段」，逐条裁定而不是发明新东西。**
   *
   * ① `removeOrgMember` 的 `pre`（`userId ≠ actorId`，不可自移）没有专属错误码——
   *    `err` 只有 `PROJECT_ROLE_INSUFFICIENT` / `VERSION_CHANGED` / `AUTH_SERVICE_UNAVAILABLE`
   *    三个。实现复用 `PROJECT_ROLE_INSUFFICIENT`（「你无权对这个目标执行这个操作」）。
   * ② `removeOrgMember` 与 `mutateTeam` 的 `in` 都**没有版本字段**，但 `err` 都声明了
   *    `VERSION_CHANGED`。实现把它映射到「目标（成员行 / teamId）在并发下已不存在」——
   *    对 `mutateTeam` 的 `rename`/`delete` 是「指向的 teamId 已被并发删除」；
   *    `removeOrgMember` 本身不需要这个映射（不存在即幂等重放，见下一条），
   *    该码在 `removeOrgMember` 上目前**没有可达路径**，是本次实现的诚实缺口。
   * ③ `removeOrgMember.out.pendingTasks` 恒为空数组——phase-01 还没有任务系统，
   *    同 `inviteOrgMember.quotaReserved`（F10）与 `revokeInviteLinks.onsiteSessions`
   *    （F15）的处置：空数组是「没有任务概念可查」这一真话，不是占位。
   *
   * 三条都需要人裁专属码/字段时才能真正关闭；agent 不在这里替人选边。
   */
  OA10: "F11: three 'contract has no dedicated code/field' gaps hit during implementation — (1) removeOrgMember's self-removal precondition reuses PROJECT_ROLE_INSUFFICIENT for lack of a dedicated code; (2) removeOrgMember/mutateTeam declare VERSION_CHANGED but their `in` carries no version token, so the implementation maps 'target vanished under concurrency' to it for mutateTeam's rename/delete and leaves it unreached on removeOrgMember (repeat removal is idempotent replay, not a version conflict); (3) removeOrgMember.out.pendingTasks is always [] because phase-01 has no task system yet, same treatment as inviteOrgMember.quotaReserved (F10) and revokeInviteLinks.onsiteSessions (F15)",
  /**
   * **org-profile-membership delta（#363）落地时撞到的四处裁定，逐条记录。**
   *
   * ① delta §1 草案的 `err` 写的是泛化 `FORBIDDEN`——本束里从未存在过这个字面量。
   *    `listOrgMembers`/`listOrgInvites`/`uploadOrgAvatar`/`updateOrganization` 全部
   *    改用既有码：非成员 `NO_ORG_MEMBERSHIP`（`listTeams` 先例），是成员但权限不够
   *    `PROJECT_ROLE_INSUFFICIENT`（`mutateTeam` 先例）——不新造第二套授权错误语义。
   * ② `uploadOrgAvatar.in` 只有声明的元数据（filename/sizeBytes/sha256/contentType），
   *    **没有字节字段**——zod 只验证 JSON 请求体，图片字节走请求的原始二进制体，
   *    元数据经查询串传入后按同一 schema 校验（controller 侧 `uploadAvatar` 方法有实现
   *    与理由）。这是记录在案的裁定，不是「以后再补」。
   * ③ `listOrgMembers.out` 要求 `joinedAt`/`status`，但 `org_memberships`（0003）当时
   *    没有这两列。迁移新增 `joined_at`（回填为迁移执行时刻，早于本次迁移的真实入会
   *    时间不可考——诚实缺口，不是精确值）；`status` 恒为 `"active"`——这张表目前没有
   *    「停用但保留记录」的概念（`removeOrgMember` 是硬删除该行），`"suspended"` 是
   *    契约里**当前没有任何路径能产生**的保留值，同 `TEMPLATE_SWITCH_FORBIDDEN_AFTER_START`
   *    的处置（T10）。
   * ④ `listOrgInvites.out.expiresAt` 非空，但 `org_invites` 表本身没有过期时间列——
   *    时效活在 `org_invite_tokens.expires_at`。实现取该邀请**最近一枚令牌**的
   *    `expires_at`；一枚令牌都未签发过的邀请（如 `awaiting-review`）取
   *    `created_at + ORG_INVITE_LINK_VALIDITY_MS`（domain/auth/org-invite.ts 的既有
   *    常量，OA3 已裁定为单一事实源）作为估计值，不新造第二份有效期数字。
   */
  /**
   * **shared-invite-links delta 落地时的两处裁定，需人类签核确认。**
   *
   * ① 共享链接建号的 `email_verified_at` 置为激活时刻：邮箱是自填的、点链接不证明
   *    邮箱所有权（与单人路径 O-28⑤ 不同），但邮件通道未接通时未验证账号在登录处
   *    是死路（`EMAIL_NOT_VERIFIED` 无从恢复）。风险边界与替代方案见 delta
   *    contract.md「待人类确认点」。
   * ② `INVITE_ALREADY_MEMBER` 在 `activateViaOrgInviteLink` 上的语义扩展为
   *    「该邮箱已有账号（无论是否本组织成员）」——链接激活只走建新号分支，
   *    已有账号的人该去登录；细分「已注册未入组」需要 existing-account 分支，
   *    已由 #6316 的 guarded acceptOrgInviteLink 补齐。
   */
  OA12: "shared-invite-links: (1) accounts created via a shared link get email_verified_at = activation time even though the self-typed email is unproven — an unverified account is a dead end at login while the mail channel is not connected (see the delta's contract.md for the risk boundary); (2) INVITE_ALREADY_MEMBER on activateViaOrgInviteLink covers 'this email already has an account' whether or not it is a member of this org — the link flow only creates new accounts, authenticated existing-account joining is supported by acceptOrgInviteLink (#6316)",
  /**
   * **member-role-management delta 落地时的一处裁定，需人类签核确认。**
   *
   * `setOrgMemberRole` 允许组织 admin 直接把一名现有成员**提升为 admin**，而邀请路径
   * （`inviteOrgMember` 的 `orgRole = "admin"`）要求另一名管理员批准后才签发（O-28 ⑥）。
   * 两条路径对「多出一名管理员」这件高影响动作的门槛不一致：一个被盗的 admin 账号
   * 可以经本操作把同伙提成 admin，绕过邀请路径的双人复核。
   * 实现**没有**为改角色再造一套待批队列（那是 `org_invites.awaiting-review` 的第二份），
   * 也没有把提升 admin 从本操作里砍掉（那会让「顾问转正为管理员」退回移除再重邀）。
   * 两个方向都是产品裁决：要么给改角色补一条复用 `reviewAdminInvite` 形状的复核，
   * 要么接受「已是 admin 的人可以直接任命 admin」。审计留痕（provenance）两个方向都要有，
   * 已随本操作写入。
   */
  OA13: "member-role-management: setOrgMemberRole lets an org admin promote an existing member to admin directly, while inviteOrgMember's admin path requires a second admin's review (O-28 ⑥) — the two paths gate the same high-impact outcome differently; the implementation neither builds a second review queue nor forbids promotion, and records the provenance event either way; which way to close the gap is a human ruling",
  OA11: "org-profile-membership delta (#363): (1) contract.md's draft used a literal 'FORBIDDEN' that never existed in this bundle's error vocabulary — implemented as NO_ORG_MEMBERSHIP (non-member, listTeams precedent) / PROJECT_ROLE_INSUFFICIENT (member but insufficient role, mutateTeam precedent); (2) uploadOrgAvatar.in carries metadata only, no bytes field — zod validates JSON only, image bytes travel as the request's raw binary body, metadata arrives via query string validated against the same schema; (3) listOrgMembers.out needs joinedAt/status but org_memberships (0003) had neither — migration adds joined_at backfilled to migration-run time (true historical join time is unrecoverable, an honest gap not a precise value), status is always 'active' since this table has no 'deactivated but recorded' concept (removeOrgMember hard-deletes the row) — 'suspended' is a reserved value with no reachable path today, same treatment as TEMPLATE_SWITCH_FORBIDDEN_AFTER_START (T10); (4) listOrgInvites.out.expiresAt is required but org_invites has no expiry column — implementation reads the invite's most recent org_invite_tokens.expires_at, falling back to created_at + ORG_INVITE_LINK_VALIDITY_MS (OA3's already-ruled single source) for invites that never had a token issued",
} as const;
