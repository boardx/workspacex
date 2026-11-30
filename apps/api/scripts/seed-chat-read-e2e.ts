/**
 * Controlled database fixture for issue #405's browser read-path verification.
 *
 * This is deliberately not a product fallback. It runs only when CHAT_E2E_FIXTURE=1,
 * writes a dedicated tenant, and the browser still reads every value through the real
 * login, identity and Chat HTTP controllers.
 */
import { seedChatArtifactConsumer } from "./chat-read-artifact-consumer-fixture";
import { agentDefaults } from "@repo/contracts";
import {seedChatReadAsrCreditTariff} from "./chat-read-asr-credit-fixture";
import { defaultAgentE2eCandidates, defaultAgentE2eIdentity } from "./chat-default-agent-e2e-identity";
import { PgSkillStarterImportRepository } from "../src/infrastructure/skill/pg-skill-starter-import-repository";
import { importChatReadPdfFixture } from "./chat-read-pdf-fixture-import";
import { BcryptPasswordHasher } from "../src/infrastructure/auth/bcrypt-password-hasher";
import {
  addOrgMember,
  addProjectMember,
  asApp,
  asOwner,
  resetOrgs,
  seedOrg,
} from "../tests/support/db";
import { addChatMessage, addChatThread } from "../tests/support/chat-db";
import { addCapability } from "../tests/support/db";
import { createChatWave2FixtureSchema } from "../tests/support/chat-wave2-fixture-schema";
/**
 * 5 点迭代要求第②条的画布模板种子——与 `backfill-canvas-builtin-templates.ts` 同一条
 * 纪律（该脚本文件头「走的是真实 create/publish 用例，不是裸 INSERT」）：写入必须走
 * `PgDatabase` + 真实 application 用例，逐条模拟「组织 admin 在后台点了一次新建、点了
 * 一次发布」，鉴权（`requireTemplateAdmin` = org admin）与状态机全部照走一遍，不给
 * `canvas_templates` 这张不变量复杂的表另开一条裸写路径。
 */
import { appConfig } from "../src/infrastructure/db/pg-config";
import { PgDatabase } from "../src/infrastructure/db/pg-database";
import { PgIdentityRepository } from "../src/infrastructure/identity/pg-identity-repository";
import { PgCanvasTemplateRepository } from "../src/infrastructure/canvas/pg-canvas-template-repository";
import { createTemplate } from "../src/application/canvas/create-template";
import { publishTemplate } from "../src/application/canvas/publish-template";
import { backfillCanvasBuiltinTemplates } from "./backfill-canvas-builtin-templates";
import { toOrgId } from "../src/domain/org-id";
import { materializeArtifact } from "../src/application/artifact/materialize-artifact";
import { uploadArtifact } from "../src/application/files/upload-artifact";
import { createObjectStore } from "../src/infrastructure/storage/create-object-store";
import { PgArtifactRepository } from "../src/infrastructure/artifact/pg-artifact-repository";
import { UuidIdFactory } from "../src/infrastructure/artifact/uuid-id-factory";
import { PgQuarantineRepository } from "../src/infrastructure/files/pg-quarantine-repository";
import { LogSecurityAlert } from "../src/infrastructure/files/log-security-alert";
import { PgProvenanceRepository } from "../src/infrastructure/provenance/pg-provenance-repository";
import { createArtifactIndexingService } from "../src/infrastructure/retrieval/artifact-indexing-service";
import { createArtifactIndexProducer } from "../src/infrastructure/retrieval/artifact-index-producer";

