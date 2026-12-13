import { seedWorkflowRunsI18n } from "./fixtures/seed-workflow-runs-i18n";
import { fullstackAgentInstructions } from "./fixtures/fullstack-agent-instructions";
import { seedAboutMeI18n } from "./fixtures/seed-about-me-i18n";
import { seedEntityLocalizationFixture } from "./fixtures/seed-entity-localization";
import {seedChatPublicShare} from './fixtures/seed-chat-public-share';
/** Controlled PG fixture for #387's login -> projects -> overview -> Files browser gate. */
import { BcryptPasswordHasher } from "../src/infrastructure/auth/bcrypt-password-hasher";
import {
  addOrgMember, addProjectMember, asApp, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg,
} from "../tests/support/db";
import { addBrowserArtifact } from "../tests/support/files-db";
import { agentDefaults, recording as C } from "@repo/contracts";
import { createHash } from "node:crypto";
import { FsObjectStore } from "../src/infrastructure/storage/fs-object-store";
import { objectStoreRoot } from "../src/infrastructure/storage/object-store-root";
import { ObjectExistsError } from "../src/application/artifact/ports";

if (process.env.FULLSTACK_E2E_FIXTURE !== "1") throw new Error("FULLSTACK_E2E_FIXTURE=1 is required");
const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const brainUserId = required("FULLSTACK_E2E_BRAIN_USER_ID");
const brainPublicationUserId = required("FULLSTACK_E2E_BRAIN_PUBLICATION_USER_ID");
const brainPublicationEmail = required("FULLSTACK_E2E_BRAIN_PUBLICATION_EMAIL");
const brainEmail = required("FULLSTACK_E2E_BRAIN_EMAIL");
const tasksEmail = required("FULLSTACK_E2E_TASKS_EMAIL");
const tasksPassword = required("FULLSTACK_E2E_TASKS_PASSWORD");
const tasksUserId = required("FULLSTACK_E2E_TASKS_USER_ID");

const email = required("FULLSTACK_E2E_EMAIL");
const password = required("FULLSTACK_E2E_PASSWORD");
const isolatedCreditActors = [
  { userId: required("FULLSTACK_E2E_FEEDBACK_DRAFT_USER_ID"), email: required("FULLSTACK_E2E_FEEDBACK_DRAFT_EMAIL"), name: "Fullstack feedback draft" },
  { userId: required("FULLSTACK_E2E_VOICE_JOURNEY_USER_ID"), email: required("FULLSTACK_E2E_VOICE_JOURNEY_EMAIL"), name: "Fullstack voice journey" },
  { userId: required("FULLSTACK_E2E_GUIDED_RESEARCH_USER_ID"), email: required("FULLSTACK_E2E_GUIDED_RESEARCH_EMAIL"), name: "Fullstack guided research" },
  { userId: required("FULLSTACK_E2E_I18N_INTERVIEW_USER_ID"), email: required("FULLSTACK_E2E_I18N_INTERVIEW_EMAIL"), name: "Fullstack i18n interview" },
  { userId: required("FULLSTACK_E2E_I18N_RECORDING_USER_ID"), email: required("FULLSTACK_E2E_I18N_RECORDING_EMAIL"), name: "Fullstack i18n recording" },
  { userId: required("FULLSTACK_E2E_I18N_RESEARCH_USER_ID"), email: required("FULLSTACK_E2E_I18N_RESEARCH_EMAIL"), name: "Fullstack i18n research" },
  { userId: required("FULLSTACK_E2E_I18N_RESEARCH_QUERY_USER_ID"), email: required("FULLSTACK_E2E_I18N_RESEARCH_QUERY_EMAIL"), name: "Fullstack i18n research query" },
  { userId: required("FULLSTACK_E2E_INTERVIEW_INTAKE_USER_ID"), email: required("FULLSTACK_E2E_INTERVIEW_INTAKE_EMAIL"), name: "Fullstack interview intake" },
];
const orgId = required("FULLSTACK_E2E_ORG_ID");
const userId = required("FULLSTACK_E2E_USER_ID");
const projectId = required("FULLSTACK_E2E_PROJECT_ID");
const projectName = required("FULLSTACK_E2E_PROJECT_NAME");
const artifactId = required("FULLSTACK_E2E_ARTIFACT_ID");
const boardArtifactId = required("FULLSTACK_E2E_BOARD_ARTIFACT_ID");
const sentinelFile = required("FULLSTACK_E2E_SENTINEL_FILE");
/** #458: the org ADMIN, a second account -- see the fixture for why it is not the same one. */
const adminEmail = required("FULLSTACK_E2E_ADMIN_EMAIL");
const adminPassword = required("FULLSTACK_E2E_ADMIN_PASSWORD");
const adminUserId = required("FULLSTACK_E2E_ADMIN_USER_ID");
const feedbackAdminEmail = required("FULLSTACK_E2E_FEEDBACK_ADMIN_EMAIL");
const feedbackAdminPassword = required("FULLSTACK_E2E_FEEDBACK_ADMIN_PASSWORD");
const feedbackAdminUserId = required("FULLSTACK_E2E_FEEDBACK_ADMIN_USER_ID");
/** #458: a non-admin of its own, so no account is shared across parallel spec files. */
const memberEmail = required("FULLSTACK_E2E_MEMBER_EMAIL");
const memberPassword = required("FULLSTACK_E2E_MEMBER_PASSWORD");
const memberUserId = required("FULLSTACK_E2E_MEMBER_USER_ID");
/**
 * PJ-01 / #976: an organization administrator for project creation (legacy fixture identifiers retained).
 * Neither the consultant nor the admin fits: `admin` is explicitly barred from creating
 * (contract U-4 ruled A, same direction as D-18 "an admin is not a superuser").
 * See the fixture for why this is a fifth account instead of a promotion of an existing one.
 */
