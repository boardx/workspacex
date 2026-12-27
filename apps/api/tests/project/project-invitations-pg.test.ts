// @global-scope-fixture table:credentials: cleanGlobal in beforeEach and afterAll removes @pinv.test accounts and the email-less WECHAT_ONLY user by exact id.
/**
 * 通用项目邀请（#4787）—— `PgProjectInvitationRepository` 对真实 PostgreSQL 的断言
 * （装配同 `non-workshop-members-pg.test.ts`）。用例层的编排见 `project-invitations.test.ts`。
 *
 * 清理：`credentials` / `mail_outbox` / `email_verification_challenges` 没有 org_id 列，删 org 带不走；
 *   `cleanGlobal` 按邮箱后缀 `@pinv.test` 清理，无邮箱的微信账号按 WECHAT_ONLY 精确删除。
 *
 * 钉住：
 *   · 令牌只存哈希（库里没有明文）；重发 = 轮换令牌，旧令牌当场与「从未存在」不可分辨；
 *   · 邮箱邀请一次性 / 绑定邮箱；链接邀请可重复使用、至多一条在世链接（重置取代旧的）；
 *   · 接受：已登录老用户（在别的组织）⇒ 以 consultant 入项目所在组织 + 项目 collaborator；已在项目里的 owner 不被降级；
 *     邮箱不符拒绝；同一用户重复接受幂等；
 *   · 激活（匿名新用户）：邮箱邀请 ⇒ 账号已验证、邮箱取自邀请；链接邀请 ⇒ 账号未验证 + 验证邮件入队；
 *     邮箱已注册 ⇒ login-required 且整个事务回滚（不留半个账号）；
 *   · 座位配额：满了拒绝且回滚（邀请仍有效、不留账号）；归档项目拒绝；
 *   · 限频：每条最多 5 次、60 秒冷却；每日上限；跨租户读 / 撤销读成零行。
 */
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { orgAdmin, project } from "@repo/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { TransactionalMailError } from "../../src/application/notifications/transactional-mail-ports";
import {
  activateProjectInvitation,
  acceptProjectInvitation,
  previewProjectInvitation,
} from "../../src/application/project/accept-project-invitation";
import {
  createProjectInvitations,
  inviteAidtOrgMembers,
  issueProjectInviteLink,
  listProjectInvitations,
  resendProjectInvitation,
  revokeProjectInvitation,
  type ManageProjectInvitationsDeps,
} from "../../src/application/project/manage-project-invitations";
import { toOrgId } from "../../src/domain/org-id";
import { LIMITS, RESEND_COOLDOWN_MS, hashInvitationToken } from "../../src/domain/project/project-invitation";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { sessionBoundDatabase } from "../../src/infrastructure/db/session-bound-database";
import { PgOrgProfileRepository } from "../../src/infrastructure/auth/pg-org-profile-repository";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { CountingDecisionIdFactory } from "../../src/infrastructure/identity/in-memory-session-store";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { PgNonWorkshopMemberRepository } from "../../src/infrastructure/project/pg-non-workshop-member-repository";
import { PgProjectInvitationRepository } from "../../src/infrastructure/project/pg-project-invitation-repository";
import { PgProjectListRepository } from "../../src/infrastructure/project/pg-project-list-repository";
import { listNonWorkshopMembers } from "../../src/application/project/list-non-workshop-member";
import { listProjects } from "../../src/application/project/list-projects";
import { FakeProvenanceWriter } from "../support/role-view-fakes";
import { addCredential, addOrgMember, addProjectMember, asApp, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";

const HOOK_TIMEOUT_MS = 120_000;
const ORG = "org-pinv";
const OTHER = "org-pinv-other";
const ORG_ID = toOrgId(ORG);
const OTHER_ID = toOrgId(OTHER);
const PROJECT = `${ORG}-p1`;
const PROJECT_2 = `${ORG}-p2`;
const OTHER_PROJECT = `${OTHER}-p1`;
const OWNER = "u-pinv-owner";
const EXISTING = "u-pinv-existing"; // 只在另一个组织里的老用户
const STRANGER = "u-pinv-stranger"; // 有账号、哪个组织都不在
const WECHAT_ONLY = "u-pinv-wechat-only";
const WECHAT_BOUND = "u-pinv-wechat-bound";
const EMAIL_ONLY = "u-pinv-email";
const STRONG = "a-very-Strong-pass-2026!";

let db: PgDatabase;
let repo: PgProjectInvitationRepository;
let mailSent: { to: string; subject: string; text: string }[];
let mailFail: Error | null;
let nowMs: number;
let counter: number;
let deps: ManageProjectInvitationsDeps;
let provenance: FakeProvenanceWriter;
const now = () => new Date(nowMs);

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  db = new PgDatabase(appConfig());
  repo = new PgProjectInvitationRepository(db);
}, HOOK_TIMEOUT_MS);

async function cleanGlobal(): Promise<void> {
  await asOwner(async (c) => {
    await c.query("DELETE FROM mail_outbox WHERE recipient LIKE '%@pinv.test'");
    await c.query("DELETE FROM email_verification_challenges WHERE user_id IN (SELECT user_id FROM credentials WHERE email LIKE '%@pinv.test')");
    await c.query("DELETE FROM credentials WHERE email LIKE '%@pinv.test' OR user_id = $1", [WECHAT_ONLY]);
  });
}

afterAll(async () => {
  await resetOrgs(ORG, OTHER);
  await cleanGlobal();
  await db?.close();
}, HOOK_TIMEOUT_MS);