if (process.env.CHAT_E2E_FIXTURE !== "1") {
  throw new Error("CHAT_E2E_FIXTURE=1 is required");
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const password = required("CHAT_E2E_PASSWORD");
const ORG_ID = required("CHAT_E2E_ORG_ID");
const USER_ID = required("CHAT_E2E_USER_ID");
const PROJECT_ID = required("CHAT_E2E_PROJECT_ID");
const THREAD_ID = required("CHAT_E2E_THREAD_ID");
const EMAIL = required("CHAT_E2E_EMAIL");
const AGENT_ID = required("CHAT_E2E_AGENT_ID");
const AGENT_VERSION_ID = `${AGENT_ID}-version-1`;
/**
 * #467：只进**组织 agent 目录**、不进本线程编制的第二个 agent。
 * 「把一个 agent 加进会话」这条用例需要一个当前不在编制里、但服务端认可的 agent；
 * 拿已在编制里的 `AGENT_ID` 去做，什么都不做的实现也会绿。
 */
const CATALOG_ONLY_AGENT_ID = required("CHAT_E2E_CATALOG_ONLY_AGENT_ID");
/**
 * #728 P6/P7 —— 与 `apps/web/e2e/chat-read-fixture.ts` 的 `agentModelProvider`/
 * `agentModelId` 是**同一份事实**，两头都从环境变量读，不各自写一份字面量。
 * `playwright.chat-read.config.ts` 下发这两个变量给本脚本，也下发
 * `KERNEL_MODEL_PROVIDER` 给 API 进程——三处对齐，run 才不会撞上
 * `MODEL_PROVIDER_NOT_CONFIGURED`。
 */
const AGENT_MODEL_PROVIDER = required("CHAT_E2E_AGENT_MODEL_PROVIDER");
const AGENT_MODEL_ID = required("CHAT_E2E_AGENT_MODEL_ID");
/**
 * #728 P6/P7 —— 第二个 agent，走真实 `deep-agent` provider 代码路径（上游是
 * `loopback-deep-agent-provider.ts` 这个确定性替身，不是本脚本里的第三套逻辑）。
 * 见 `chat-read-fixture.ts` 里 `deepAgentModelProvider` 的头注：这个值不是任意
 * 字符串，必须逐字等于 `DEEP_AGENT_PROVIDER_NAME`。
 */
const DEEP_AGENT_ID = required("CHAT_E2E_DEEP_AGENT_ID");
const DEEP_AGENT_VERSION_ID = `${DEEP_AGENT_ID}-version-2`;
const DEEP_AGENT_MODEL_PROVIDER = required("CHAT_E2E_DEEP_AGENT_MODEL_PROVIDER");
const DEEP_AGENT_MODEL_ID = required("CHAT_E2E_DEEP_AGENT_MODEL_ID");
const DEEP_AGENT_DISPLAY_NAME = required("CHAT_E2E_DEEP_AGENT_DISPLAY_NAME");
/**
 * #1310 —— 「agent/skill/context 配置 → chat 出结果」主流程 e2e 的两份**前置条件**。
 * 与上面 agent 那几条同型：种的是「这个组织里有一个可挂载的 skill」「这条线程里有一份
 * 已抽取正文的附件」，**动作本身**（挂载、发问、召回）全部由用例现场做——
 * `thread_skill_mounts` 一行都不种，所以「挂载没生效」时用例照样红。
 */
const MOUNTABLE_SKILL_ID = required("CHAT_E2E_MOUNTABLE_SKILL_ID");
const MOUNTABLE_SKILL_NAME = required("CHAT_E2E_MOUNTABLE_SKILL_NAME");
/**
 * #1559 —— 只存在于这个 skill 的 `SKILL.md` 正文里的哨兵串。
 *
 * 它是「模型**真的**收到了挂载 skill 的内容」这条反证的全部依据：确定性上游
 * (`loopback-model-provider.ts`) 只在自己收到的 system prompt 里真的看到它时，
 * 才把它回显进回复。唯一事实源在 `apps/web/e2e/chat-read-fixture.ts`，由
 * `playwright.chat-read.config.ts` 同时下发给本脚本、上游替身与断言方——三处
 * 各写一份字面量的下场见 `loopback-model-provider.ts` 里 REPLY_PREFIX 那段头注。
 */
const MOUNTABLE_SKILL_SENTINEL = required("CHAT_E2E_MOUNTABLE_SKILL_SENTINEL");
/**
 * 路径矩阵 D4 —— 这个 `stable_name` 此前只写死在本文件里，断言方无从引用；D4 要在
 * 替身收到的**目录块**里找的正是这个字符串，于是它必须与断言方共用同一个事实源
 * （`chat-read-fixture.ts` 的 `mountableSkillStableName`），本仓「同一事实不得声明在
 * 两处」那条纪律。
 */
const MOUNTABLE_SKILL_STABLE_NAME = required("CHAT_E2E_MOUNTABLE_SKILL_STABLE_NAME");
const RETRIEVAL_ATTACHMENT_FILENAME = required("CHAT_E2E_RETRIEVAL_ATTACHMENT_FILENAME");
const RETRIEVAL_EXCERPT = required("CHAT_E2E_RETRIEVAL_EXCERPT");
/**
 * #1324 —— #1310/#1314 复核重构的三条专属线程（见 `chat-read-fixture.ts` 同名字段的头注）：
 * 各自零预置消息，不共享 `THREAD_ID` 那 51 条历史，用例发的第一条消息天然落在第一页。
 */
const SKILL_MOUNT_THREAD_ID = required("CHAT_E2E_SKILL_MOUNT_THREAD_ID");
const CAUSAL_CHECK_THREAD_ID = required("CHAT_E2E_CAUSAL_CHECK_THREAD_ID");
const CONTEXT_CHECK_THREAD_ID = required("CHAT_E2E_CONTEXT_CHECK_THREAD_ID");
const RESTRUCTURE_PROJECT_ID = required("CHAT_E2E_RESTRUCTURE_PROJECT_ID");
/**
 * #1560 P1 e2e —— 图片附件走 VLM、无 key 诚实降级的专属线程。零预置消息，同一套理由
 * 见上面三条 #1324 线程的头注：发出去的第一条消息天然落在第一页，不需要翻页。
 */
const IMAGE_VISION_THREAD_ID = required("CHAT_E2E_IMAGE_VISION_THREAD_ID");
/**

 * #1584 e2e —— 附件预览/下载弹窗的专属线程。原本复用 `IMAGE_VISION_THREAD_ID`，
 * 单独跑没问题，但 `verify:chat-read` 整套跑时与 `chat-attachment-image-vision-
 * extraction.spec.ts` 共写同一条线程互相污染（各自的回复文本混进对方按 message id
 * 定位到的那一行）——同一套「独立线程零预置消息」的道理，见上面 #1324 三条线程头注。
 */
const ATTACHMENT_PREVIEW_THREAD_ID = required("CHAT_E2E_ATTACHMENT_PREVIEW_THREAD_ID");
/**
 * issue #1610 —— `chat-diagram-save-reopen-roundtrip.spec.ts` 的专属线程（见
 * `chat-read-fixture.ts` 同名字段的头注）。零预置消息，同一套 #1324 起确立的隔离惯例。
 */
const DIAGRAM_ROUNDTRIP_THREAD_ID = required("CHAT_E2E_DIAGRAM_ROUNDTRIP_THREAD_ID");
/**
 * context-engine 浏览器 e2e —— 两条专属线程，**不是**零预置消息：L2 滚动摘要与 F190
 * 工具轨迹回喂都要求"早期内容已经被挤出 L1 近端窗口"这个前提成立，下面会为它们各自
 * 灌入足够多的填充消息（见 `pad()`），同 `apps/api/tests/chat/agent-run-context-
 * snapshot.test.ts` / `tool-trace-cross-run-context.test.ts` 两份真库单测的既有手法，
 * 只是这次要让真实浏览器发的那一条消息去触发它。
 */
/** F05 —— chat 键盘可达性专属线程对（见 `chat-read-fixture.ts` 同名字段头注）。 */
const KEYBOARD_THREAD_A_ID = required("CHAT_E2E_KEYBOARD_THREAD_A_ID");
const KEYBOARD_THREAD_B_ID = required("CHAT_E2E_KEYBOARD_THREAD_B_ID");
const L2_CHECK_THREAD_ID = required("CHAT_E2E_L2_CHECK_THREAD_ID");
const L2_EARLY_FACT_CODE_WORD = required("CHAT_E2E_L2_EARLY_FACT_CODE_WORD");
const TOOL_TRACE_CHECK_THREAD_ID = required("CHAT_E2E_TOOL_TRACE_CHECK_THREAD_ID");
const TOOL_TRACE_TOOL_NAME = required("CHAT_E2E_TOOL_TRACE_TOOL_NAME");
const TOOL_TRACE_RESULT_CODE = required("CHAT_E2E_TOOL_TRACE_RESULT_CODE");
/**
 * 5 点迭代要求第②条 —— 真实生产 chat「基于上下文生成可视化」专属线程（见
 * `chat-read-fixture.ts` 同名字段头注：与后台 chat 模拟验的是两条不共享执行路径的链路）。
 */
const CANVAS_GUIDANCE_THREAD_ID = required("CHAT_E2E_CANVAS_GUIDANCE_THREAD_ID");
const CANVAS_TEMPLATE_KEY = required("CHAT_E2E_CANVAS_TEMPLATE_KEY");
const CANVAS_TEMPLATE_DISPLAY_NAME = required("CHAT_E2E_CANVAS_TEMPLATE_DISPLAY_NAME");
const CANVAS_HEADER_FIELD_NAME = required("CHAT_E2E_CANVAS_HEADER_FIELD_NAME");
const CANVAS_SECTION_NAME = required("CHAT_E2E_CANVAS_SECTION_NAME");
const SEED_ADMIN_EMAIL = required("CHAT_E2E_SEED_ADMIN_EMAIL");
const FIRST_VALUE_PROJECT_ID = required("CHAT_E2E_FIRST_VALUE_PROJECT_ID");
const FIRST_VALUE_DOC_FILENAME = required("CHAT_E2E_FIRST_VALUE_DOC_FILENAME");
const FIRST_VALUE_DOC_BODY = required("CHAT_E2E_FIRST_VALUE_DOC_BODY");

/** 撑满字符预算，逼 `trimHistoryToBudget` 把早期轮次赶出 L1——与
 *  `agent-run-context-snapshot.test.ts` 的 `pad()` 同一个公式。 */
function pad(text: string): string {
  return `${text}——${"占位内容用于撑满单条消息的字符预算".repeat(46)}`;
}

await resetOrgs(ORG_ID);
await asOwner(async (client) => {
  await client.query("DELETE FROM credentials WHERE user_id = $1 OR email = $2", [USER_ID, EMAIL]);
  // #651：this used to inline its own copy of the `chat_wave2_fixture` schema, which drifted
  // from the equivalent copy in `message-write-roundtrip.test.ts` (that one got the
  // `instructions` column when #595 Line A needed it; this one didn't). Every real message
  // POST through this E2E fixture then hit `column v.instructions does not exist` and
  // returned 500 instead of the contracted 202. Now there is exactly one declaration
  // (`tests/support/chat-wave2-fixture-schema.ts`) and both callers import it.
  await createChatWave2FixtureSchema(client);
});

await seedOrg({ orgId: ORG_ID, projectId: PROJECT_ID, groupNames: ["readers"] });
await addOrgMember(ORG_ID, USER_ID, "admin", null);
// Only isolated fixture setup may configure this global synthetic price.
await asOwner(async (session) => {
  await seedChatReadAsrCreditTariff(session, ORG_ID);
  // @global-scope-fixture table:credit_wallets: funds the browser fixture payer in the isolated test database.
  // Vision admission must succeed before the loopback provider can exercise its HTTP 401 path.
  await session.query(
    "INSERT INTO credit_wallets(owner_type, owner_id, balance) VALUES ('user', $1, 20000000) ON CONFLICT (owner_type, owner_id) DO UPDATE SET balance = EXCLUDED.balance",
    [USER_ID],
  );
});
const CANVAS_TEMPLATE_ADMIN_ID = `${USER_ID}-canvas-admin`;
await addOrgMember(ORG_ID, CANVAS_TEMPLATE_ADMIN_ID, "admin", null);
await addProjectMember(ORG_ID, PROJECT_ID, USER_ID, "facilitator", null);

/**
 * #1324 —— 一个**独立的第二个项目**，专门装下面三条零预置消息的线程（见
 * `chat-read-fixture.ts` 里 `restructureProjectId` 的头注）。`seedOrg` 一个 org 只能调
 * 一次（`INSERT INTO organizations` 撞主键），所以这里手写第二条 `projects` +
 * `workshops` 子类型行——逐字照抄 `seedOrg` 内部对 `PROJECT_ID` 做的那两条 INSERT
 * （F116 要求 `projects` 与子类型表 1:1，见 `db.ts` 里 `seedOrg` 自己的头注），
 * 不是发明第二套建项目的方式。
 */
await asApp(ORG_ID, async (client) => {
  await client.query("INSERT INTO projects (id, org_id, name, kind) VALUES ($1, $2, $3, 'workshop')", [
    RESTRUCTURE_PROJECT_ID, ORG_ID, `project ${RESTRUCTURE_PROJECT_ID}`,
  ]);
  await client.query("INSERT INTO workshops (id, org_id) VALUES ($1, $2)", [RESTRUCTURE_PROJECT_ID, ORG_ID]);
});
await addProjectMember(ORG_ID, RESTRUCTURE_PROJECT_ID, USER_ID, "facilitator", null);

const passwordHash = await new BcryptPasswordHasher().hash(password);
const isolatedCreditActors = [
  { id: required("CHAT_E2E_RECORDING_CONTROLS_USER_ID"), email: required("CHAT_E2E_RECORDING_CONTROLS_EMAIL"), projectId: PROJECT_ID },
  { id: required("CHAT_E2E_VOICE_CREDIT_USER_ID"), email: required("CHAT_E2E_VOICE_CREDIT_EMAIL"), projectId: PROJECT_ID },
  { id: required("CHAT_E2E_VISION_CREDIT_USER_ID"), email: required("CHAT_E2E_VISION_CREDIT_EMAIL"), projectId: RESTRUCTURE_PROJECT_ID },
];
// A provider request in another spec can hold the shared wallet until settlement.
for (const actor of isolatedCreditActors) {
  await addOrgMember(ORG_ID, actor.id, "consultant", null);
  await addProjectMember(ORG_ID, actor.projectId, actor.id, "facilitator", null);
  await asOwner(async client => {
    await client.query(
      "INSERT INTO credentials(user_id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Chat media credit fixture',$3,now()) ON CONFLICT(user_id) DO UPDATE SET email=EXCLUDED.email,password_hash=EXCLUDED.password_hash",
      [actor.id, actor.email, passwordHash],
    );
    await client.query(
      "INSERT INTO credit_wallets(owner_type,owner_id,balance) VALUES('user',$1,20000) ON CONFLICT(owner_type,owner_id) DO UPDATE SET balance=EXCLUDED.balance",
      [actor.id],
    );
  });
}
await asOwner(async (client) => {
  await client.query(
    `INSERT INTO credentials (user_id, email, display_name, password_hash, email_verified_at)
     VALUES ($1,$2,$3,$4,now())`,
    [USER_ID, EMAIL, "Chat Read E2E", passwordHash],
  );
});

await addChatThread({
  orgId: ORG_ID,
  id: THREAD_ID,
  projectId: PROJECT_ID,
  visibilityScope: "plenary",
  createdBy: USER_ID,
  phase: "research",
  title: "Controlled fixture thread",
});

/**
 * #1324 —— 三条零预置消息的专属线程，种在**独立的第二个项目**
 * `RESTRUCTURE_PROJECT_ID`（不是 `PROJECT_ID`）。刻意**不**在这里调用
 * `addChatMessage`：每条测试自己发的第一条消息就是这条线程的第一条消息，
 * 落在第一页，用例不需要 `chat-messages-load-more`。
 *
 * ⚠ 为什么必须是独立项目，不能塞进 `PROJECT_ID`——本轮实测踩过两版才定下来：
 *   · 塞进同一个项目：`chat-read.spec.ts:41` 有一条显式断言「这个项目只有一条会话」
 *     （数 `chat-thread-card-list` 里的按钮，注释原话「夹具里只有一条会话，
 *     列表就只列一条」），三条线程一进去，数字从 1 变 4，那条断言红。
 *   · 塞进同一个项目 + 把这三条线程的 `lastActivityAt` 往回钉：能避开上一条，
 *     但 `ChatReadScreen` 在 URL 不带 `?thread=` 时默认选中列表第一条
 *     （`chat-read-screen.tsx:137`），`listThreads` 又按 `last_activity_at DESC`
 *     排序——稍不注意就会顶替 `THREAD_ID` 成为默认项，把 `chat-read.spec.ts` 里
 *     8 条依赖「默认落在 51 条消息那条线程」的既有用例全部带红——`threadGroupLabel`
 *     （`thread-grouping.ts`）2026-09-07 起本周之前的线程归入「更早」、不再从
 *     返回值里消失（decision 11 已裁），但仍然会被排到「更早」组的末尾、排序不变，
 *     所以往回钉太远依旧会撞上「默认选中项被顶替」这同一个坑，不是因为线程会消失。
 *     本质仍是「同一个项目内的线程列表互相干扰」。
 *   放进独立项目，两个问题一次性消失：`chat-read.spec.ts` 数的是 `PROJECT_ID`
 *   下的会话数，与这里无关；默认选中也是各项目独立计算，互不竞争。
 */
for (const [id, title] of [
  [SKILL_MOUNT_THREAD_ID, "Skill mount check fixture thread"],
  [CAUSAL_CHECK_THREAD_ID, "Causal check fixture thread"],
  [CONTEXT_CHECK_THREAD_ID, "Context check fixture thread"],
  [IMAGE_VISION_THREAD_ID, "Image vision extraction fixture thread"],
  [ATTACHMENT_PREVIEW_THREAD_ID, "Attachment preview fixture thread"],
  [DIAGRAM_ROUNDTRIP_THREAD_ID, "Diagram save/reopen roundtrip fixture thread"],
  [L2_CHECK_THREAD_ID, "L2 rolling summary check fixture thread"],
  [TOOL_TRACE_CHECK_THREAD_ID, "Tool trace cross-run check fixture thread"],
  [KEYBOARD_THREAD_A_ID, "Keyboard reachability check thread A"],
  [KEYBOARD_THREAD_B_ID, "Keyboard reachability check thread B"],
  [CANVAS_GUIDANCE_THREAD_ID, "Canvas guidance in real chat check thread"],
] as const) {
  await addChatThread({
    orgId: ORG_ID,
    id,
    projectId: RESTRUCTURE_PROJECT_ID,
    visibilityScope: "plenary",
    createdBy: USER_ID,
    phase: "research",
    title,
  });
}

/**
 * #728 D3 取证覆盖缺口（独立评分连续几轮发现）—— `THREAD_ID` 与它的 51 条种子消息
 * 里此前没有一条带 `review_pending`，`thread-badges.ts` 的 `messageBadges()`/
 * `toContractBadges()` 因此对这条线程恒算出「无徽标」，`ThreadCard.badges` 永远是
 * 空数组，项目对话侧的取证截图看不到「N 条待复核」这个徽标长什么样——不是徽标渲染
 * 没写，是没有一条真实数据能触发它算出非零值。`chat_messages.review_pending` 是
 * I-13 的唯一事实源（`ports.ts` 头注），`addChatMessage` 早已支持这个字段
 * （`tests/support/chat-db.ts:115`），这里只是首次真的传它。
 *
 * 挑 index 50（agent 回复）而不是某条人类消息：徽标语义是「AI 输出待复核」，
 * 挂在 agent 消息上才对应真实场景，不是随手选一条凑数。
 */
for (let index = 1; index <= 51; index += 1) {
  const suffix = String(index).padStart(2, "0");
  await addChatMessage({
    orgId: ORG_ID,
    id: `message-chat-read-e2e-${suffix}`,
    threadId: THREAD_ID,
    authorId: index % 2 === 0 ? AGENT_ID : USER_ID,
    authorKind: index % 2 === 0 ? "agent" : "human",
    agentId: index % 2 === 0 ? AGENT_ID : null,
    body: `Controlled fixture message ${suffix}`,
    reviewPending: index === 50,
  });
}

{
  const { createHash } = await import("node:crypto");
  const versionId = `${MOUNTABLE_SKILL_ID}-v1`;
  const skillBody = [
    `# ${MOUNTABLE_SKILL_NAME}`,
    "",
    "把讨论拆成 MECE 的假设树：先列互斥穷尽的顶层分支，再逐层拆到可验证的假设。",
    "",
    `${MOUNTABLE_SKILL_SENTINEL}`,
  ].join("\n");
  const bodyDigest = createHash("sha256").update(skillBody).digest("hex");
  await asApp(ORG_ID, async (client) => {
    await client.query(
      `INSERT INTO skills (id, org_id, stable_name, name, status, creator_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'enabled',$5,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [MOUNTABLE_SKILL_ID, ORG_ID, MOUNTABLE_SKILL_STABLE_NAME, MOUNTABLE_SKILL_NAME, USER_ID],
    );
    // `published = true` 是硬条件：`loadMountableRow` 的 wave2 分支只挑**已发布**版本
    // 作为 `currentVersionId`（挂载把它钉进 `ThreadSkillMount.versionId`），而
    // `readPinnedSkills` 的 WHERE 里也带着 `v.published`。种成 false，挂载会
    // `SKILL_NOT_ENABLED`，而不是让这条用例莫名其妙地红在别处。
    // ⚠ 先 draft、后 publish、正文在中间：`wave2_skill_version_starts_draft` 触发器
    //   逐字拒绝直接插 `published = true`（「Skill versions must be assembled as
    //   drafts before publish」），`skill_versions_immutable_trg` 又让已发布的版本
    //   与它的文件不可再改。⇒ 顺序是产品写路径本来的顺序，不是种子在绕路。
    await client.query(
      `INSERT INTO skill_versions
         (id, org_id, skill_id, semantic_label, content_digest, manifest,
          creator_id, created_at, published)
       VALUES ($1,$2,$3,'1.0.0',$4,'{}'::jsonb,$5,now(),false)
       ON CONFLICT (id) DO NOTHING`,
      [versionId, ORG_ID, MOUNTABLE_SKILL_ID, bodyDigest, USER_ID],
    );
    // `path='SKILL.md'` 同样是硬条件（`readPinnedSkills` 的 WHERE 逐字要求它）：
    // 换个文件名，run 会以 `SKILL_VERSION_UNAVAILABLE` 失败——诚实的红，不是静默降级。
    await client.query(
      `INSERT INTO skill_version_files (org_id, version_id, path, content, media_type, digest)
       VALUES ($1,$2,'SKILL.md',$3,'text/markdown',$4)
       ON CONFLICT (version_id, path) DO NOTHING`,
      [ORG_ID, versionId, Buffer.from(skillBody, "utf8"), bodyDigest],
    );
    // 正文落好之后才发布，且**必须**走 `wave2_publish_skill_version`：`app_rw` 对
    // `skill_versions` 根本没有 UPDATE 权限（迁移 `20260804031000` :245），发布是
    // 一条 SECURITY DEFINER 的单一用途通道，它自己还会校验「恰好一个根 SKILL.md」。
    // 种子走的就是产品导入路径走的那一条，不是绕过它。
    const published = await client.query<{ published: boolean }>(
      "SELECT published FROM skill_versions WHERE id = $1 AND org_id = $2",
      [versionId, ORG_ID],
    );
    // 重跑种子时该行已发布 ⇒ 跳过（那个函数对非草稿会抛「not a publishable draft」，
    // 那是不可变性在正常工作，不该由种子去撞它）。
    if (published.rows[0]?.published === false) {
      await client.query("SELECT wave2_publish_skill_version($1, $2)", [ORG_ID, versionId]);
    }
  });
}

const pdfFixtureDb = new PgDatabase(appConfig());
let pdfFixtureVersionId: string;
try {
  const receipt = await importChatReadPdfFixture({ identities: new PgIdentityRepository(pdfFixtureDb), imports: new PgSkillStarterImportRepository(pdfFixtureDb) }, { orgId: toOrgId(ORG_ID), actorId: CANVAS_TEMPLATE_ADMIN_ID }, pdfFixtureDb);
  pdfFixtureVersionId = receipt.versionId;
} finally { await pdfFixtureDb.close(); }
const deepFixturePins = [`${MOUNTABLE_SKILL_ID}-v1`, pdfFixtureVersionId];

await asApp(ORG_ID, async (client) => {
  await client.query("DELETE FROM chat_wave2_fixture.agent_versions WHERE org_id=$1", [ORG_ID]);
  await client.query("DELETE FROM chat_wave2_fixture.agents WHERE org_id=$1", [ORG_ID]);
  /**
   * #728 P6/P7 —— `chat_wave2_fixture.agents/agent_versions`（下面紧跟着的两条 INSERT）
   * 只服务**消息接受时**的目录查找（`KERNEL_AGENT_CATALOG_SCHEMA=chat_wave2_fixture`
   * 把那条查询重定向到这个夹具 schema）。**执行**时 `claimQueued` 联的是**生产表**
   * `agent_versions`（`pg-agent-run-repository.ts:90`：`JOIN agent_versions v ON
   * v.id=r.agent_version_id`），不是这个夹具 schema——两张表分别服务两个不同阶段，
   * 只种一张会让 run 卡在 `AGENT_VERSION_UNAVAILABLE`（"unresolvable" claim outcome）。
   * 这条是本轮实测撞出来的：第一版只种了 chat_wave2_fixture，run 稳定推进到
   * failed/AGENT_VERSION_UNAVAILABLE，从未到过 succeeded。
   *
   * 生产表的列形状与 `seed-fullstack-smoke.ts:167-190` 逐字同构（stable_name /
   * semantic_label / instruction_digest / tool_policy），照抄那份已验证成功的模式，
   * 不是另起一套。
   */
  const instructions = "Chat read E2E fixture agent. Echo back what you are given.";
  const { createHash } = await import("node:crypto");
  const instructionDigest = createHash("sha256").update(instructions).digest("hex");
  /**
   * #728 D2/D5 取证覆盖缺口（独立评分连续几轮发现）—— `AGENT_ID` 此前从未种过
   * `role_label`，`chat-read-screen.tsx:1083` 的 `{agent.roleLabel ? ... : null}`
   * 因此永远不出现，D2「AI 团队编制区『名字 · 角色』」这一维在项目对话侧的取证截图里
   * 没有内容可评——不是代码没写，是夹具数据没喂。与 `agents.role`（「职责一句话」，
   * 投影进 `capability_listings.duty`）刻意分开存一份真实的短头衔（迁移
   * `20260821180000_i1705_agent_role_label.sql` 头注）。
   *
   * ⚠ 同一轮把 `name` 从 "Controlled Read Agent" 缩短成 "Read Agent"：编制区第一行是
   * `{name} · {roleLabel}` 同挤在**一个** `className="truncate"` 的 `<p>` 里
   * （`chat-read-screen.tsx:1080-1084`），侧栏容器只有约 200px 宽。实测（跑
   * `pnpm run shots:chat-main` 抓 `chat-main-default.png` 逐像素核对）原名字长度
   * 21 字符已经吃满这行的截断宽度（视觉上停在「Controlled Read Age…」），角色标签
   * 追加的 `roleLabel` 无论多短都不可能进入可见区——这不是数据没喂到，是**这一个
   * 夹具的显示名恰好撞在既有截断宽度上**，`duty` 那半句此前也是同样被截断（不是
   * 这次改动引入的新截断）。缩短显示名让两行都进入可见区，是让取证截图真的看得到
   * 这套已经写好的渲染逻辑，不是发明新行为。全仓只有 `chat-read.spec.ts:15` 一处
   * 断言这个字面量（`toContainText`），已同步改过去。
   */
  const AGENT_NAME = "Read Agent";
  const AGENT_ROLE_LABEL = "引导协作助手";
  await client.query(
    `INSERT INTO agents (id,org_id,stable_name,name,status,creator_id,created_at,updated_at,role_label,role_label_needs_confirmation)
     VALUES ($1,$2,$6,$3,'enabled',$4,now(),now(),$5,false)
     ON CONFLICT (id) DO UPDATE SET status='enabled', name=$3, role_label=$5, role_label_needs_confirmation=false`,
    [AGENT_ID, ORG_ID, AGENT_NAME, USER_ID, AGENT_ROLE_LABEL, agentDefaults.DEFAULT_AGENT_STABLE_NAME],
  );
  await client.query(
    `INSERT INTO agent_versions
       (id,org_id,agent_id,semantic_label,instruction_digest,instructions,
        skill_version_ids,model_provider,model_id,tool_policy,creator_id,created_at,published_at)
     VALUES ($1,$2,$3,'1.0.0',$4,$5,'{}'::text[],$6,$7,'[]'::jsonb,$8,now(),now())
     ON CONFLICT (id) DO NOTHING`,
    [AGENT_VERSION_ID, ORG_ID, AGENT_ID, instructionDigest, instructions,
      AGENT_MODEL_PROVIDER, AGENT_MODEL_ID, USER_ID],
  );
  await client.query(
    "UPDATE agents SET published_version_id = $1 WHERE id = $2 AND org_id = $3",
    [AGENT_VERSION_ID, AGENT_ID, ORG_ID],
  );
  await client.query(
    `INSERT INTO chat_wave2_fixture.agents (id,org_id,status,published_version_id,stable_name)
     VALUES ($1,$2,'enabled',$3,$4)`,
    [AGENT_ID, ORG_ID, AGENT_VERSION_ID, agentDefaults.DEFAULT_AGENT_STABLE_NAME],
  );
  await client.query(
    `INSERT INTO chat_wave2_fixture.agent_versions
       (id,org_id,agent_id,skill_version_ids,model_provider,model_id,instructions,published_at)
     VALUES ($1,$2,$3,'[]'::jsonb,$4,$5,$6,now())`,
    [
      AGENT_VERSION_ID, ORG_ID, AGENT_ID, AGENT_MODEL_PROVIDER, AGENT_MODEL_ID,
      "Controlled Read E2E fixture agent; replies are produced by the deterministic loopback provider.",
    ],
  );
  // #619：编制合法性判据已收敛到 `capability_listings`（kind='agent', enabled=true）——
  // `chat_thread_agents` 的插入触发器直接查这张表，不再看 `org_agents`（迁移
  // `20260807000000_i619_agent_roster_capability_convergence.sql`）。这里同时也是
  // roster 选择器的真实读源（`GET /capabilities?kind=agent`），所以这两行同时
  // 承担「合法性判据」与「界面下拉可选项」两个角色。
  // ⚠ #728 D2/D5 —— `role_label` 走与 `role → duty` 完全平行的一条投影（迁移
  // `20260821180000_i1705_agent_role_label.sql` 头注），`findAgentRoster`/
  // `updateAgentRoster` 读的正是这张表的 `cl.role_label`
  // （`pg-chat-repository.ts:421,509`），不是 `agents.role_label`——只种 `agents`
  // 那一张、不种这里，编制面板仍然拿不到，退回 `duty`，D2 那半句照样不出现。
  await client.query(
    `INSERT INTO capability_listings (id, org_id, kind, name, scope, enabled, abbr, duty, role_label, role_label_needs_confirmation)
     VALUES ($1,$2,'agent',$3,'org-wide',true,$4,$5,$6,false)`,
    [AGENT_ID, ORG_ID, AGENT_NAME, "CR", "Read-only E2E roster fixture", AGENT_ROLE_LABEL],
  );
  // #467：进目录但**不**进 `chat_thread_agents`——它是「加进来」那条用例的素材。
  await client.query(
    `INSERT INTO capability_listings (id, org_id, kind, name, scope, enabled, abbr, duty)
     VALUES ($1,$2,'agent','Catalog Only Agent','org-wide',true,$3,$4)`,
    [CATALOG_ONLY_AGENT_ID, ORG_ID, "CO", "Roster mount E2E fixture"],
  );
  await client.query(
    "INSERT INTO chat_thread_agents (thread_id, org_id, agent_id, presence) VALUES ($1,$2,$3,'present')",
    [THREAD_ID, ORG_ID, AGENT_ID],
  );
  // #1324 —— 三条专属线程也各自把同一个可运行 agent 种进编制：用例发消息时不需要
  // 先走「加进编制」那一步，`chat-live-message-panel.tsx` 默认选中唯一在场的 agent。
  for (const threadId of [
    SKILL_MOUNT_THREAD_ID, CAUSAL_CHECK_THREAD_ID, CONTEXT_CHECK_THREAD_ID, IMAGE_VISION_THREAD_ID,
    ATTACHMENT_PREVIEW_THREAD_ID, DIAGRAM_ROUNDTRIP_THREAD_ID,
    L2_CHECK_THREAD_ID, TOOL_TRACE_CHECK_THREAD_ID,
    KEYBOARD_THREAD_A_ID, KEYBOARD_THREAD_B_ID,
    // 5 点迭代要求第②条 —— 真栈 E2E 第一轮实测踩出的真实缺口：漏种这一行，编制里
    // 没有在场 agent，`chat-live-message-panel.tsx` 默认选不出发送目标，发送按钮
    // 永久 disabled——不是网络抖动，是本条线程从未进过编制，180s 超时如实反映了
    // 「这条线程发不出消息」这件事，不是本仓其余部分的锅。
    CANVAS_GUIDANCE_THREAD_ID,
  ]) {
    await client.query(
      "INSERT INTO chat_thread_agents (thread_id, org_id, agent_id, presence) VALUES ($1,$2,$3,'present')",
      [threadId, ORG_ID, AGENT_ID],
    );
  }

  // #728 P6/P7 —— 第二个 agent，同一套生产表 + 夹具表两处种法，唯一不同是
  // model_provider 指向 deep-agent（真实工具调用可见代码路径的取证 agent）。
  const deepAgentInstructions = "Chat read E2E deep-agent fixture agent. Plans, calls a tool, then answers.";
  const deepAgentInstructionDigest = createHash("sha256").update(deepAgentInstructions).digest("hex");
  await client.query(
    `INSERT INTO agents (id,org_id,stable_name,name,status,creator_id,created_at,updated_at)
     VALUES ($1,$2,$1,$3,'enabled',$4,now(),now())
     ON CONFLICT (id) DO UPDATE SET status='enabled'`,
    [DEEP_AGENT_ID, ORG_ID, DEEP_AGENT_DISPLAY_NAME, USER_ID],
  );
  await client.query(
    `INSERT INTO agent_versions
       (id,org_id,agent_id,semantic_label,instruction_digest,instructions,
        skill_version_ids,model_provider,model_id,tool_policy,creator_id,created_at,published_at)
     VALUES ($1,$2,$3,'1.0.0',$4,$5,$9::text[],$6,$7,'[]'::jsonb,$8,now(),now())
     ON CONFLICT (id) DO NOTHING`,
    [DEEP_AGENT_VERSION_ID, ORG_ID, DEEP_AGENT_ID, deepAgentInstructionDigest, deepAgentInstructions,
      DEEP_AGENT_MODEL_PROVIDER, DEEP_AGENT_MODEL_ID, USER_ID, deepFixturePins],
  );
  await client.query(
    "UPDATE agents SET published_version_id = $1 WHERE id = $2 AND org_id = $3",
    [DEEP_AGENT_VERSION_ID, DEEP_AGENT_ID, ORG_ID],
  );
  await client.query(
    `INSERT INTO chat_wave2_fixture.agents (id,org_id,status,published_version_id)
     VALUES ($1,$2,'enabled',$3)`,
    [DEEP_AGENT_ID, ORG_ID, DEEP_AGENT_VERSION_ID],
  );
  await client.query(
    `INSERT INTO chat_wave2_fixture.agent_versions
       (id,org_id,agent_id,skill_version_ids,model_provider,model_id,instructions,published_at)
     VALUES ($1,$2,$3,$7::jsonb,$4,$5,$6,now())`,
    [
      DEEP_AGENT_VERSION_ID, ORG_ID, DEEP_AGENT_ID, DEEP_AGENT_MODEL_PROVIDER, DEEP_AGENT_MODEL_ID,
      deepAgentInstructions, JSON.stringify(deepFixturePins),
    ],
  );
});

/**
 * #728 —— 个人对话的 agent 下拉走的是**组织能力目录**（`listCapabilities(orgId, "agent")`，
 * `personal-chat-screen.tsx:445`），不是 `org_agents`（项目线程编制走的那张表）。
 *
 * ⚠ `AGENT_ID` **不在这里再种一次**——PR #650（#619 编制收敛）把上面 `asApp` 块里
 * 原来写 `org_agents` 的那两行改成了直接写 `capability_listings`（`id=AGENT_ID`,
 * `kind='agent'`, `enabled=true`），这行本来是那次改动之前、`capability_listings`
 * 还没有这行数据时补的。两处现在写同一个主键，`capability_listings_pkey` 撞车——
 * 实测复现：`pnpm run verify:chat-read` 在 API webServer 启动阶段就崩，
 * `duplicate key value violates unique constraint "capability_listings_pkey"`，
 * 两次干净重跑（不同 with-test-isolation 隔离 DB）都在同一行复现，确认不是
 * 负载/环境假阴性。PR #650 那次插入本身已经带上个人对话下拉需要的
 * `enabled=true`，这里的调用纯属多余，删掉，不是"两边都保留、改成 upsert"——
 * 同一件事只该有一个写点。
 *
 * `DEEP_AGENT_ID` 这个第二个 agent 是本 issue（#728 P6/P7）独有的，PR #650
 * 没有它的等价写入，保留。
 */
await addCapability({
  orgId: ORG_ID,
  id: DEEP_AGENT_ID,
  kind: "agent",
  name: DEEP_AGENT_DISPLAY_NAME,
  enabled: true,
});

/**
 * #728 D 组取证覆盖缺口（round独评发现：`shots:chat-main` 项目对话侧从未走过真实
 * `deep-agent` provider 代码路径）—— 把 `DEEP_AGENT_ID` 也挂进**项目对话**
 * （`THREAD_ID`）的编制。个人对话的 agent 下拉读组织能力目录（见上面那段头注），
 * 但项目线程的 `chat-agent-select` 选项来自 `GetAgentPanelOut["agents"]`，也就是
 * `chat_thread_agents` 编制本身（`chat-read-screen.tsx` 里 `roster.agents`）——只进
 * `capability_listings` 不进编制，这个 agent 在项目对话的下拉里根本不会出现。
 *
 * ⚠ 这条 INSERT 必须排在上面 `addCapability(DEEP_AGENT_ID)` **之后**——#619 编制收敛
 *   之后 `chat_thread_agents` 的插入触发器直接查 `capability_listings`（kind='agent',
 *   enabled=true）判定合法性，提前插会撞上那道校验。
 */
await asApp(ORG_ID, async (client) => {
  await client.query(
    "INSERT INTO chat_thread_agents (thread_id, org_id, agent_id, presence) VALUES ($1,$2,$3,'present')",
    [THREAD_ID, ORG_ID, DEEP_AGENT_ID],
  );
});

/**
 * #1310 ① / #1559 —— F65 要挂载的那个**已启用** skill。
 *
 * ## ⚠ #1559：种在 **wave2 的 `skills` / `skill_versions` / `skill_version_files`（模型 A）**
 *
 * 这里原来种的是 `skill_contracts`（模型 B），头注写着「挂载判据只读 skill_contracts，
 * 种进 wave2 表会出现在选择器里却挂不上」。**那句话已经不成立**，而且它当时描述的
 * 正是 #1559 的下半场：
 *
 *   · #1534（PR #1539，已合入）之后挂载判据走 `loadMountableRow`，**两套模型都查**，
 *     并且把只认模型 B 的 `thread_skill_mounts_skill_fk` **整个删掉**了
 *     （迁移 `20260818090000_i1534_thread_skill_mounts_wave2_fk.sql`）⇒ 模型 A 挂得上；
 *   · 运行时 `readPinnedSkills` **只读模型 A**（`skill_version_files` JOIN
 *     `skill_versions` JOIN `skills`）——种成模型 B 的话，挂载存得下、注入拿不到，
 *     「挂了个 skill 对模型有没有影响」这条反证根本无法成立。
 *
 * ⇒ 模型 A 是唯一能同时满足「挂得上」和「运行时读得到」的那一套（F190 已确立它是权威）。
 *
 * ## 为什么必须种、不能让用例自己建
 *
 * 与改动前同一条理由：`草稿 → 已启用` 只能由 `reviewSkillVersion` 产生，那条用例
 * 今天没有 HTTP 边界。模型 A 这侧同理——落地路径是 starter-pack / URL 导入，
 * 为一条 e2e 引入一次外部导入不值得，也会把这条用例的红因扩大到网络上。
 *
 * ## 可见性
 *
 * `loadMountableRow` / `listAll` 对 wave2 行**恒按 `org-wide` 判定**（那两处逐字
 * 写死 `visibility: "org-wide"`，wave2 表里没有可见范围列）。本夹具的用户是
 * `addOrgMember(..., "admin", null)`、不属于任何团队，`org-wide` 对他可见 ⇒ 挂得上。
 * 本夹具也没有 `skill-create-smoke.spec.ts` 那条「目录空态」断言需要保护
 * （那正是 `seed-fullstack-smoke.ts` 那份种子仍然留在模型 B 的理由：把它改成模型 A
 * 会让这条 skill 对管理员可见，直接打破那条反空转断言）。
 *
 * ## `SKILL.md` 正文里的哨兵
 *
 * `MOUNTABLE_SKILL_SENTINEL` 只出现在这份正文里，别处一个字都没有。它是
 * `chat-agent-skill-context.spec.ts` 那条「模型真的收到了挂载 skill 的内容」反证的
 * 唯一依据——`readPinnedSkills` 读回这份正文 → `buildSystemPrompt` 拼进 system prompt
 * → 确定性上游在自己收到的 system 里看到它才回显。链上任何一环断掉，哨兵就不会出现。
 */

/**
 * #1310 ② / #1324 —— F155 L3 文件检索的**素材**：一份已抽出正文的聊天附件。
 *
 * `message_id` 刻意留 NULL（「已上传、尚未挂到任何消息」的 pending 态）：
 * `pg-file-retrieval.ts` 的检索只 `JOIN chat_threads ON t.id = a.thread_id`，**不看**
 * `message_id`，所以 pending 行照样被召回；而不挂消息就不会在消息列表里多渲染一个附件 chip，
 * 本 config 上另外八条既有 chat-read 用例的断言一条都不会被这份种子动到。
 *
 * `extraction_status='extracted'` ∧ `extracted_excerpt` 非空是检索 WHERE 里的硬条件
 * （pending/failed/unsupported 的附件没有可检索内容，实现刻意不召回它们）。
 * `search_tsv` 是**生成列**（migration `20260814120000_f155_file_retrieval_fts.sql`），
 * 不在这里写——写它会是「同一事实声明在两处」，而且那列根本不可写。
 *
 * ⚠ #1324 —— `thread_id` 从共享的 `THREAD_ID`（51 条消息那条）**改成**
 *   `CONTEXT_CHECK_THREAD_ID`（专属、零预置消息）。这是搬家不是复制：全仓只有
 *   `chat-agent-skill-context.spec.ts` 用到这份附件，`chat-read.spec.ts` 那八条既有用例
 *   从未依赖过它，搬过去不影响它们；context 命中/未命中那条用例也因此不再需要
 *   翻 `THREAD_ID` 那 51 条历史去找自己发的消息。
 */
await asApp(ORG_ID, async (client) => {
  await client.query(
    `INSERT INTO chat_message_attachments
       (id, org_id, thread_id, message_id, storage_ref, filename, mime, bytes,
        extraction_status, extracted_excerpt)
     VALUES ($1,$2,$3,NULL,$4,$5,'text/markdown',$6,'extracted',$7)
     ON CONFLICT (id) DO UPDATE
       SET extraction_status = 'extracted', extracted_excerpt = EXCLUDED.extracted_excerpt`,
    [
      "attachment-chat-read-e2e-retrieval",
      ORG_ID,
      CONTEXT_CHECK_THREAD_ID,
      "chat-read-e2e/retrieval-fixture.md",
      RETRIEVAL_ATTACHMENT_FILENAME,
      Buffer.byteLength(RETRIEVAL_EXCERPT, "utf8"),
      RETRIEVAL_EXCERPT,
    ],
  );
});

/**
 * context-engine 浏览器 e2e ① —— L2 滚动摘要检查线程：先埋一条带代号的"早期事实"，
 * 再灌 30 条撑满字符预算的填充轮次，把它挤出 L1（`HISTORY_MAX_CHARS=12_000`，见
 * `execute-run.ts` 头注；30 条 `pad()` 输出稳稳超过这个预算，同 F157 真库单测的既有
 * 用量）。用例发的第一条真实消息一定会触发 L2 增量摘要——候选窗口
 * `L2_CATCHUP_FETCH_LIMIT=200` 覆盖得到这些填充消息，且早期事实此前从未被摘要过。
 */
await addChatMessage({
  orgId: ORG_ID,
  id: "message-chat-read-e2e-l2-early-fact",
  threadId: L2_CHECK_THREAD_ID,
  authorId: USER_ID,
  authorKind: "human",
  body: pad(`早期事实代号：${L2_EARLY_FACT_CODE_WORD}`),
});
for (let index = 1; index <= 30; index += 1) {
  const suffix = String(index).padStart(2, "0");
  await addChatMessage({
    orgId: ORG_ID,
    id: `message-chat-read-e2e-l2-filler-${suffix}`,
    threadId: L2_CHECK_THREAD_ID,
    authorId: index % 2 === 0 ? AGENT_ID : USER_ID,
    authorKind: index % 2 === 0 ? "agent" : "human",
    agentId: index % 2 === 0 ? AGENT_ID : null,
    body: pad(`L2 填充第 ${suffix} 轮`),
  });
}

/**
 * context-engine 浏览器 e2e ② —— F190 工具轨迹检查线程：直接落库一轮"已完成、写回了
 * 消息、且记了一个 tool_call step"的历史 run（绕开真实 `executeQueuedRuns`——那条链路
 * 本身就是这个 feature 要接的东西，用它来造前置历史会循环依赖，同
 * `tool-trace-cross-run-context.test.ts` 的 `seedHistoricalToolCallRun` 既有手法），
 * 随后同样灌 30 条填充轮次把它的回复消息挤出 L1，让 F190 的回喂路径（而不是 L1 原文）
 * 成为下一轮真实浏览器提问能看到这段历史的**唯一**路径。
 *
 * `agent_runs` 的 BEFORE UPDATE 状态机触发器不拦这里的 INSERT（只挡 UPDATE），可以
 * 直接插一行 `status='succeeded'`；`chat_messages.agent_run_id` 唯一索引就是
 * `PgToolTraceContext.recent()` 反查"这轮是否已写回、写回到了哪条消息"的依据。
 */
{
  const historicalRunId = "run-chat-read-e2e-tool-trace-historical";
  const historicalQuestionId = "message-chat-read-e2e-tool-trace-q";
  const historicalReplyId = "message-chat-read-e2e-tool-trace-r";
  const historicalCreatedAt = new Date(Date.now() - 60_000).toISOString();
  await addChatMessage({
    orgId: ORG_ID,
    id: historicalQuestionId,
    threadId: TOOL_TRACE_CHECK_THREAD_ID,
    authorId: USER_ID,
    authorKind: "human",
    body: `问题：${TOOL_TRACE_TOOL_NAME}`,
  });
  await asApp(ORG_ID, async (client) => {
    await client.query(
      `INSERT INTO agent_runs
         (id, org_id, thread_id, input_message_id, agent_id, agent_version_id,
          skill_version_ids, model_provider, model_id, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,'[]'::jsonb,$7,$8,'succeeded',$9)
       ON CONFLICT (id) DO NOTHING`,
      [historicalRunId, ORG_ID, TOOL_TRACE_CHECK_THREAD_ID, historicalQuestionId, AGENT_ID,
        AGENT_VERSION_ID, AGENT_MODEL_PROVIDER, AGENT_MODEL_ID, historicalCreatedAt],
    );
    await client.query(
      `INSERT INTO agent_run_steps
         (id, org_id, run_id, seq, kind, status, started_at, ended_at,
          tool_name, tool_args_summary, tool_result_summary, planning_note)
       VALUES ($1,$2,$3,3,'tool_call','succeeded',$4,$4,$5,$6,$7,NULL)
       ON CONFLICT (id) DO NOTHING`,
      [`${historicalRunId}-step1`, ORG_ID, historicalRunId, historicalCreatedAt,
        TOOL_TRACE_TOOL_NAME, "查历史事件代号", `命中记录，代号 ${TOOL_TRACE_RESULT_CODE}`],
    );
  });
  await addChatMessage({
    orgId: ORG_ID,
    id: historicalReplyId,
    threadId: TOOL_TRACE_CHECK_THREAD_ID,
    authorId: AGENT_ID,
    authorKind: "agent",
    agentId: AGENT_ID,
    body: "（历史工具调用的回复）",
  });
  await asApp(ORG_ID, (client) => client.query(
    "UPDATE chat_messages SET agent_run_id=$1 WHERE org_id=$2 AND id=$3",
    [historicalRunId, ORG_ID, historicalReplyId],
  ));
}
for (let index = 1; index <= 30; index += 1) {
  const suffix = String(index).padStart(2, "0");
  await addChatMessage({
    orgId: ORG_ID,
    id: `message-chat-read-e2e-tool-trace-filler-${suffix}`,
    threadId: TOOL_TRACE_CHECK_THREAD_ID,
    authorId: index % 2 === 0 ? AGENT_ID : USER_ID,
    authorKind: index % 2 === 0 ? "agent" : "human",
    agentId: index % 2 === 0 ? AGENT_ID : null,
    body: pad(`工具轨迹填充第 ${suffix} 轮`),
  });
}

/**
 * 5 点迭代要求第②条 —— 真实生产 chat「基于上下文生成可视化」的前置条件：本组织
 * 需要有一个**真实、已发布**的画布模板，`buildCanvasTemplateGuidance` 才有东西可注入。
 *
 * ## 为什么用一个**独立**的 actor，不复用 `USER_ID`
 *
 * `requireTemplateAdmin` 只放行 org admin（`canMutateCapabilities`），而 `USER_ID` 在本
 * 夹具里恒是 `addOrgMember(..., "admin", null)`——改它的角色会动到本文件其余全部用例的
 * RBAC 前提（谁能不能挂 skill/发消息全部现由 "admin" 这个角色跑），影响面远超「加一个
 * 模板」这一件事。所以另开一个**只用于本次种子写入、从不参与登录/断言**的专属 admin，
 * 与 `backfill-canvas-builtin-templates.ts` 「找不到 admin 就抛错」不同的是——这里既然
 * 是从零建组织，直接现造一个即可，不必去库里现查。
 */

await asOwner(async (client) => {
  await client.query(
    `INSERT INTO credentials (user_id, email, display_name, password_hash, email_verified_at)
     VALUES ($1,$2,$3,$4,now())`,
    // issue #4260：邮箱的唯一事实源在 `chat-read-fixture.ts` 的 `seedAdminEmail`（漏斗断言要用它登录）。
    [CANVAS_TEMPLATE_ADMIN_ID, SEED_ADMIN_EMAIL, "Canvas Template Seed Admin", passwordHash],
  );
});

{
  const db = new PgDatabase(appConfig());
  try {
    const identity = new PgIdentityRepository(db);
    const templates = new PgCanvasTemplateRepository(db);
    const org = toOrgId(ORG_ID);
    const deps = { identity, templates };
    const actor = { userId: CANVAS_TEMPLATE_ADMIN_ID, orgId: org };

    const created = await createTemplate(deps, {
      ...actor,
      key: CANVAS_TEMPLATE_KEY,
      displayName: CANVAS_TEMPLATE_DISPLAY_NAME,
      underlyingType: "canvas",
      visibility: "org-wide",
      sections: [
        {
          sectionId: "header-field-1",
          key: "name",
          name: CANVAS_HEADER_FIELD_NAME,
          type: "短文本",
          order: 0,
          required: true,
          capacity: null,
          layout: { col: 1, row: 1, w: 12, h: 1, cols: 3, max: 3, tone: 0, overflow: "截断" },
        },
        {
          sectionId: "section-1",
          key: "points",
          name: CANVAS_SECTION_NAME,
          type: "便利贴列表",
          order: 1,
          required: false,
          capacity: 6,
          layout: { col: 1, row: 2, w: 12, h: 7, cols: 3, max: 6, tone: 0, overflow: "缩小字号" },
        },
      ],
    });
    await publishTemplate(deps, { ...actor, key: CANVAS_TEMPLATE_KEY, version: created.version, visibility: "org-wide" });
  } finally {
    await db.close();
  }
}

/*
 * issue #3000 —— 内置 `persona` 模板：CK-P6「生成用户画像」那条 chip 的**存在前提**。
 *
 * 自 issue #2825 起，建议行里的每一条（含画像）都由服务端 `recommendCanvasTemplates`
 * 从该组织**已发布的画布模板库**里算出来（`domain/canvas/template-recommendation.ts`）：
 * 库里没有 `persona` 这一行 ⇒ `chat-persona-summary-trigger` 在任何页面上都不会渲染。
 * 本夹具组织此前只种了上面那一张自建模板，于是
 * `copilotkit-v2-persona-archived.spec.ts:86` 的入口断言恒红——那不是权限没下发
 * （`capabilities` 里 `artifact.land` 一直在），是这条推荐根本不存在。
 *
 * 走的是**生产同一条** backfill 路径（`backfillCanvasBuiltinTemplates`，内部仍是
 * `createTemplate`/`publishTemplate` 真实用例），不在这里另拼一份 persona 的
 * sections——那会是同一份内置配置的第二处副本。只灌 `persona` 这一张：灌全部 19 张会
 * 把本组织每一次 run 的 system prompt（`buildCanvasTemplateGuidance` 列全部已发布模板）
 * 撑大，影响同车道其余用例的模型输入。
 */
await backfillCanvasBuiltinTemplates(ORG_ID, ["persona"]);

/*
 * issue #4260 —— 第一个价值时刻引用闭环（`first-value-citation-loop.spec.ts`）的前置：
 * 一个**非示例**项目 + 一份用户自己的材料，且已建好组织索引。
 *
 * · 上传走 `uploadArtifact`——示例项目（`ensureSampleProject`）用的同一个用例、同一套依赖
 *   （`createSampleProjectSeeder` 的 upload 那一组）。目前没有任何 HTTP 路由能把文件传进项目
 *   （契约 `/projects/:projectId/artifacts/upload` 无控制器），所以只能在这里调用例本身。
 * · 建索引走 `ArtifactIndexingService.request`——`POST /artifact-versions/:id/index` 背后的
 *   同一个服务（推进 ingestion 到 READY + 写 FTS 段），以 facilitator 身份请求，授权照常判。
 * · ⚠ **失败不致命**：只打日志，不抛。本车道有几十条 spec 共用这一个种子，这一块坏了只该让
 *   引用闭环那一条 spec 红（它会红在「没有 [1]」上），不该把整条车道一起拖倒。
 */
await asApp(ORG_ID, async (client) => {
  await client.query("INSERT INTO projects (id, org_id, name, kind) VALUES ($1, $2, $3, 'workshop')", [
    FIRST_VALUE_PROJECT_ID, ORG_ID, `project ${FIRST_VALUE_PROJECT_ID}`,
  ]);
  await client.query("INSERT INTO workshops (id, org_id) VALUES ($1, $2)", [FIRST_VALUE_PROJECT_ID, ORG_ID]);
});
await addProjectMember(ORG_ID, FIRST_VALUE_PROJECT_ID, USER_ID, "facilitator", null);
{
  const db = new PgDatabase(appConfig());
  try {
    const store = await createObjectStore();
    const org = toOrgId(ORG_ID);
    const uploaded = await uploadArtifact({
      store,
      repo: new PgArtifactRepository(db),
      ids: new UuidIdFactory(),
      quarantine: new PgQuarantineRepository(db),
      alerts: new LogSecurityAlert(),
      provenance: new PgProvenanceRepository(db),
    }, {
      orgId: org,
      projectId: FIRST_VALUE_PROJECT_ID,
      agendaSegmentId: null,
      confidential: false,
      actorId: USER_ID,
      files: [{ filename: FIRST_VALUE_DOC_FILENAME, bytes: new TextEncoder().encode(FIRST_VALUE_DOC_BODY) }],
    });
    const file = uploaded.files[0];
    if (file?.status !== "accepted") throw new Error(`upload rejected: ${JSON.stringify(file)}`);
    const indexing = createArtifactIndexingService(db, store, createArtifactIndexProducer(db, store));
    const indexed = await indexing.request(org, USER_ID, file.versionId);
    process.stdout.write(`[chat-read-e2e-fixture] first-value material version=${file.versionId} index=${indexed.status}\n`);
  } catch (error) {
    process.stderr.write(`[chat-read-e2e-fixture] WARN first-value material not ready: ${String(error)}\n`);
  } finally {
    await db.close();
  }
}

if (process.env.CHAT_E2E_W055 === "1") {
  const db = new PgDatabase(appConfig());
  try {
    const store = await createObjectStore();
    const repo = new PgArtifactRepository(db);
    for (const [versionId, title, text] of [
      [required("CHAT_E2E_W055_POLICY_VERSION"), "Synthetic process policy", "Review and archive the request."],
      [required("CHAT_E2E_W055_EVENT_VERSION"), "Synthetic event log", "Review: 09:00. Archive: 09:20."],
    ]) {
      await materializeArtifact({ repo, store, ids: { next: kind => kind === "ver" ? versionId! : crypto.randomUUID() } }, {
        orgId: toOrgId(ORG_ID), projectId: RESTRUCTURE_PROJECT_ID,
        actorId: required("CHAT_E2E_VISION_CREDIT_USER_ID"), source: "upload",
        title: title!, parts: { original: new TextEncoder().encode(text!) },
      });
    }
  } finally {
    await db.close();
  }
}

// #2038 第②级排序必须在没有通用助手的独立组织验证；主夹具保留第①级默认。
const defaultFixture = defaultAgentE2eIdentity({ orgId: ORG_ID, userId: USER_ID, projectId: PROJECT_ID,
  email: EMAIL, agentId: AGENT_ID, deepAgentId: DEEP_AGENT_ID });
await resetOrgs(defaultFixture.orgId);
await seedOrg({ orgId: defaultFixture.orgId, projectId: defaultFixture.projectId, groupNames: ["readers"] });
await addOrgMember(defaultFixture.orgId, defaultFixture.userId, "admin", null);
await addProjectMember(defaultFixture.orgId, defaultFixture.projectId, defaultFixture.userId, "facilitator", null);
await asOwner(async (client) => {
  await client.query("DELETE FROM credentials WHERE user_id=$1 OR email=$2", [defaultFixture.userId, defaultFixture.email]);
  await client.query(`INSERT INTO credentials (user_id,email,display_name,password_hash,email_verified_at)
    VALUES ($1,$2,'Default resolution E2E',$3,now())`, [defaultFixture.userId, defaultFixture.email, passwordHash]);
});
await asApp(defaultFixture.orgId, async (client) => {
  // fixture schema 没有 organization 外键；重播只清当前隔离租户，保留共享夹具。
  await client.query("DELETE FROM chat_wave2_fixture.agent_versions WHERE org_id=$1", [defaultFixture.orgId]);
  await client.query("DELETE FROM chat_wave2_fixture.agents WHERE org_id=$1", [defaultFixture.orgId]);
  for (const [id, provider, model, instructions] of defaultAgentE2eCandidates(defaultFixture, {
    provider: AGENT_MODEL_PROVIDER, model: AGENT_MODEL_ID,
    deepProvider: DEEP_AGENT_MODEL_PROVIDER, deepModel: DEEP_AGENT_MODEL_ID,
  })) {
    const versionId = `${id}-version-1`;
    const { createHash } = await import("node:crypto");
    await client.query(`INSERT INTO agents (id,org_id,stable_name,name,status,creator_id,created_at,updated_at)
      VALUES ($1,$2,$1,$1,'enabled',$3,now(),now())`, [id, defaultFixture.orgId, defaultFixture.userId]);
    await client.query(`INSERT INTO agent_versions
      (id,org_id,agent_id,semantic_label,instruction_digest,instructions,skill_version_ids,model_provider,model_id,tool_policy,creator_id,created_at,published_at)
      VALUES ($1,$2,$3,'1.0.0',$4,$5,'{}'::text[],$6,$7,'[]'::jsonb,$8,now(),now())`,
    [versionId, defaultFixture.orgId, id, createHash("sha256").update(instructions).digest("hex"), instructions, provider, model, defaultFixture.userId]);
    await client.query("UPDATE agents SET published_version_id=$1 WHERE id=$2 AND org_id=$3", [versionId, id, defaultFixture.orgId]);
    await client.query(`INSERT INTO chat_wave2_fixture.agents (id,org_id,status,published_version_id,stable_name)
      VALUES ($1,$2,'enabled',$3,$1)`, [id, defaultFixture.orgId, versionId]);
    await client.query(`INSERT INTO chat_wave2_fixture.agent_versions
      (id,org_id,agent_id,skill_version_ids,model_provider,model_id,instructions,published_at)
      VALUES ($1,$2,$3,'[]'::jsonb,$4,$5,$6,now())`, [versionId, defaultFixture.orgId, id, provider, model, instructions]);
  }
  // 真 DB 前置核验：独立目录必须有竞争候选，且不能误种第①级通用助手。
  for (const schema of ["public", "chat_wave2_fixture"] as const) {
    const { rows } = await client.query<{ total: string; defaults: string; deep: string }>(`
      SELECT count(*)::text AS total,
        count(*) FILTER (WHERE a.stable_name=$2)::text AS defaults,
        count(*) FILTER (WHERE v.model_provider=$3)::text AS deep
      FROM ${schema}.agents a JOIN ${schema}.agent_versions v ON v.id=a.published_version_id AND v.org_id=a.org_id
      WHERE a.org_id=$1 AND a.status='enabled' AND v.published_at IS NOT NULL`,
    [defaultFixture.orgId, agentDefaults.DEFAULT_AGENT_STABLE_NAME, DEEP_AGENT_MODEL_PROVIDER]);
    if (rows[0]?.total !== "2" || rows[0]?.defaults !== "0" || rows[0]?.deep !== "1") {
      throw new Error("DEFAULT_AGENT_ISOLATED_FIXTURE_INVALID");
    }
  }
});

await seedChatArtifactConsumer({ orgId: ORG_ID, userId: USER_ID, agentId: AGENT_ID,
  agentVersionId: AGENT_VERSION_ID, modelProvider: AGENT_MODEL_PROVIDER, modelId: AGENT_MODEL_ID,
  threadId: `${THREAD_ID}-artifact-consumer` });

process.stdout.write(
  `[chat-read-e2e-fixture] seeded org=${ORG_ID} project=${PROJECT_ID} thread=${THREAD_ID} messages=51 `
  + `roster=1 publishedAgent=1 catalogOnlyAgent=1 deepAgent=1 mountableSkill=1 retrievableAttachment=1 `
  + `skillMountThread=${SKILL_MOUNT_THREAD_ID} causalCheckThread=${CAUSAL_CHECK_THREAD_ID} `
  + `contextCheckThread=${CONTEXT_CHECK_THREAD_ID} imageVisionThread=${IMAGE_VISION_THREAD_ID} `
  + `attachmentPreviewThread=${ATTACHMENT_PREVIEW_THREAD_ID} `
  + `diagramRoundtripThread=${DIAGRAM_ROUNDTRIP_THREAD_ID} `
  + `l2CheckThread=${L2_CHECK_THREAD_ID} toolTraceCheckThread=${TOOL_TRACE_CHECK_THREAD_ID} `
  + `keyboardThreadA=${KEYBOARD_THREAD_A_ID} keyboardThreadB=${KEYBOARD_THREAD_B_ID} `
  + `canvasGuidanceThread=${CANVAS_GUIDANCE_THREAD_ID} canvasTemplate=${CANVAS_TEMPLATE_KEY}\n`,
);