const leadEmail = required("FULLSTACK_E2E_LEAD_EMAIL");
const leadPassword = required("FULLSTACK_E2E_LEAD_PASSWORD");
const leadUserId = required("FULLSTACK_E2E_LEAD_USER_ID");
const collaborationLeadEmail = required("FULLSTACK_E2E_COLLABORATION_LEAD_EMAIL");
const collaborationOrgId = required("FULLSTACK_E2E_COLLABORATION_ORG_ID");
const collaborationProjectId = required("FULLSTACK_E2E_COLLABORATION_PROJECT_ID");
const collaborationLeadPassword = required("FULLSTACK_E2E_COLLABORATION_LEAD_PASSWORD");
const collaborationLeadUserId = required("FULLSTACK_E2E_COLLABORATION_LEAD_USER_ID");
const collaborationMemberEmail = required("FULLSTACK_E2E_COLLABORATION_MEMBER_EMAIL");
const collaborationMemberPassword = required("FULLSTACK_E2E_COLLABORATION_MEMBER_PASSWORD");
const collaborationMemberUserId = required("FULLSTACK_E2E_COLLABORATION_MEMBER_USER_ID");
const collaborationAdminEmail = required("FULLSTACK_E2E_COLLABORATION_ADMIN_EMAIL");
const collaborationAdminPassword = required("FULLSTACK_E2E_COLLABORATION_ADMIN_PASSWORD");
const collaborationAdminUserId = required("FULLSTACK_E2E_COLLABORATION_ADMIN_USER_ID");
const collaborationEnabled = [process.env.ENABLE_AIDT_MODULE, process.env.ENABLE_PROJECT_MEMBER_CHAT].some(value => value === "1" || value === "true");
/** #552: a real `security-reviewer`. See the fixture for why none of the other three fits. */
const securityReviewerEmail = required("FULLSTACK_E2E_SECURITY_REVIEWER_EMAIL");
const securityReviewerPassword = required("FULLSTACK_E2E_SECURITY_REVIEWER_PASSWORD");
const securityReviewerUserId = required("FULLSTACK_E2E_SECURITY_REVIEWER_USER_ID");
/**
 * F192（#598）之后：`skill-review-gate.spec.ts` 走完整条门禁的那一个，与反证 C 用的
 * 「一直停在草稿」那一个。原来由用例现场经「完全新建」面板建出来，那条入口已被
 * F192 冻结（`POST /skills` 恒 410）——理由见下面 #552 种子块与 fixture 里的说明。
 */
const reviewedSkillName = required("FULLSTACK_E2E_REVIEWED_SKILL_NAME");
const draftOnlySkillName = required("FULLSTACK_E2E_DRAFT_ONLY_SKILL_NAME");
/** #435: the one agent core-loop step 8b actually RUNS. See the fixture for the two-worlds note. */
const agentId = required("FULLSTACK_E2E_AGENT_ID");
const agentDisplayName = required("FULLSTACK_E2E_AGENT_NAME");
const agentModelProvider = required("FULLSTACK_E2E_AGENT_MODEL_PROVIDER");
const agentModelId = required("FULLSTACK_E2E_AGENT_MODEL_ID");
// Reject an invalid explicit profile before any database creation/reset.
const fixtureAgentInstructions = fullstackAgentInstructions(process.env.FULLSTACK_E2E_AGENT_INSTRUCTIONS_PROFILE);
/** #467: the one **enabled** Skill core-loop step 8a mounts. See the fixture for why it is seeded. */
const mountableSkillId = required("FULLSTACK_E2E_MOUNTABLE_SKILL_ID");
const mountableSkillName = required("FULLSTACK_E2E_MOUNTABLE_SKILL_NAME");
/** #493: the one **published** template and the one **active** agenda segment step 8c uses. */
const boundTemplateKey = required("FULLSTACK_E2E_BOUND_TEMPLATE_KEY");
const boundTemplateName = required("FULLSTACK_E2E_BOUND_TEMPLATE_NAME");
const agendaSegmentId = required("FULLSTACK_E2E_AGENDA_SEGMENT_ID");
const agendaSegmentTitle = required("FULLSTACK_E2E_AGENDA_SEGMENT_TITLE");

ensureDatabase();
await migrateOnce();
await resetOrgs(orgId, collaborationOrgId);
await asOwner(async (client) => {
  await client.query(
    "DELETE FROM credentials WHERE user_id = ANY($1::text[]) OR email = ANY($2::text[])",
    [
      [userId, adminUserId, memberUserId, securityReviewerUserId, leadUserId, feedbackAdminUserId, brainUserId, brainPublicationUserId, tasksUserId, collaborationLeadUserId, collaborationMemberUserId, collaborationAdminUserId],
      [email, adminEmail, memberEmail, securityReviewerEmail, leadEmail, feedbackAdminEmail, brainEmail, brainPublicationEmail, tasksEmail, collaborationLeadEmail, collaborationMemberEmail, collaborationAdminEmail],
    ],
  );
});
const fixture = await seedOrg({ orgId, projectId, teamNames: ["fullstack"], groupNames: ["gate"] });
if (collaborationEnabled) await seedOrg({ orgId: collaborationOrgId, projectId: collaborationProjectId, teamNames: [], groupNames: [], projectKind: "general" });
await asApp(orgId, (client) => client.query(
  "UPDATE projects SET name = $1 WHERE id = $2 AND org_id = $3",
  [projectName, projectId, orgId],
));
await addOrgMember(orgId, tasksUserId, "consultant", fixture.teams.fullstack ?? null);
await addProjectMember(orgId, projectId, tasksUserId, "facilitator", null, true);

await addOrgMember(orgId, userId, "consultant", fixture.teams.fullstack ?? null);
await addProjectMember(orgId, projectId, userId, "facilitator", null, true);

await addOrgMember(orgId, adminUserId, "admin", null);
// #5766 tests admin feedback from real chat. Org admin alone grants neither project
// writes nor visibility of the team-only mounted skill. Supply those prerequisites
// to a separate account; never broaden the original admin's negative-test scope.
await addOrgMember(orgId, feedbackAdminUserId, "admin", fixture.teams.fullstack ?? null);
await addProjectMember(orgId, projectId, feedbackAdminUserId, "facilitator", null, false);
// Project-creation actor: administrator in the active two-role model.
// Keep the existing absence of preassigned project membership for this scenario.
await addOrgMember(orgId, leadUserId, "admin", null);
await addOrgMember(orgId, memberUserId, "consultant", fixture.teams.fullstack ?? null);
// Dedicated disposable accounts only; preserve all established fixture roles.
if (collaborationEnabled) {
  await addOrgMember(collaborationOrgId, collaborationLeadUserId, "admin", null);
  await addOrgMember(collaborationOrgId, collaborationMemberUserId, "consultant", null);
  await addOrgMember(collaborationOrgId, collaborationAdminUserId, "admin", null);
}
// #552: the security reviewer lives in the SAME team as the submitter, otherwise the
// `team-only` Skill would be invisible to him and the assertion would go red on a 404
// instead of on `REVIEWER_FUNCTION_MISMATCH` -- red, but not for the right reason.
await addOrgMember(orgId, securityReviewerUserId, "consultant", fixture.teams.fullstack ?? null);