beforeEach(async () => {
  await resetOrgs(ORG, OTHER);
  await cleanGlobal();
  await seedOrg({ orgId: ORG, projectId: PROJECT, projectKind: "general", groupNames: [], seatQuota: 50 });
  await asApp(ORG, async (c) => {
    await c.query("INSERT INTO projects (id, org_id, name, kind) VALUES ($1, $2, '第二个项目', 'general')", [PROJECT_2, ORG]);
    await c.query("INSERT INTO general_projects (id, org_id) VALUES ($1, $2)", [PROJECT_2, ORG]);
    await c.query("UPDATE projects SET name = '北极星项目' WHERE id = $1", [PROJECT]);
    await c.query("INSERT INTO general_project_members (user_id, project_id, org_id, role) VALUES ($1, $2, $3, 'owner')", [OWNER, PROJECT, ORG]);
  });
  await seedOrg({ orgId: OTHER, projectId: OTHER_PROJECT, projectKind: "general", groupNames: [], seatQuota: 50 });
  await addOrgMember(ORG, OWNER, "consultant", null);
  await addOrgMember(OTHER, EXISTING, "admin", null);
  await addCredential(OWNER, `${OWNER}@pinv.test`, "负责人甲");
  await addCredential(EXISTING, "existing@pinv.test", "老用户");
  await addCredential(STRANGER, "stranger@pinv.test", "路人");

  mailSent = [];
  mailFail = null;
  nowMs = Date.parse("2026-10-01T00:00:00Z");
  counter = 0;
  provenance = new FakeProvenanceWriter();
  deps = {
    identity: new PgIdentityRepository(db),
    ids: new CountingDecisionIdFactory(),
    members: new PgNonWorkshopMemberRepository(db),
    invitations: repo,
    mail: {
      async send(m) {
        if (mailFail !== null) throw mailFail;
        mailSent.push(m);
        return {};
      },
    },
    appPublicUrl: () => "https://app.test",
    now,
    newToken: () => `pinv-tok-${++counter}`,
  };
}, HOOK_TIMEOUT_MS);

const owner = (projectId = PROJECT) => ({ actorId: OWNER, orgId: ORG_ID, projectId });
const tokenOf = (n: number) => `pinv-tok-${n}`;
/** 最近一封邮件里的令牌（重发会多次取号，包括被限频拒绝的那几次，所以不按序号猜）。 */
const lastMailedToken = () => decodeURIComponent(/invite=([^\s]+)/.exec(mailSent[mailSent.length - 1]!.text)![1]!);
const lookup = (token: string, viewer: string | null = null) => repo.lookup(hashInvitationToken(token), now(), viewer);

async function rows<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return asOwner(async (c) => (await c.query<T>(sql, params)).rows);
}

const activateDeps = () => ({
  invitations: repo,
  hasher: { hash: async (p: string) => `$2b$12$${"b".repeat(40)}${p.length}`, verify: async () => true, verifyDummy: async () => false as const },
  sessions: { issue: async () => "bearer-pinv" } as never,
  tokens: { sessionId: () => "sess-pinv", opaqueToken: () => "o" },
  verificationTokens: {
    newChallengeId: () => `ch-pinv-${++counter}`,
    tokenForChallenge: (c: string) => `vt-${c}`,
    digest: (t: string) => createHash("sha256").update(t).digest("hex"), // 库里 CHECK 要求 64 位十六进制
    pendingProofForChallenge: (c: string) => c,
    challengeIdFromPendingProof: (p: string) => p,
  },
  provenance,
  now,
});