// The voice journey uses the facilitator wallet. Seed it separately from the canvas admin.
// @global-scope-fixture table:credit_wallets: funds smoke-test accounts in the isolated database.
await asOwner(client => client.query(
  "INSERT INTO credit_wallets(owner_type, owner_id, balance) VALUES ('user', $1, 20000000) ON CONFLICT (owner_type, owner_id) DO UPDATE SET balance = EXCLUDED.balance",
  [userId],
));

// Workshop guide turns run under the main project lead and the collaboration member.
if (process.env.FULLSTACK_E2E_FUND_AIDT_LEAD === "1") await asOwner(client => client.query(
  "INSERT INTO credit_wallets(owner_type, owner_id, balance) VALUES ('user', $1, 20000), ('user', $2, 20000) ON CONFLICT (owner_type, owner_id) DO NOTHING",
  [leadUserId, collaborationMemberUserId],
));

// Canvas simulation and feedback use real Credit admission with separate seeded admins.
await asOwner(client => client.query(
  "INSERT INTO credit_wallets(owner_type, owner_id, balance) VALUES ('user', $1, 20000), ('user', $2, 20000) ON CONFLICT (owner_type, owner_id) DO NOTHING",
  [adminUserId, feedbackAdminUserId],
));

// The deterministic voice supplier still needs an explicit financial tariff:
// mandatory accounting cannot be bypassed by the smoke fixture's quota flags.
// Global price fixture setup uses only the isolated migration owner; app_rw remains read-only.
await asOwner(async client => {
  await client.query(`INSERT INTO credit_global_native_tariffs
    (model_provider,model_id,unit,quantum,hundredths_per_quantum,version)
    VALUES('fullstack-loopback-asr','loopback-transcribe','millisecond',1000,1,'fullstack-asr-v1') ON CONFLICT DO NOTHING`);
});

const hasher = new BcryptPasswordHasher();
const tasksPasswordHash = await hasher.hash(tasksPassword);
const passwordHash = await hasher.hash(password);
// Keep concurrent model/ASR scenarios from reserving the same personal wallet.
for (const actor of isolatedCreditActors) {
  await addOrgMember(orgId, actor.userId, "consultant", fixture.teams.fullstack ?? null);
  await addProjectMember(orgId, projectId, actor.userId, "facilitator", null, true);
  await asOwner(async client => {
    await client.query(
      "INSERT INTO credentials (user_id, email, display_name, password_hash, email_verified_at) VALUES ($1,$2,$3,$4,now()) ON CONFLICT (user_id) DO UPDATE SET email=EXCLUDED.email, password_hash=EXCLUDED.password_hash",
      [actor.userId, actor.email, actor.name, passwordHash],
    );
    await client.query(
      "INSERT INTO credit_wallets(owner_type, owner_id, balance) VALUES ('user', $1, 20000) ON CONFLICT (owner_type, owner_id) DO UPDATE SET balance=EXCLUDED.balance",
      [actor.userId],
    );
  });
}
const adminPasswordHash = await hasher.hash(adminPassword);
const feedbackAdminPasswordHash = await hasher.hash(feedbackAdminPassword);
const memberPasswordHash = await hasher.hash(memberPassword);
const securityReviewerPasswordHash = await hasher.hash(securityReviewerPassword);
const leadPasswordHash = await hasher.hash(leadPassword);
await asOwner(async (client) => {
  await client.query(
    `INSERT INTO credentials (user_id, email, display_name, password_hash, email_verified_at)
     VALUES ($1,$2,$3,$4,now()), ($5,$6,$7,$8,now()), ($9,$10,$11,$12,now()), ($13,$14,$15,$16,now()),
            ($17,$18,$19,$20,now()), ($21,$22,$23,$24,now()), ($25,$26,$27,$28,now())`,
    [
      userId, email, "Fullstack E2E", passwordHash,
      adminUserId, adminEmail, "Fullstack E2E admin", adminPasswordHash,
      memberUserId, memberEmail, "Fullstack E2E member", memberPasswordHash,
      securityReviewerUserId, securityReviewerEmail, "Fullstack E2E security reviewer",
      securityReviewerPasswordHash,
      leadUserId, leadEmail, "Fullstack E2E lead", leadPasswordHash,
      feedbackAdminUserId, feedbackAdminEmail, "Fullstack E2E feedback admin", feedbackAdminPasswordHash,
      tasksUserId, tasksEmail, "Fullstack E2E tasks", tasksPasswordHash,
    ],
  );
});

if (collaborationEnabled) {
  const collaborationLeadHash = await hasher.hash(collaborationLeadPassword);
  const collaborationMemberHash = await hasher.hash(collaborationMemberPassword);
  const collaborationAdminHash = await hasher.hash(collaborationAdminPassword);
  await asOwner(client => client.query(
    `INSERT INTO credentials (user_id,email,display_name,password_hash,email_verified_at)
     VALUES ($1,$2,$3,$4,now()),($5,$6,$7,$8,now()),($9,$10,$11,$12,now())`,
    [collaborationLeadUserId,collaborationLeadEmail,"Collaboration lead",collaborationLeadHash,
     collaborationMemberUserId,collaborationMemberEmail,"Collaboration member",collaborationMemberHash,
     collaborationAdminUserId,collaborationAdminEmail,"Collaboration admin nonmember",collaborationAdminHash],
  ));
}

/**
 * 🟢 #552 —— **谁能审**（`skill_reviewer_functions`，I-5）。
 *
 * ## 这里种的是前置条件，不是被断言的东西
 *
 * 与 #467 种一条**已启用的 skill** 恰好相反：那条当年必须种，因为不存在任何产品路径能
 * 启用一个 skill；#552 补的就是那条路径，所以扫描 → 提交 → 批准仍然是用例现场的事，
 * 种了就等于把结论预置掉（见下面 skill_contracts 那个种子块头注：只种到「草稿」）。
 *
 * 「职能由组织管理员指派」（契约 `ReviewerFunction` 逐字：**不是自助申领**），而指派动作
 * 属 identity/auth 域、本束不建那个操作。⇒ 在系统里它只能来自组织管理，用例造不出来，
 * 只能种。这与 #493 种「已发布模板 ＋ active 环节」是同一类前置条件。
 *
 * ## ⚠ 提交人自己也是方法论审核人，这是刻意的
 *
 * 否则「自己审自己」会落在 `REVIEWER_FUNCTION_MISMATCH`（你根本没职能）上，而 I-4 要断言的
 * 是 `SELF_REVIEW_FORBIDDEN`（你有职能，但不能审自己这一份）。两码分开正是 A4 的要求，
 * 而种子决定了断言能不能碰到那条分支。
 * ⚠ 同时存在**第二位**方法论审核人（member），所以自审落 `SELF_REVIEW_FORBIDDEN` 而不是
 *   `NO_SECOND_REVIEWER` —— 后者是「组织配置问题」，不是本条要验的东西。
 */
await asApp(orgId, async (client) => {
  await client.query(
    `INSERT INTO skill_reviewer_functions (org_id, principal_id, reviewer_function, assigned_by)
     VALUES ($1,$2,'methodology-reviewer',$5),
            ($1,$3,'methodology-reviewer',$5),
            ($1,$4,'security-reviewer',$5)
     ON CONFLICT (org_id, principal_id)
       DO UPDATE SET reviewer_function = EXCLUDED.reviewer_function`,
    [orgId, userId, memberUserId, securityReviewerUserId, adminUserId],
  );
});

/**
 * 🟡 #552 / **F192**（issue #598，2026-08-16 签核）—— `skill-review-gate.spec.ts` 要用的
 * 两份 team-only **草稿**。
 *
 * ## 为什么现在要种，此前不种
 *
 * 这两行原来由用例现场经 `/skill` 的「完全新建」面板建出来，一行都不预置——种到「已启用」
 * 才会把被断言的结论预置掉，但种到「草稿」不会：草稿只是扫描/提交/审核这条链路的起点，
 * 链路本身（`SkillReviewController` 的 scan/submit/review）一步都不在这里代劳。
 *
 * F192 冻结了「完全新建」面板与 `POST /skills`（恒 410，`SkillDraftWritePathFrozen`）之后，
 * 「用例现场经 UI 建草稿」这条路走不通了——不是这条 spec 的断言错了，是它依赖的创建入口
 * 被另一条 feature 关掉了。改为在这里直接写与 `saveDraft`
 * （`infrastructure/skill/pg-skill-contract-repository.ts`）落库同形的两行：
 * `status='草稿'`、`current_version_id=NULL`（草稿版本不是生效版本）、
 * `skill_contract_versions.state='草稿'`。
 *
 * ⚠ `created_by`／版本的 `created_by` 都钉死为 `userId`（下面第一条测试登录用的提交人
 *   账号）——这是「自己审自己 ⇒ `SELF_REVIEW_FORBIDDEN`」等断言成立的前提，换成种子写
 *   不能换掉这一点。
 * ⚠ `team-only` 归 `fullstack` 团队，与 `mountableSkillId`（#467）同一个理由：
 *   `skill-create-smoke.spec.ts` 断言**管理员**打开目录看到真实空态，管理员不属于任何
 *   团队 ⇒ 这两行对他都不可见，那条断言原样成立。
 * ⚠ 两个契约都是「干净」的（`dataScope` 空、`readsRawTranscript=false`）——与
 *   `createTeamOnlySkill` 此前直接在 UI 里填的值同型，理由见该 helper 旧注：非空范围会
 *   在扫描/越权检查上先红，走不到 #552 真正要考验的双重门禁。
 */
{
  const reviewedSkillId = `skill-contract-reviewed-${orgId}`;
  const reviewedVersionId = `${reviewedSkillId}-v1`;
  const draftOnlySkillId = `skill-contract-draft-only-${orgId}`;
  const draftOnlyVersionId = `${draftOnlySkillId}-v1`;
  const reviewGateTeamId = fixture.teams.fullstack;
  if (!reviewGateTeamId) throw new Error("fixture.teams.fullstack is required for #552 draft seed");
  const { createHash } = await import("node:crypto");
  const promptTemplate = "对 {{hypotheses}} 按 {{criteria}} 排序";
  const inputSchema = '{"type":"object","properties":{"hypotheses":{"type":"array"}}}';
  const outputSchema = '{"type":"object","properties":{"ranked":{"type":"array"}}}';
  const fallbackDeclaration = "信息不足时明确说明缺什么，不臆造";
  const contentHash = createHash("sha256")
    .update(promptTemplate + inputSchema + outputSchema)
    .digest("hex");
  await asApp(orgId, async (client) => {
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    for (const [skillId, versionId, name] of [
      [reviewedSkillId, reviewedVersionId, reviewedSkillName],
      [draftOnlySkillId, draftOnlyVersionId, draftOnlySkillName],
    ] as const) {
      await client.query(
        `INSERT INTO skill_contracts
           (id, org_id, name, duty, source, status, visibility, owner_team_id,
            current_version_id, archived, created_by)
         VALUES ($1,$2,$3,'把一组假设按给定标准排序并给出理由','自建','草稿','team-only',$4,
                 NULL,false,$5)
         ON CONFLICT (id) DO NOTHING`,
        [skillId, orgId, name, reviewGateTeamId, userId],
      );
      await client.query(
        `INSERT INTO skill_contract_versions
           (id, org_id, skill_id, version_number, state, prompt_template, input_schema,
            output_schema, data_scope, reads_raw_transcript, fallback_declaration,
            model_ref, content_hash, created_by)
         VALUES ($1,$2,$3,1,'草稿',$4,$5,$6,'[]'::jsonb,false,$7,'model-default',$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [versionId, orgId, skillId, promptTemplate, inputSchema, outputSchema,
          fallbackDeclaration, contentHash, userId],
      );
      // 草稿不进可绑定池 ⇒ 与 `saveDraft` 同形：`enabled=false`。
      await client.query(
        `INSERT INTO capability_listings
           (id, org_id, kind, name, scope, owner_team_id, enabled, endpoint)
         VALUES ($1,$2,'skill',$3,'team-only',$4,false,NULL)
         ON CONFLICT (id) DO NOTHING`,
        [skillId, orgId, name, reviewGateTeamId],
      );
    }
  });
}

/**
 * #435 —— 核心闭环第 8b 步要用的**可运行 Agent**。
 *
 * ## 为什么必须写两组表
 *
 * 「能被 chat 跑起来」与「在编制面板里看得见」在本仓是两张**互不 JOIN** 的网：
 *
 *   · `agents` + `agent_versions` —— `PgPublishedAgentReader.resolvePublished`
 *     （`src/infrastructure/chat/pg-chat-message-command-repository.ts:159-190`）
 *     只读这两张，条件是 `agents.status='enabled'`、`published_version_id` 指向
 *     一条 `published_at IS NOT NULL` 的版本。缺了它 →
 *     `POST /chat/threads/:id/messages` 返回 422 `AGENT_NOT_FOUND`。
 *   · `org_agents` —— 编制面板（`src/infrastructure/chat/pg-chat-repository.ts:343-361`）
 *     与 `updateAgentRoster` 的作用域检查（同文件 :396-402）读它。缺了它 →
 *     用例连把 agent 挂进线程编制都做不到，下拉框恒为「没有可选 Agent」。
 *
 * 线程级的 `chat_thread_agents` **刻意不种**：8b 的线程是用例现场新建的，
 * 由用例自己走 `chat-roster-add-*` 挂载。那一步顺带证明了编制写路径是活的。
 *
 * ## 与 `capability_listings` 的区别（别再搞混第三张网）
 *
 * `/admin/agent` 界面写的是 `capability_listings`，那是**目录**。它既不让 agent
 * 能跑，也不让它出现在编制面板里。下面**没有**写 capability_listings，
 * 理由与本文件末尾 #458 那段一致：预置它会让「新建真的生效了吗」那条断言空转。
 *
 * ## model_provider 为什么必须是外部传进来的
 *
 * 它被**钉进 run 快照**，执行时与 `KERNEL_MODEL_PROVIDER` 做全等比较，不等就
 * `MODEL_PROVIDER_NOT_CONFIGURED`（`src/infrastructure/agent-run/configured-model-provider.ts:66-73`）。
 * 唯一事实源在 `apps/web/e2e/fullstack-smoke-fixture.ts`，由 playwright config
 * 同时下发给本脚本和 API 进程。这里写死字面量 = 把同一事实抄第二份。
 */
{
  const agentVersionId = `${agentId}-v1`;
  const instructions = fixtureAgentInstructions;
  const { createHash } = await import("node:crypto");
  const instructionDigest = createHash("sha256").update(instructions).digest("hex");
  await asOwner(async (client) => {
    await client.query(
      `INSERT INTO organizations (id, name, kind) VALUES ('org-platform', 'Platform', 'organization') ON CONFLICT (id) DO NOTHING`,
    );
  });
  await asApp(orgId, async (client) => {
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [adminUserId]);
    await client.query(
      `INSERT INTO agents (id,org_id,stable_name,name,status,publish_state,visibility,creator_id,created_at,updated_at)
       VALUES ($1,$2,$5,$3,'enabled','运行中','全组织可用',$4,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      // The echo fixture serves the general-assistant mounted-Skill journeys, not an authored role.
      [agentId, orgId, agentDisplayName, adminUserId, agentDefaults.DEFAULT_AGENT_STABLE_NAME],
    );
    await client.query(
      `INSERT INTO agent_versions
         (id,org_id,agent_id,semantic_label,instruction_digest,instructions,
          skill_version_ids,model_provider,model_id,tool_policy,creator_id,created_at,published_at)
       VALUES ($1,$2,$3,'1.0.0',$4,$5,'{}'::text[],$6,$7,'[]'::jsonb,$8,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [agentVersionId, orgId, agentId, instructionDigest, instructions,
        agentModelProvider, agentModelId, adminUserId],
    );
    await client.query(
      "UPDATE agents SET published_version_id = $1 WHERE id = $2 AND org_id = $3",
      [agentVersionId, agentId, orgId],
    );
    // 编制面板的可见性来源。`abbr`/`duty` 非空即可，面板只把它们显示出来。
    // ⚠ 保留（无害的遗留写入）——#619 起编制的合法性判据已改读 `capability_listings`
    //   （见下一条 INSERT），这条不再被任何代码读取，留着只是不必要地动这个脚本。
    await client.query(
      `INSERT INTO org_agents (org_id,agent_id,abbr,name,duty)
       VALUES ($1,$2,'CL',$3,'core-loop smoke')
       ON CONFLICT (org_id,agent_id) DO NOTHING`,
      [orgId, agentId, agentDisplayName],
    );
    // #619：`chat_thread_agents` 的合法性判据（`AGENT_OUT_OF_SCOPE` + 建库触发器）
    // 改读 `capability_listings（kind='agent', enabled=true）`——这条是真正生效的那条。
    await client.query(
      `INSERT INTO capability_listings (id,org_id,kind,name,scope,enabled,abbr,duty)
       VALUES ($1,$2,'agent',$3,'org-wide',true,'CL','core-loop smoke')
       ON CONFLICT (id) DO NOTHING`,
      [agentId, orgId, agentDisplayName],
    );
    // Catalog ownership RLS (20261212010000_restore_catalog_ownership.sql) requires an internal
    // publication row for org members other than creator_id to resolve the default assistant.
    await client.query(
      `INSERT INTO ai_catalog_publications
         (kind, entity_id, version_id, publisher_org_id, audience, target_org_ids, published_by)
       VALUES ('agent', $1, $2, $3, 'internal', '{}', $4)
       ON CONFLICT DO NOTHING`,
      [agentId, agentVersionId, orgId, adminUserId],
    );
  });
}

/**
 * #467 —— 第 8a 步要挂载的那个 **已启用** Skill。
 *
 * ⚠ 种的是**前置条件**（本组织有一个可挂载的 skill），与上面 #435 种 `agents` /
 *   `org_agents` 完全同型。挂载与卸载这两个动作由用例现场做：`thread_skill_mounts`
 *   **一行都不种**，所以「挂载没生效」时第 8a 步照样红。
 *
 * ⚠ 为什么不能让用例自己建：`skill.controller.ts` 逐字没有启用路由
 *   （`SKILLS_FORBIDDEN_ROUTES` 禁 `POST /skills/:id/enable`），而 `草稿 → 已启用`
 *   只能由 `reviewSkillVersion` 产生，那条用例**今天没有 HTTP 边界**。
 *   ⇒ 目前不存在任何产品路径能造出一个「已启用」的 skill。这是已上报的真实缺口。
 *
 * ⚠ `current_version_id` **必须**指向下面那条版本行：`mountSkillToThread` 把它钉进
 *   `ThreadSkillMount.versionId`，而 controller 对 `currentVersionId === null` 折成
 *   `SKILL_NOT_FOUND`（挂上去就说不出「当时挂的是哪一版」）。
 *
 * ⚠ **`team-only` 归 `fullstack` 团队，不是 `org-wide`**，而这不是随手选的：
 *   `skill-create-smoke.spec.ts:94` 逐字断言管理员打开目录时 `skill-catalog-empty`
 *   可见（「种子没有预置声明式契约 skill，界面不生成示例」）——那是一条**反空转**
 *   断言，不许为了让本条种子进去而放宽它。管理员是 `addOrgMember(…, "admin", null)`，
 *   **不属于任何团队**，而 `decide()`（`domain/identity/permission-decision.ts:98`）
 *   对 `team-only` 要求 `org.teamId === scope.ownerTeamId`，且**管理员不是超级用户**
 *   （同文件 `ADMIN_NOT_SUPERUSER`）。⇒ 这条 skill 对管理员不可见，那条空态断言原样成立；
 *   对本项目的引导师（team=fullstack）可见，第 8a 步挂得上。
 *   两条断言各自考验的东西都没有被削弱，而且这条种子更贴近真实形态：
 *   一个团队自己的 skill，而不是全组织广播的示例。
 */
{
  const versionId = `${mountableSkillId}-v1`;
  const mountableSkillTeamId = fixture.teams.fullstack;
  if (!mountableSkillTeamId) throw new Error("fixture.teams.fullstack is required for #467 seed");
  const { createHash } = await import("node:crypto");
  const promptTemplate = "把讨论拆成 MECE 的假设树。";
  const contentHash = createHash("sha256").update(promptTemplate).digest("hex");
  await asApp(orgId, async (client) => {
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [adminUserId]);
    await client.query(
      `INSERT INTO skill_contracts
         (id, org_id, name, duty, source, status, visibility, owner_team_id,
          current_version_id, archived, created_by)
       VALUES ($1,$2,$3,'把讨论拆成 MECE 的假设树','自建','已启用','team-only',$4,$5,false,$6)
       ON CONFLICT (id) DO NOTHING`,
      [mountableSkillId, orgId, mountableSkillName, mountableSkillTeamId, versionId, adminUserId],
    );
    await client.query(
      `INSERT INTO skill_contract_versions
         (id, org_id, skill_id, version_number, state, prompt_template, input_schema,
          output_schema, data_scope, reads_raw_transcript, fallback_declaration,
          model_ref, content_hash, created_by)
       VALUES ($1,$2,$3,1,'已生效',$4,'{}','{}','[]'::jsonb,false,'不确定时明说不确定',
               'fullstack-loopback/loopback-echo',$5,$6)
       ON CONFLICT (id) DO NOTHING`,
      [versionId, orgId, mountableSkillId, promptTemplate, contentHash, adminUserId],
    );
  });
}

/**
 * 🟡 #466 —— 核心闭环第 7 步「会话内录音」的**两个前置条件**。
 *
 * ## ① 保留期（`retention_policies`）
 *
 * `startRecording` 在开始时就解析生效保留期，解析不出来一律
 * `RETENTION_POLICY_MISSING` 并**拒绝开始** —— E5 的 fail-closed，
 * `pg-recording-repository.ts` 的 `retentionResolver` 里写着「不发明常量」。
 * 而 `resolvedFrom: "org"` 今天不可达（schema 里没有组织级天数，已登记为缺口），
 * 所以唯一能让录音开始的路是给项目配一条 override。这是**配置**，不是绕过门禁：
 * 门禁照常判定，只是这个项目确实有保留期。
 *
 * ## ② 授权矩阵（`recording_consent_cells`）—— ⚠ 这是一个真实缺口
 *
 * `blocksStart` 要求**每个在场者的每一项**都是 `granted`，缺行按 0 算。
 * 而契约里**没有任何写授权格子的操作**（#465 的迁移文件头逐字写着这件事），
 * 也就是说**这套系统今天不存在任何产品路径能让一个人完成录音授权**。
 * 与 #467 的「没有产品路径能把 skill 变成已启用」是同型缺口，随 #466 上报。
 *
 * 于是第 7 步的形状被这个缺口决定了：
 *
 *   · **线程必须预置**（`FULLSTACK_E2E_RECORDING_THREAD_ID`）。授权格子按
 *     `source_ref_id` 存，而用例现场新建的线程 id 在种子跑的时候还不存在 ——
 *     没有第二种办法。
 *   · **录音本身一行都不种。** `recording_sessions` / `recording_tracks` /
 *     `recording_segments` 全部由用例现场走真实链路产生。所以「开始录音没生效」
 *     「转录没落库」时第 7 步照样红。
 *
 * ⚠ **不得**为了省掉这段种子去放宽 `blocksStart` 的判定。那条门禁是
 *   「任一在场者的任一项为 pending ⇒ 那一路不采集」的唯一落点。
 */
{
  const recordingThreadId = required("FULLSTACK_E2E_RECORDING_THREAD_ID");
  const recordingThreadTitle = required("FULLSTACK_E2E_RECORDING_THREAD_TITLE");
  await asApp(orgId, async (client) => {
    await client.query(
      `INSERT INTO retention_policies (project_id, org_id, material_days, updated_by)
       VALUES ($1,$2,180,$3)
       ON CONFLICT (project_id) DO UPDATE SET material_days = EXCLUDED.material_days`,
      [projectId, orgId, adminUserId],
    );
    await client.query(
      // `plenary` = 全场（项目内全员可见）。取自契约 `ChatVisibility`，
      // 不是随手选：`member-private` / `group-shared` 会把这条线程的可见性
      // 绑到组关系上，而第 7 步验的是录音，不该顺带引入一个组可见性变量。
      // `title_source = 'user'`：这条线程的标题是种子固定的（下游断言按它找线程），
      // 不是「还没起名」——不标住它，自动命名会在会话走到阶梯档位时把它改掉。
      `INSERT INTO chat_threads
         (id, org_id, project_id, visibility_scope, title, created_by, title_source)
       VALUES ($1,$2,$3,'plenary',$4,$5,'user')
       ON CONFLICT (id) DO NOTHING`,
      [recordingThreadId, orgId, projectId, recordingThreadTitle, userId],
    );
    /**
     * 一条消息 —— **转录的锚点**，不是装饰。
     *
     * 已签 recording 束的 I-1（`ANCHOR_RULES.thread === "message"`）要求
     * `thread` 载体的段落必须锚在一条消息上，且不得携带时间码。没有消息的会话
     * 因此**录不了**（`ANCHOR_MISSING`）—— 实测红过一次。
     *
     * ⚠ 种的仍然是**前置条件**：录音会话、音轨、转写段一行都不种。
     */
    await client.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body)
       VALUES ($1,$2,$3,'human',$4,$5)
       ON CONFLICT (id) DO NOTHING`,
      [`${recordingThreadId}-msg-1`, orgId, recordingThreadId, userId, "录音锚点消息"],
    );
    // 全部授权项 granted，只给**这一个** participant —— `trackPlan` 里也只有他。
    // 项目里的另外两个账号刻意不给：`blocksStart` 只对**在场者**求全，
    // 给所有人发一遍会让「只问在场的人」这条语义在种子里消失。
    //
    // ⚠ **2026-08-06，issue #533 CI 实测抓到（PR #585）：这里原来是字面量
    //   `["record", "transcript", "ai_analysis"]`** —— #465 铺路时在 `blocksStart`
    //   里堵住的那个「穿着数字外衣的枚举基数」，这份种子脚本没有同步：它是
    //   `blocksStart` 判定的**上游数据**，不是判定本身，`recording-consent-single-source
    //   .test.ts` 的扫描器和迁移 CHECK 对账都够不着它。
    //   X-7/XC-18 裁成四项后，`blocksStart` 的基数自动跟到 4（这正是裁决要的行为），
    //   而这份种子仍只种 3 项 ⇒ `fullstack-smoke` 第 7 步在 CI 上从 `data-phase="recording"`
    //   变成 `data-phase="failed"`（`CONSENT_NOT_COMPLETED`，403）。
    //   ⇒ 改为直接读 `C.RecordingConsentItem.options`：种子的项数**恒等于**契约当前的项数，
    //   不会再因为裁决改变项数而重新漂移。
    await client.query(
      `INSERT INTO recording_consent_cells (org_id, source_ref_id, participant_id, item, state)
       SELECT $1, $2, $3, item, 'granted' FROM unnest($4::text[]) AS item
       ON CONFLICT (org_id, source_ref_id, participant_id, item) DO UPDATE SET state = 'granted'`,
      [orgId, recordingThreadId, userId, [...C.RecordingConsentItem.options]],
    );
  });
  process.stdout.write(
    `[fullstack-fixture] recording thread=${recordingThreadId} title=${recordingThreadTitle}\n`,
  );
}

/**
 * 🟡 #493 —— 第 8c 步「**使用**一个 canvas 模板」的两个前置条件。
 *
 * 种的是前置条件，**绑定本身一行都不种**（`canvas_template_bindings` 保持空表）——
 * 与上面 #435 / #467 同型。所以第 8c 步在「绑定没落库」时照样红：`usageCount` 停在 0。
 *
 * ① `published` 模板。绑定的判定只接受 `published`（`domain/canvas/segment-binding.ts`），
 *    而闭环第 4 步在界面上建出来的是**草稿**，发布它要 org admin、用它要项目引导师——
 *    两个身份刻意不是同一个人（`application/canvas/bind-template-to-segment.ts` 文件头）。
 *    ⚠ `builtin=false` / `archived_from=NULL`：`canvas_templates_archived_from_shape`
 *      要求非 archived 行的 `archived_from` 为空。
 *    ⚠ **`team-only` 归 `fullstack` 团队，不是 `org-wide`**，理由与 #467 那条 skill 种子
 *      逐字同型（见 `fullstack-smoke-fixture.ts` 里 `mountableSkillId` 的那段）：
 *      `canvas-template-create-smoke.spec.ts:87` 断言**管理员**打开模板库时
 *      `tpladmin-empty` 可见（「种子刻意没有预置任何模板行」）——那是一条**反空转**断言，
 *      不许为了让本条种子进去而放宽它。管理员 `addOrgMember(…, "admin", null)` 不属于
 *      任何团队，而 `decide()` 对 `team-only` 要求 `org.teamId === ownerTeamId`，且
 *      管理员不是超级用户 ⇒ 这一行对他不可见，那条空态断言原样成立；对本项目的引导师
 *      （team=fullstack）可见，第 8c 步用得上。实测：先写成 `org-wide`，那条断言当场红。
 *
 * ② `active` 议程环节。`GET /projects/:id/overview` 只回 `state='active'` 的那一条
 *    （`pg-project-overview-repository.ts`），它是界面上唯一有真实来源的环节。
 *    ⚠ 这里直接写库，因为**没有任何产品路径能造出一个议程环节**：契约有
 *      `createAgendaSegment`，但全仓没有任何 controller 挂它（`project.controller.ts`
 *      只有 `.../advance`）。这是随 #493 上报的真实缺口，与 #467 那条「没有产品路径
 *      能启用 skill」同型，不是本脚本图省事。
 */
const boundTemplateTeamId = fixture.teams.fullstack;
if (!boundTemplateTeamId) throw new Error("fixture.teams.fullstack is required for the #493 seed");
await asApp(orgId, async (client) => {
  await client.query(
    `INSERT INTO canvas_templates
       (org_id, key, version, display_name, status, archived_from, builtin,
        visibility, owner_team_id, underlying_type, sections)
     VALUES ($1,$2,1,$3,'published',NULL,false,'team-only',$5,'canvas',$4::jsonb)
     ON CONFLICT (org_id, key, version) DO NOTHING`,
    [
      orgId, boundTemplateKey, boundTemplateName,
      JSON.stringify([
        { sectionId: "s1", name: "假设", order: 0, required: false, capacity: null },
        { sectionId: "s2", name: "证据", order: 1, required: false, capacity: null },
      ]),
      boundTemplateTeamId,
    ],
  );
  await client.query(
    `INSERT INTO agenda_segments (id, org_id, workshop_id, ordinal, title, duration, state)
     VALUES ($1,$2,$3,0,$4,45,'active')
     ON CONFLICT (id) DO NOTHING`,
    [agendaSegmentId, orgId, projectId, agendaSegmentTitle],
  );
  /**
   * #1666 收尾（saveAsOrgTemplate 的按钮真栈门控）：`saveAsOrgTemplate`
   * （`apps/api/src/application/templates/save-as-org-template.ts`）在
   * `OrchestrationRepository.load(projectId)` 回 `null` 时恒抛
   * `DEPENDENCY_UNAVAILABLE`——项目要先有一份真实 `project_workflow_orchestration`
   * 才有「另存为组织模板」可另存的内容。种子给的这份编排复用上面刚建的
   * `agendaSegmentId`（同一环节，两张表的外键语义不同：`agenda_segments` 是环节本体，
   * `project_workflow_orchestration.segments` 是编排快照里的一份 `AgendaSegmentRef`
   * 投影，字段形状见 `domain/templates/workflow-orchestration.ts`），
   * 不额外造一个不存在的环节 id。矩阵给三角色各一格，非空但不追求覆盖 F27 的联动语义
   * ——那是另一条门控的范围。
   */
  await client.query(
    `INSERT INTO project_workflow_orchestration
       (project_id, org_id, template_id, template_name, template_source_version, segments, matrix, revision)
     VALUES ($1,$2,$3,$4,2,$5::jsonb,$6::jsonb,'rev-seed-1')
     ON CONFLICT (project_id) DO NOTHING`,
    [
      projectId, orgId, "tpl-seed-fullstack-e2e", "设计思维标准五步",
      JSON.stringify([
        { agendaSegmentId, title: agendaSegmentTitle, addedBy: null, optional: false },
      ]),
      JSON.stringify([
        { cellId: "cell-seed-facilitator", agendaSegmentId, roleKey: "facilitator", content: "开场并主持破冰", canvasTemplateId: null, skillIds: [] },
        { cellId: "cell-seed-groupLead", agendaSegmentId, roleKey: "groupLead", content: "带组内讨论", canvasTemplateId: null, skillIds: [] },
        { cellId: "cell-seed-member", agendaSegmentId, roleKey: "member", content: "参与讨论并记录", canvasTemplateId: null, skillIds: [] },
      ]),
    ],
  );
});

// ⚠ 刻意**没有**预置任何 capability_listings 行。#458 的浏览器门控要证的正是
// 「界面新建出来的那一条真的落进了 PostgreSQL」——先塞一条进去，
// 那条断言就会在「新建根本没生效」时照样绿。
await addBrowserArtifact({
  orgId, id: artifactId, projectId, source: "upload", title: sentinelFile,
  ingestionStatus: "READY", creator: { kind: "user", id: userId },
  text: `unique sentinel ${sentinelFile}`, sizeBytes: 387, mime: "text/markdown",
});
const boardSource = new TextEncoder().encode('```mermaid\nflowchart TD\n    artifact_node["Chat Mermaid node"]\n```\n');
await addBrowserArtifact({
  orgId, id: boardArtifactId, projectId, source: "ai-generated", title: "Chat Mermaid Board fixture",
  ingestionStatus: "READY", creator: { kind: "user", id: userId },
  text: "Chat Mermaid node", sizeBytes: boardSource.byteLength, mime: "text/markdown",
  contentHash: createHash("sha256").update(boardSource).digest("hex"),
});
const boardObjectKey = `${orgId}/artifacts/${boardArtifactId}/v1/${boardArtifactId}-v1`;
const boardObjects = new FsObjectStore(objectStoreRoot());
try {
  await boardObjects.putOnce(boardObjectKey, boardSource, "text/markdown");
} catch (error) {
  if (!(error instanceof ObjectExistsError)) throw error;
  const existing = await boardObjects.get(boardObjectKey);
  if (!existing || !Buffer.from(existing).equals(Buffer.from(boardSource))) throw error;
}
// Board AI operation E2E uses a pre-registered immutable runtime identity. Product callers
// have no write grant on this registry; only the controlled fixture owner seeds it.
await asOwner(client=>client.query(`INSERT INTO whiteboard_actor_identities(org_id,actor_id,kind,delegated_by,scopes,model_snapshot,skill_snapshot,enabled) VALUES($1,$2,'ai',$3,$4,'loopback/e2e','board-cluster-e2e',true) ON CONFLICT(org_id,actor_id) DO UPDATE SET delegated_by=EXCLUDED.delegated_by,scopes=EXCLUDED.scopes,model_snapshot=EXCLUDED.model_snapshot,skill_snapshot=EXCLUDED.skill_snapshot,enabled=true`,[orgId,agentId,userId,['board:read','board:write','artifact:read','board:present']]));

await seedChatPublicShare(orgId,userId);
await seedEntityLocalizationFixture();

process.stdout.write(`[fullstack-fixture] db=${required("WORKSPACEX_DB")} project=${projectId} sentinel=${sentinelFile}\n`);

// #6171: separate consultant identity, no personal memories or project grants.
// Credentials are global; only the fixture owner inserts this isolated actor.
const brainPasswordHash = await hasher.hash(required("FULLSTACK_E2E_BRAIN_PASSWORD"));
await addOrgMember(orgId, brainUserId, "consultant", null);
await asOwner((client) => client.query(
  "INSERT INTO credentials(user_id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())",
  [brainUserId, brainEmail, "Brain read-only fixture", brainPasswordHash],
));
const brainPublicationHash = await hasher.hash(required("FULLSTACK_E2E_BRAIN_PUBLICATION_PASSWORD"));
await addOrgMember(orgId, brainPublicationUserId, "admin", null);
await asOwner((client) => client.query(
  "INSERT INTO credentials(user_id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())",
  [brainPublicationUserId, brainPublicationEmail, "Organization memory journey", brainPublicationHash],
));
await seedWorkflowRunsI18n({
  orgId: required("FULLSTACK_E2E_WORKFLOW_RUNS_ORG_ID"), projectId: required("FULLSTACK_E2E_WORKFLOW_RUNS_PROJECT_ID"),
  userId: required("FULLSTACK_E2E_WORKFLOW_RUNS_USER_ID"), email: required("FULLSTACK_E2E_WORKFLOW_RUNS_EMAIL"),
  password: required("FULLSTACK_E2E_WORKFLOW_RUNS_PASSWORD"), instanceId: required("FULLSTACK_E2E_WORKFLOW_RUNS_INSTANCE_ID"),
  workflowKey: required("FULLSTACK_E2E_WORKFLOW_RUNS_KEY"), goal: required("FULLSTACK_E2E_WORKFLOW_RUNS_GOAL"),
});
// This private UI fixture is optional for other startup lanes (e2e-up uses the shared exporter).
if (process.env.FULLSTACK_ABOUT_ME_FIXTURE) await seedAboutMeI18n(JSON.parse(process.env.FULLSTACK_ABOUT_ME_FIXTURE));