describe("inviteAidtOrgMembers（真实 PG）", () => {
  beforeEach(async () => {
    await asApp(ORG, c => c.query("INSERT INTO project_tags(project_id, org_id, tag) VALUES ($1,$2,$3)",
      [PROJECT, ORG, project.PROJECT_CREATION_PROFILE_TAGS.aidt]));
    await addCredential(WECHAT_BOUND, "bound@pinv.test", "已绑邮箱");
    await addCredential(EMAIL_ONLY, "mail@pinv.test", "邮箱成员");
    await asOwner(async c => {
      await c.query("INSERT INTO credentials(user_id, wechat_unionid, display_name) VALUES ($1,'wx-pinv-only','微信成员')", [WECHAT_ONLY]);
      await c.query("UPDATE credentials SET wechat_unionid = 'wx-pinv-' || user_id WHERE user_id = ANY($1::text[])",
        [[WECHAT_BOUND, EXISTING, OWNER]]);
    });
    for (const userId of [WECHAT_ONLY, WECHAT_BOUND, EMAIL_ONLY]) await addOrgMember(ORG, userId, "consultant", null);
  });

  const invite = (...userIds: string[]) => inviteAidtOrgMembers(deps, { ...owner(), userIds });
  const roster = () => rows("SELECT user_id, role, aidt_admin FROM general_project_members WHERE project_id=$1 AND org_id=$2 ORDER BY user_id", [PROJECT, ORG]);
  const notices = () => rows<{ org_id: string; user_id: string; kind: string; title: string; body: string; actionable: boolean }>(
    "SELECT org_id, user_id, kind, title, body, actionable FROM user_notifications WHERE user_id = ANY($1::text[]) ORDER BY user_id",
    [[WECHAT_ONLY, WECHAT_BOUND, EMAIL_ONLY, OWNER, EXISTING, STRANGER]]);
  const membershipEvents = () => rows(
    "SELECT actor_id, target_id FROM provenance_events WHERE org_id=$1 AND type='role-changed' AND target_kind='membership' ORDER BY target_id", [ORG]);
  const ownerRow = { user_id: OWNER, role: "owner", aidt_admin: false };
  const collaborator = (user_id: string) => ({ user_id, role: "collaborator", aidt_admin: false });

  it("混合邀请的所有账号立即成为普通成员并各收到一条站内信，不创建邮件邀请", async () => {
    const members = await new PgOrgProfileRepository(db, new FsObjectStore(tmpdir())).listMembers(ORG_ID);
    expect(orgAdmin.operations.listOrgMembers.out.parse({ members }).members).toContainEqual(
      expect.objectContaining({ userId: WECHAT_ONLY, email: "", status: "active" }),
    );
    const send = vi.spyOn(deps.mail, "send");
    const result = await invite(WECHAT_ONLY, EMAIL_ONLY, WECHAT_BOUND, OWNER, EXISTING, STRANGER, "u-pinv-missing");
    expect(result.invitations).toHaveLength(7);
    expect(result.invitations).toEqual(expect.arrayContaining([
      { userId: WECHAT_ONLY, outcome: "joined" }, { userId: WECHAT_BOUND, outcome: "joined" },
      { userId: EMAIL_ONLY, outcome: "joined" }, { userId: OWNER, outcome: "already_member" },
      { userId: EXISTING, outcome: "unavailable" }, { userId: STRANGER, outcome: "unavailable" },
      { userId: "u-pinv-missing", outcome: "unavailable" },
    ]));
    expect(send).not.toHaveBeenCalled();
    expect(await rows("SELECT id FROM project_invitations WHERE project_id=$1", [PROJECT])).toEqual([]);
    const joined = [EMAIL_ONLY, WECHAT_BOUND, WECHAT_ONLY];
    expect(await roster()).toEqual([collaborator(EMAIL_ONLY), ownerRow, collaborator(WECHAT_BOUND), collaborator(WECHAT_ONLY)]);
    const visible = project.operations.listNonWorkshopMembers.out.parse(await listNonWorkshopMembers(deps, owner()));
    expect(visible.aidt).toBe(true);
    expect(visible.members.map(m => m.userId).sort()).toEqual([OWNER, ...joined].sort());
    const inbox = await notices();
    expect(inbox.map(n => n.user_id)).toEqual(joined);
    for (const n of inbox) {
      expect(n).toMatchObject({ org_id: ORG, kind: "system", actionable: false });
      expect(n.title + n.body).toContain("北极星项目");
      expect(n.title + n.body).not.toContain("wx-pinv");
    }
    const retry = await invite(WECHAT_ONLY, WECHAT_BOUND, EMAIL_ONLY);
    expect(retry.invitations).toEqual(expect.arrayContaining([
      { userId: WECHAT_ONLY, outcome: "already_member" }, { userId: WECHAT_BOUND, outcome: "already_member" },
      { userId: EMAIL_ONLY, outcome: "already_member" },
    ]));
    expect(await notices()).toEqual(inbox);
    expect(await membershipEvents()).toEqual(joined.map(id => ({ actor_id: OWNER, target_id: PROJECT + ":" + id })));
    expect(send).not.toHaveBeenCalled();
  });

  it("有效链接为登录用户启用自动加入，访问两次只收到一条站内信，失效后不再自动加入", async () => {
    const link = await issueProjectInviteLink(deps, owner());
    const token = new URL(link.inviteUrl).searchParams.get("invite")!;
    const preview = (viewerUserId: string | null) => previewProjectInvitation({ invitations: repo, now }, { token, viewerUserId });
    expect(await preview(null)).toMatchObject({ valid: true, autoJoin: true, nextStep: "login_or_register" });
    expect(await preview(EXISTING)).toMatchObject({ valid: true, autoJoin: true, nextStep: "accept" });
    expect(await notices()).toEqual([]);
    const join = () => acceptProjectInvitation({ invitations: repo, now }, { token, userId: EXISTING });
    expect(await join()).toMatchObject({ joinedOrg: true, alreadyMember: false });
    expect(await join()).toMatchObject({ joinedOrg: false, alreadyMember: true });
    expect(await notices()).toEqual([expect.objectContaining({ user_id: EXISTING, kind: "system", actionable: false })]);
    await revokeProjectInvitation(deps, { ...owner(), invitationId: link.invitationId });
    expect((await preview(EMAIL_ONLY)).autoJoin).toBeUndefined();
    expect(mailSent).toEqual([]);
  });

  it("通过链接注册时直接加入并收到站内信，邮箱只保留账号验证", async () => {
    const link = await issueProjectInviteLink(deps, owner());
    const token = new URL(link.inviteUrl).searchParams.get("invite")!;
    const email = "aidt-registration@pinv.test";
    const out = await activateProjectInvitation(activateDeps(), { token, name: "新成员", password: STRONG, email });
    expect(out.verificationRequired).toBe(true);
    expect(await roster()).toContainEqual(collaborator(out.userId));
    expect(await rows("SELECT kind, actionable FROM user_notifications WHERE org_id=$1 AND user_id=$2", [ORG, out.userId]))
      .toEqual([{ kind: "system", actionable: false }]);
    expect(await rows("SELECT template FROM mail_outbox WHERE recipient=$1", [email])).toEqual([{ template: "email-verification" }]);
    expect(mailSent).toEqual([]);
  });

  it("已有组织成员入项时与小组读取的组织共享锁兼容", async () => {
    // Hold the organization lock used by a group read in a separate transaction.
    // No new organization seat is needed, so this should not wait for that reader.
    await asApp(ORG, async c => {
      await c.query("SELECT id FROM organizations WHERE id=$1 FOR SHARE", [ORG]);
      await db.withTenant(ORG_ID, async s => {
        await s.query("SET LOCAL lock_timeout = '1s'");
        const invitations = new PgProjectInvitationRepository(sessionBoundDatabase(s, ORG_ID));
        const result = await inviteAidtOrgMembers({ ...deps, invitations }, { ...owner(), userIds: [WECHAT_ONLY] });
        expect(result.invitations).toEqual([{ userId: WECHAT_ONLY, outcome: "joined" }]);
      });
    });
    expect(await roster()).toContainEqual(collaborator(WECHAT_ONLY));
    expect(await notices()).toHaveLength(1);
  });

  it("所有账号并发加入只通知一次，旧邮件失效且不可重发", async () => {
    // Seed a pre-upgrade pending invitation without sending anything.
    const token = "legacy-token";
    await repo.prepareEmailInvitations({
      orgId: ORG_ID, projectId: PROJECT, invitedBy: OWNER, now: now(), dailyCap: LIMITS.dailyCapPerProject,
      items: [{ email: "bound@pinv.test", invitationId: "legacy", tokenHash: hashInvitationToken(token),
        expiresAt: new Date(nowMs + 3600000) }],
    });
    const invitationId = "legacy";
    expect((await listProjectInvitations(deps, owner())).invitations[0]?.canResend).toBe(false);
    expect(await previewProjectInvitation({ invitations: repo, now }, { token, viewerUserId: WECHAT_ONLY }))
      .toMatchObject({ nextStep: "email_mismatch" });
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token, userId: WECHAT_ONLY }))
      .rejects.toMatchObject({ reasonCode: "INVITATION_EMAIL_MISMATCH" });
    expect(await roster()).toEqual([ownerRow]);
    expect(await notices()).toEqual([]);
    const send = vi.spyOn(deps.mail, "send");
    const results = await Promise.all([invite(WECHAT_BOUND), invite(WECHAT_BOUND)]);
    expect(results.map(r => r.invitations[0]?.outcome).sort()).toEqual(["already_member", "joined"]);
    expect(await roster()).toEqual([ownerRow, collaborator(WECHAT_BOUND)]);
    expect(await notices()).toHaveLength(1);
    expect((await lookup(token)).valid).toBe(false);
    expect(await rows("SELECT id FROM project_invitations WHERE project_id=$1 AND status='pending'", [PROJECT])).toEqual([]);
    nowMs += RESEND_COOLDOWN_MS + 1;
    await expect(resendProjectInvitation(deps, { ...owner(), invitationId })).rejects.toMatchObject({ reasonCode: "INVITATION_NOT_RESENDABLE" });
    expect(send).not.toHaveBeenCalled();
  });

  it("只有活跃 AIDT 项目负责人及其授权管理员可以邀请，组织管理员或普通协作者不能代行", async () => {
    await addOrgMember(ORG, STRANGER, "admin", null);
    await asApp(ORG, c => c.query("INSERT INTO general_project_members(user_id, org_id, project_id, role) VALUES ($1,$2,$3,'collaborator')",
      [EMAIL_ONLY, ORG, PROJECT]));
    const asAdmin = () => inviteAidtOrgMembers(deps, { ...owner(), actorId: EMAIL_ONLY, userIds: [WECHAT_ONLY] });
    await asApp(ORG, c => c.query("INSERT INTO general_project_members(user_id, org_id, project_id, role) VALUES ($1,$2,$3,'owner')",
      [OWNER, ORG, PROJECT_2]));
    await expect(inviteAidtOrgMembers(deps, { ...owner(PROJECT_2), userIds: [WECHAT_ONLY] }))
      .rejects.toMatchObject({ reasonCode: "PROJECT_ROLE_INSUFFICIENT" });
    await expect(inviteAidtOrgMembers(deps, { ...owner(), actorId: STRANGER, userIds: [WECHAT_ONLY] }))
      .rejects.toMatchObject({ reasonCode: "NO_PROJECT_ROLE" });
    await expect(asAdmin()).rejects.toMatchObject({ reasonCode: "PROJECT_ROLE_INSUFFICIENT" });
    expect(await notices()).toEqual([]);
    await asApp(ORG, c => c.query("UPDATE general_project_members SET aidt_admin=true WHERE user_id=$1 AND project_id=$2", [EMAIL_ONLY, PROJECT]));
    expect((await asAdmin()).invitations).toEqual([{ userId: WECHAT_ONLY, outcome: "joined" }]);
    await asApp(ORG, c => c.query("UPDATE projects SET status='archived' WHERE id=$1", [PROJECT]));
    await expect(invite(WECHAT_BOUND)).rejects.toMatchObject({ reasonCode: "PROJECT_ARCHIVED" });
    expect((await notices()).map(n => n.user_id)).toEqual([WECHAT_ONLY]);
    expect(mailSent).toEqual([]);
  });

  it("初步鉴权后管理员授权被撤回，写事务必须重新校验身份", async () => {
    await asApp(ORG, c => c.query(
      "INSERT INTO general_project_members(user_id, org_id, project_id, role, aidt_admin) VALUES ($1,$2,$3,'collaborator',true)",
      [WECHAT_BOUND, ORG, PROJECT]));
    const prepare = repo.prepareAidtOrgInvitations.bind(repo);
    const hook = vi.spyOn(repo, "prepareAidtOrgInvitations").mockImplementationOnce(async cmd => {
      await asApp(ORG, c => c.query("UPDATE general_project_members SET aidt_admin=false WHERE project_id=$1 AND user_id=$2",
        [PROJECT, WECHAT_BOUND]));
      return prepare(cmd);
    });
    try {
      await expect(inviteAidtOrgMembers(deps, { ...owner(), actorId: WECHAT_BOUND, userIds: [WECHAT_ONLY, EMAIL_ONLY] }))
        .rejects.toMatchObject({ reasonCode: "PROJECT_ROLE_INSUFFICIENT" });
      expect(hook).toHaveBeenCalledOnce();
    } finally {
      hook.mockRestore();
    }
    expect(await roster()).toEqual([ownerRow, collaborator(WECHAT_BOUND)]);
    expect(await notices()).toEqual([]);
    expect(mailSent).toEqual([]);
  });

  it("站内信写入失败时项目成员和审计记录同事务回滚，不会误发邮件", async () => {
    // Fail the actual tenant transaction without changing shared schema or other connections.
    let attempted = false;
    const failing: DatabasePort = {
      withTenant: (orgId, work) => db.withTenant(orgId, s => work({
        async query(sql, params) {
          if (/INSERT\s+INTO\s+user_notifications/i.test(sql)) {
            attempted = true;
            await s.query("SELECT 1 / 0");
          }
          return s.query(sql, params);
        },
      })),
      withoutTenant: work => db.withoutTenant(work),
      close: async () => {},
    };
    const send = vi.spyOn(deps.mail, "send");
    await expect(inviteAidtOrgMembers({ ...deps, invitations: new PgProjectInvitationRepository(failing) },
      { ...owner(), userIds: [EMAIL_ONLY, WECHAT_ONLY] })).rejects.toThrow();
    expect(attempted).toBe(true);
    expect(await roster()).toEqual([ownerRow]);
    expect(await notices()).toEqual([]);
    expect(await membershipEvents()).toEqual([]);
    expect(await rows("SELECT id FROM project_invitations WHERE project_id=$1", [PROJECT])).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("PgProjectInvitationRepository（真实 PG）", () => {
  it("创建：令牌只存哈希；邮件里是明文链接；同一邮箱再邀请 ⇒ already_pending；已是成员 ⇒ already_member", async () => {
    const out = await createProjectInvitations(deps, { ...owner(), emails: ["New@Pinv.test", "bad", OWNER + "@pinv.test"] });
    expect(out.invitations.map((i) => i.outcome)).toEqual(["sent", "invalid_email", "already_member"]);
    expect(mailSent).toHaveLength(1);
    expect(mailSent[0]!.to).toBe("new@pinv.test");
    expect(mailSent[0]!.text).toContain(`https://app.test/projects/join?invite=${tokenOf(1)}`);
    const stored = await rows<{ token_hash: string; email: string; send_attempts: number; status: string; role: string }>(
      "SELECT token_hash, email, send_attempts, status, role FROM project_invitations WHERE project_id = $1",
      [PROJECT],
    );
    expect(stored).toEqual([{ token_hash: hashInvitationToken(tokenOf(1)), email: "new@pinv.test", send_attempts: 1, status: "pending", role: "collaborator" }]);
    expect(JSON.stringify(stored)).not.toContain(tokenOf(1));
    const again = await createProjectInvitations(deps, { ...owner(), emails: ["new@pinv.test"] });
    expect(again.invitations[0]!.outcome).toBe("already_pending");
    expect(mailSent).toHaveLength(1);
    expect(await rows("SELECT 1 FROM project_invitations WHERE project_id = $1", [PROJECT])).toHaveLength(1);
  });

  it("邮件发送失败可见：last_send_error 落库、列表返回；重发成功清掉它", async () => {
    mailFail = new TransactionalMailError("provider_http_400");
    const out = await createProjectInvitations(deps, { ...owner(), emails: ["rej@pinv.test"] });
    expect(out.invitations[0]).toMatchObject({ outcome: "send_failed", lastSendError: "MAIL_RECIPIENT_REJECTED" });
    const list = await listProjectInvitations(deps, owner());
    expect(list.invitations[0]).toMatchObject({ email: "rej@pinv.test", lastSendError: "MAIL_RECIPIENT_REJECTED", sendAttempts: 1, canResend: true });
    mailFail = null;
    nowMs += RESEND_COOLDOWN_MS + 1;
    const re = await resendProjectInvitation(deps, { ...owner(), invitationId: out.invitations[0]!.invitationId! });
    expect(re).toMatchObject({ outcome: "sent", lastSendError: null, sendAttempts: 2 });
    const after = await listProjectInvitations(deps, owner());
    expect(after.invitations[0]!.lastSendError).toBeNull();
  });

  it("重发：60 秒冷却、最多 5 次；轮换令牌后旧令牌与「从未存在」不可分辨；过期 / 撤销后不可重发", async () => {
    const out = await createProjectInvitations(deps, { ...owner(), emails: ["r@pinv.test"] });
    const id = out.invitations[0]!.invitationId!;
    const oldToken = tokenOf(1);
    await expect(resendProjectInvitation(deps, { ...owner(), invitationId: id })).rejects.toMatchObject({ reasonCode: "RESEND_TOO_SOON" });
    for (let i = 0; i < LIMITS.maxSendsPerInvitation - 1; i++) {
      nowMs += RESEND_COOLDOWN_MS + 1;
      await resendProjectInvitation(deps, { ...owner(), invitationId: id });
    }
    expect(await rows<{ send_attempts: number }>("SELECT send_attempts FROM project_invitations WHERE id = $1", [id])).toEqual([{ send_attempts: 5 }]);
    nowMs += RESEND_COOLDOWN_MS + 1;
    await expect(resendProjectInvitation(deps, { ...owner(), invitationId: id })).rejects.toMatchObject({ reasonCode: "RESEND_LIMIT_REACHED" });
    // 旧令牌已失效；最新的邮件令牌有效。
    expect((await lookup(oldToken)).valid).toBe(false);
    expect((await lookup(oldToken))).toEqual(await lookup("never-existed"));
    const latest = lastMailedToken();
    expect(latest).not.toBe(oldToken);
    expect((await lookup(latest)).valid).toBe(true);
    // 撤销后不可重发；撤销幂等。
    await revokeProjectInvitation(deps, { ...owner(), invitationId: id });
    await expect(revokeProjectInvitation(deps, { ...owner(), invitationId: id })).resolves.toMatchObject({ status: "revoked" });
    await expect(resendProjectInvitation(deps, { ...owner(), invitationId: id })).rejects.toMatchObject({ reasonCode: "INVITATION_NOT_RESENDABLE" });
    expect((await lookup(latest)).valid).toBe(false);
    await expect(resendProjectInvitation(deps, { ...owner(), invitationId: "nope" })).rejects.toMatchObject({ reasonCode: "INVITATION_NOT_FOUND" });
  });

  it("过期：7 天后令牌失效、列表派生 expired、重发 ⇒ INVITATION_EXPIRED；再邀请同一邮箱可以新建", async () => {
    const out = await createProjectInvitations(deps, { ...owner(), emails: ["e@pinv.test"] });
    const id = out.invitations[0]!.invitationId!;
    nowMs += LIMITS.ttlDays * 86_400_000 + 1;
    expect((await lookup(tokenOf(1))).valid).toBe(false);
    const list = await listProjectInvitations(deps, owner());
    expect(list.invitations[0]!.status).toBe("expired");
    await expect(resendProjectInvitation(deps, { ...owner(), invitationId: id })).rejects.toMatchObject({ reasonCode: "INVITATION_EXPIRED" });
    const fresh = await createProjectInvitations(deps, { ...owner(), emails: ["e@pinv.test"] });
    expect(fresh.invitations[0]!.outcome).toBe("sent");
    expect(fresh.invitations[0]!.invitationId).not.toBe(id);
    expect(await rows<{ status: string }>("SELECT status FROM project_invitations WHERE id = $1", [id])).toEqual([{ status: "expired" }]);
  });

  it("链接邀请：至多一条在世链接，重置取代旧的；链接可重复使用；邮箱邀请一次性", async () => {
    const a = await issueProjectInviteLink(deps, owner());
    const tokenA = a.inviteUrl.split("invite=")[1]!;
    const b = await issueProjectInviteLink(deps, owner());
    const tokenB = b.inviteUrl.split("invite=")[1]!;
    expect(b.replacedInvitationId).toBe(a.invitationId);
    expect((await lookup(tokenA)).valid).toBe(false);
    expect((await lookup(tokenB)).valid).toBe(true);
    expect(await rows("SELECT 1 FROM project_invitations WHERE project_id = $1 AND kind = 'link' AND status = 'pending'", [PROJECT])).toHaveLength(1);
    // 链接可重复使用：两个不同的人各接受一次，链接仍有效。
    await acceptProjectInvitation({ invitations: repo, now }, { token: tokenB, userId: STRANGER });
    await acceptProjectInvitation({ invitations: repo, now }, { token: tokenB, userId: EXISTING });
    expect((await lookup(tokenB)).valid).toBe(true);
  });

  it("接受（已登录）：别的组织的老用户 ⇒ 以 consultant 入项目所在组织 + 项目 collaborator；邮箱不符拒绝；重复接受幂等", async () => {
    await createProjectInvitations(deps, { ...owner(), emails: ["existing@pinv.test", "someone@pinv.test"] });
    const forExisting = tokenOf(1);
    // 发给别人的邮箱，stranger 拿去用 ⇒ 邮箱不符（不因此核销）。
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token: forExisting, userId: STRANGER })).rejects.toMatchObject({
      reasonCode: "INVITATION_EMAIL_MISMATCH",
    });
    const preview = await previewProjectInvitation({ invitations: repo, now }, { token: forExisting, viewerUserId: EXISTING });
    expect(preview).toMatchObject({ valid: true, nextStep: "accept", invitedEmail: "existing@pinv.test", projectName: "北极星项目", inviterName: "负责人甲" });
    const out = await acceptProjectInvitation({ invitations: repo, provenance, now }, { token: forExisting, userId: EXISTING });
    expect(out).toEqual({ projectId: PROJECT, orgId: ORG, joinedOrg: true, alreadyMember: false });
    expect(await rows("SELECT org_role FROM org_memberships WHERE user_id = $1 AND org_id = $2", [EXISTING, ORG])).toEqual([{ org_role: "consultant" }]);
    expect(await rows("SELECT role FROM general_project_members WHERE user_id = $1 AND project_id = $2", [EXISTING, PROJECT])).toEqual([{ role: "collaborator" }]);
    // 他在另一个组织里原有的角色不动。
    expect(await rows("SELECT org_role FROM org_memberships WHERE user_id = $1 AND org_id = $2", [EXISTING, OTHER])).toEqual([{ org_role: "admin" }]);
    expect(provenance.appended.map((e) => e.detail.op)).toEqual(["org-member-joined-via-project-invitation", "project-invitation-accepted"]);
    // 同一用户重复接受：幂等。其他人再用同一枚邮箱邀请：无效。
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token: forExisting, userId: EXISTING })).resolves.toMatchObject({
      alreadyMember: true,
      joinedOrg: false,
    });
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token: forExisting, userId: STRANGER })).rejects.toMatchObject({
      reasonCode: "INVITATION_INVALID",
    });
    expect((await lookup(forExisting)).valid).toBe(false);
  });

  it("共享邀请加入后，新请求仍列出通用项目，并保留租户、成员及归档边界", async () => {
    const reader = new PgDatabase(appConfig());
    const list = (userId = EXISTING) => listProjects({
      repo: new PgProjectListRepository(reader), identity: new PgIdentityRepository(reader),
    }, { orgId: ORG_ID, actorId: userId });
    try {
      expect(await list()).toEqual([]);
      const link = await issueProjectInviteLink(deps, owner());
      await acceptProjectInvitation({ invitations: repo, now }, {
        token: link.inviteUrl.split("invite=")[1]!, userId: EXISTING,
      });
      expect(await list()).toEqual([{
        id: PROJECT, name: "北极星项目", kind: "general", status: "active", readOnlyReason: null, tags: [],
        members: [
          { userId: EXISTING, displayName: "老用户", avatarArtifactId: null },
          { userId: OWNER, displayName: "负责人甲", avatarArtifactId: null },
        ],
      }]);
      expect(await list(STRANGER)).toEqual([]);
      // Same actor is an administrator in OTHER; that does not expose OTHER's projects here.
      expect((await list()).map(p => p.id)).not.toContain(OTHER_PROJECT);
      expect((await list()).map(p => p.id)).not.toContain(PROJECT_2);

      const workshop = `${ORG}-workshop`;
      await asApp(ORG, async c => {
        await c.query("INSERT INTO projects (id, org_id, name, kind) VALUES ($1,$2,'受邀工作坊','workshop')", [workshop, ORG]);
        await c.query("INSERT INTO workshops (id, org_id) VALUES ($1,$2)", [workshop, ORG]);
      });
      await addProjectMember(ORG, workshop, EXISTING, "member", null);
      expect((await list()).map(p => p.id).sort()).toEqual([PROJECT, workshop].sort());

      await asApp(ORG, c => c.query("UPDATE projects SET status='archived' WHERE id=$1", [PROJECT]));
      expect((await list()).find(p => p.id === PROJECT)).toMatchObject({ status: "archived", readOnlyReason: "archived" });
    } finally {
      await reader.close();
    }
  });

  it("通用项目 owner 可列出，管理者去重，移出后的普通成员不再列出", async () => {
    const list = (userId: string) => listProjects({
      repo: new PgProjectListRepository(db), identity: new PgIdentityRepository(db),
    }, { orgId: ORG_ID, actorId: userId });
    expect((await list(OWNER)).map(p => p.id)).toEqual([PROJECT]);
    const link = await issueProjectInviteLink(deps, owner());
    await acceptProjectInvitation({ invitations: repo, now }, {
      token: link.inviteUrl.split("invite=")[1]!, userId: EXISTING,
    });
    await asApp(ORG, c => c.query("UPDATE org_memberships SET org_role='admin' WHERE user_id=$1", [EXISTING]));
    expect((await list(EXISTING)).filter(p => p.id === PROJECT)).toHaveLength(1);
    await asApp(ORG, async c => {
      await c.query("UPDATE org_memberships SET org_role='consultant' WHERE user_id=$1", [EXISTING]);
      await c.query("DELETE FROM general_project_members WHERE user_id=$1 AND project_id=$2", [EXISTING, PROJECT]);
    });
    expect(await list(EXISTING)).toEqual([]);
  });

  it("接受：已在项目里的 owner 不被降级", async () => {
    const link = await issueProjectInviteLink(deps, owner());
    const out = await acceptProjectInvitation({ invitations: repo, now }, { token: link.inviteUrl.split("invite=")[1]!, userId: OWNER });
    expect(out).toMatchObject({ alreadyMember: true, joinedOrg: false });
    expect(await rows("SELECT role FROM general_project_members WHERE user_id = $1 AND project_id = $2", [OWNER, PROJECT])).toEqual([{ role: "owner" }]);
  });

  it("激活（邮箱邀请）：账号已验证、邮箱取自邀请（请求里的邮箱被忽略）、consultant + collaborator；令牌一次性", async () => {
    await createProjectInvitations(deps, { ...owner(), emails: ["fresh@pinv.test"] });
    const pv = await previewProjectInvitation({ invitations: repo, now }, { token: tokenOf(1), viewerUserId: null });
    expect(pv).toMatchObject({ valid: true, kind: "email", nextStep: "register", invitedEmail: "fresh@pinv.test" });
    const out = await activateProjectInvitation(activateDeps(), { token: tokenOf(1), name: "新人", password: STRONG, email: "ignored@pinv.test" });
    expect(out).toMatchObject({ orgId: ORG, projectId: PROJECT, verificationRequired: false, sessionId: "sess-pinv" });
    const cred = await rows<{ email: string; email_verified_at: Date | null; display_name: string }>(
      "SELECT email, email_verified_at, display_name FROM credentials WHERE user_id = $1",
      [out.userId],
    );
    expect(cred[0]).toMatchObject({ email: "fresh@pinv.test", display_name: "新人" });
    expect(cred[0]!.email_verified_at).not.toBeNull();
    expect(await rows("SELECT org_role FROM org_memberships WHERE user_id = $1 AND org_id = $2", [out.userId, ORG])).toEqual([{ org_role: "consultant" }]);
    expect(await rows("SELECT role FROM general_project_members WHERE user_id = $1 AND project_id = $2", [out.userId, PROJECT])).toEqual([{ role: "collaborator" }]);
    expect(await rows("SELECT 1 FROM mail_outbox WHERE recipient = 'fresh@pinv.test'")).toHaveLength(0);
    await expect(activateProjectInvitation(activateDeps(), { token: tokenOf(1), name: "x", password: STRONG, email: null })).rejects.toMatchObject({
      reasonCode: "INVITATION_INVALID",
    });
  });

  it("激活（链接邀请）：邮箱自填、账号未验证、不发会话、验证邮件同事务入队；链接仍有效", async () => {
    const link = await issueProjectInviteLink(deps, owner());
    const token = link.inviteUrl.split("invite=")[1]!;
    await expect(activateProjectInvitation(activateDeps(), { token, name: "链接人", password: STRONG, email: null })).rejects.toMatchObject({
      reasonCode: "EMAIL_REQUIRED",
    });
    const out = await activateProjectInvitation(activateDeps(), { token, name: "链接人", password: STRONG, email: "Linked@Pinv.test" });
    expect(out).toMatchObject({ verificationRequired: true, sessionId: null, session: null, orgId: ORG });
    const cred = await rows<{ email_verified_at: Date | null }>("SELECT email_verified_at FROM credentials WHERE user_id = $1", [out.userId]);
    expect(cred[0]!.email_verified_at).toBeNull();
    expect(await rows("SELECT template FROM mail_outbox WHERE recipient = 'linked@pinv.test'")).toEqual([{ template: "email-verification" }]);
    expect(await rows("SELECT 1 FROM email_verification_challenges WHERE user_id = $1", [out.userId])).toHaveLength(1);
    expect((await lookup(token)).valid).toBe(true);
  });

  it("激活：邮箱已注册 ⇒ LOGIN_REQUIRED 且整个事务回滚（不留账号 / 成员 / 已核销的邀请）", async () => {
    await createProjectInvitations(deps, { ...owner(), emails: ["stranger@pinv.test"] });
    const before = (await rows<{ n: string }>("SELECT count(*)::text AS n FROM org_memberships WHERE org_id = $1", [ORG]))[0]!.n;
    await expect(activateProjectInvitation(activateDeps(), { token: tokenOf(1), name: "x", password: STRONG, email: null })).rejects.toMatchObject({
      reasonCode: "LOGIN_REQUIRED",
    });
    expect((await rows<{ n: string }>("SELECT count(*)::text AS n FROM org_memberships WHERE org_id = $1", [ORG]))[0]!.n).toBe(before);
    expect((await lookup(tokenOf(1))).valid).toBe(true);
    // 预览据此给出「去登录」。
    expect(await previewProjectInvitation({ invitations: repo, now }, { token: tokenOf(1), viewerUserId: null })).toMatchObject({ nextStep: "login" });
  });

  it("座位配额：满了 ⇒ SEAT_QUOTA_EXHAUSTED 且回滚（邀请仍有效、不留账号）", async () => {
    await createProjectInvitations(deps, { ...owner(), emails: ["quota@pinv.test", "existing@pinv.test"] });
    const used = (await rows<{ n: string }>("SELECT count(*)::text AS n FROM org_memberships WHERE org_id = $1", [ORG]))[0]!.n;
    await asOwner((c) => c.query("UPDATE organizations SET seat_quota = $2 WHERE id = $1", [ORG, Number(used)]));
    await expect(activateProjectInvitation(activateDeps(), { token: tokenOf(1), name: "x", password: STRONG, email: null })).rejects.toMatchObject({
      reasonCode: "SEAT_QUOTA_EXHAUSTED",
    });
    expect(await rows("SELECT 1 FROM credentials WHERE email = 'quota@pinv.test'")).toHaveLength(0);
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token: tokenOf(2), userId: EXISTING })).rejects.toMatchObject({
      reasonCode: "SEAT_QUOTA_EXHAUSTED",
    });
    expect((await lookup(tokenOf(1))).valid).toBe(true);
    expect((await lookup(tokenOf(2))).valid).toBe(true);
    // 已是该组织成员的人不占新座位：owner 接受链接不受配额影响。
    const link = await issueProjectInviteLink(deps, owner());
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token: link.inviteUrl.split("invite=")[1]!, userId: OWNER })).resolves.toMatchObject({
      alreadyMember: true,
    });
  });

  it("归档项目：创建 / 签发 ⇒ PROJECT_ARCHIVED；已发出的邀请接受 / 激活 ⇒ PROJECT_ARCHIVED 且回滚；撤销仍可", async () => {
    const out = await createProjectInvitations(deps, { ...owner(), emails: ["arch@pinv.test", "existing@pinv.test"] });
    await asApp(ORG, (c) => c.query("UPDATE projects SET status = 'archived' WHERE id = $1", [PROJECT]));
    await expect(createProjectInvitations(deps, { ...owner(), emails: ["x@pinv.test"] })).rejects.toMatchObject({ reasonCode: "PROJECT_ARCHIVED" });
    await expect(issueProjectInviteLink(deps, owner())).rejects.toMatchObject({ reasonCode: "PROJECT_ARCHIVED" });
    await expect(activateProjectInvitation(activateDeps(), { token: tokenOf(1), name: "x", password: STRONG, email: null })).rejects.toMatchObject({
      reasonCode: "PROJECT_ARCHIVED",
    });
    await expect(acceptProjectInvitation({ invitations: repo, now }, { token: tokenOf(2), userId: EXISTING })).rejects.toMatchObject({
      reasonCode: "PROJECT_ARCHIVED",
    });
    expect(await rows("SELECT 1 FROM credentials WHERE email = 'arch@pinv.test'")).toHaveLength(0);
    await expect(revokeProjectInvitation(deps, { ...owner(), invitationId: out.invitations[0]!.invitationId! })).resolves.toMatchObject({ status: "revoked" });
  });

  it("每日上限：按项目、24 小时窗口；整批超限整体拒绝、一条都不建；窗口过去后恢复", async () => {
    const mk = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}@pinv.test`);
    await createProjectInvitations(deps, { ...owner(), emails: mk("a", 20) });
    await createProjectInvitations(deps, { ...owner(), emails: mk("b", 20) });
    await createProjectInvitations(deps, { ...owner(), emails: mk("c", 10) }); // 正好 50
    await expect(createProjectInvitations(deps, { ...owner(), emails: mk("d", 1) })).rejects.toMatchObject({ reasonCode: "DAILY_CAP_REACHED" });
    await expect(issueProjectInviteLink(deps, owner())).rejects.toMatchObject({ reasonCode: "DAILY_CAP_REACHED" });
    expect(await rows("SELECT 1 FROM project_invitations WHERE project_id = $1", [PROJECT])).toHaveLength(LIMITS.dailyCapPerProject);
    // 另一个项目不受影响。
    await asApp(ORG, (c) =>
      c.query("INSERT INTO general_project_members (user_id, project_id, org_id, role) VALUES ($1, $2, $3, 'owner')", [OWNER, PROJECT_2, ORG]),
    );
    await expect(createProjectInvitations(deps, { ...owner(PROJECT_2), emails: mk("e", 1) })).resolves.toBeDefined();
    nowMs += 24 * 3_600_000 + 1;
    await expect(createProjectInvitations(deps, { ...owner(), emails: mk("f", 1) })).resolves.toBeDefined();
  });

  it("权限与跨租户：collaborator 不能管邀请；另一组织读 / 撤销读成零行（RLS + org_id 谓词）", async () => {
    const out = await createProjectInvitations(deps, { ...owner(), emails: ["t@pinv.test"] });
    const id = out.invitations[0]!.invitationId!;
    await asApp(ORG, (c) =>
      c.query("INSERT INTO general_project_members (user_id, project_id, org_id, role) VALUES ($1, $2, $3, 'collaborator')", [STRANGER, PROJECT, ORG]),
    );
    await addOrgMember(ORG, STRANGER, "consultant", null);
    await expect(listProjectInvitations(deps, { ...owner(), actorId: STRANGER })).rejects.toMatchObject({ reasonCode: "PROJECT_ROLE_INSUFFICIENT" });
    await expect(createProjectInvitations(deps, { ...owner(), actorId: STRANGER, emails: ["y@pinv.test"] })).rejects.toMatchObject({
      reasonCode: "PROJECT_ROLE_INSUFFICIENT",
    });
    // 另一组织的人拿本组织的项目 id / 邀请 id 来撤销：仓储读成零行。
    expect(await repo.revoke({ orgId: OTHER_ID, projectId: PROJECT, invitationId: id })).toBe("not-found");
    expect(await rows<{ status: string }>("SELECT status FROM project_invitations WHERE id = $1", [id])).toEqual([{ status: "pending" }]);
    await expect(listProjectInvitations(deps, { actorId: EXISTING, orgId: OTHER_ID, projectId: PROJECT })).rejects.toMatchObject({
      reasonCode: "NO_PROJECT_ROLE",
    });
  });

  it("令牌索引表无租户键：无会话也能按哈希定位租户；令牌行随邀请删除一并级联", async () => {
    await createProjectInvitations(deps, { ...owner(), emails: ["idx@pinv.test"] });
    const idx = await rows<{ org_id_hint: string }>("SELECT org_id_hint FROM project_invitation_tokens WHERE token_hash = $1", [hashInvitationToken(tokenOf(1))]);
    expect(idx).toEqual([{ org_id_hint: ORG }]);
    // 用 app_rw 角色、不设租户读索引表：能读到（它本来就不带租户键），但读不到邀请行本身。
    const asAnon = await asApp(null, async (c) => ({
      tokens: (await c.query("SELECT token_hash FROM project_invitation_tokens")).rows.length,
      invitations: (await c.query("SELECT id FROM project_invitations")).rows.length,
    }));
    expect(asAnon.tokens).toBeGreaterThan(0);
    expect(asAnon.invitations).toBe(0);
  });
});
