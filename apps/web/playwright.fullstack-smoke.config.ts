import { ABOUT_ME_E2E } from "./e2e/about-me-fixture";
import { ENTITY_LOCALIZATION_E2E, PLATFORM_MEMBERS_E2E, TELEMETRY_HISTORY_E2E } from "./e2e/entity-localization-fixture";
import path from "node:path";
import {partitionSmokeProjects} from "./smoke-project-partition";
import {BOARD_UNIFIED_REGRESSION_SPECS} from "./board-unified-regression-registry";
import { randomUUID } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { EMPTY_DB_TAG_RE } from "./e2e/core-loop-fixture";
import { FULLSTACK_E2E, MAIL_LOOPBACK } from "./e2e/fullstack-smoke-fixture";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required; run through the root #74 isolation wrapper`);
  return value;
}

// Bind acceptance receipts to this config's fresh build and API process.
process.env.BOARD_ACCEPTANCE_RUNTIME_MARKER ??= randomUUID();
process.env.BOARD_ACCEPTANCE_RUNTIME_STARTED_AT ??= new Date().toISOString();

const apiPort = required("WORKSPACEX_API_PORT");
const webPort = required("WORKSPACEX_WEB_PORT");
/**
 * 五个确定性上游替身的端口。
 *
 * ⚠ **2026-09-10 起，这里不再算偏移量。** 旧写法是 `webPort + 5_000 / + 6_000 /
 * + 7_000 / + 10_000 / + 14_000`（fullstack-smoke 那份同角色却写成 `+ 5_000 /
 * + 10_000 / + 15_000 / − 35_000`）。三个问题，都不是理论上的：
 *
 *   ① `webPort + 5_000` 与隔离外壳的 `SKILL_SANDBOX_PORT` **逐位相同**——两者都是
 *      `50000 + m`，共用同一次哈希抽签。chat-read 车道只是碰巧不起真沙箱才没炸，
 *      `e2e-up.sh` 那条真实模型链两个都起。
 *   ② 算出来的端口**从来没有被 OS 探测过**：隔离外壳的 probe-and-bind 只覆盖它自己
 *      那张表里的角色，这五个不在表里。
 *   ③ 全部落在 50000–63999，深在 Linux（32768–60999）与 macOS（49152–65535）的
 *      临时端口区里——run 34454123556 attempt 1 的 `EADDRINUSE :::47474`（零用例、
 *      仍报 failure）就是这一类，详见 `lib/test-isolation.ts` 的 `PORT_BASE` 头注。
 *
 * 现在五个角色都是隔离外壳里的一等公民，和 pg/redis/api/web 同一套 probe-and-bind
 * 待遇，且**只声明一次**。缺变量即抛，不猜默认值。
 */
const modelProviderPort = required("WORKSPACEX_MODEL_PROVIDER_PORT");
const deepAgentProviderPort = required("WORKSPACEX_DEEP_AGENT_PROVIDER_PORT");
const skillSandboxPort = required("WORKSPACEX_LOOPBACK_SANDBOX_PORT");
const asrProviderPort = required("WORKSPACEX_ASR_PROVIDER_PORT");
const mailProviderPort = required(MAIL_LOOPBACK.portEnv);
const apiOrigin = process.env.FULLSTACK_E2E_MODE === "wrong-api-origin"
  ? "http://127.0.0.1:1"
  : `http://127.0.0.1:${apiPort}`;
const apiPgPort = process.env.FULLSTACK_E2E_MODE === "database-unavailable" ? "1" : required("PGPORT");
const breakController = process.env.FULLSTACK_E2E_MODE === "broken-controller-route" ? "artifacts" : "";
const compose = `docker compose -f ../api/docker-compose.dev.yml -p "${required("COMPOSE_PROJECT_NAME")}"`;
/**
 * API 与 web 两格的启动窗口。原先是 120s；2026-08-24（#1986）改成 180s——不是
 * 「为一台慢机器放宽全队门控」的那种情形（下面仍然保留那条纪律），是**依赖体积
 * 变了**：#1978 给 apps/web 加了 `@copilotkit/runtime`，它自己的依赖树带进一整套
 * langchain/langgraph 生态，`next build` 要多编译这一整块，CI 有外网、栈干净的
 * 情况下也实测连续两次卡在 `Timed out waiting 120000ms from config.webServer`
 * （build 日志显示编译在 ~110s 才完成，`next start` 绑端口再挤一点就过界）——
 * 这是新依赖带来的真实构建耗时增长，不是机器忙。180s 留出安全边际，仍然远低于
 * 「没有外网时字体分片重试到放弃」那种最坏情形（下面这条历史测量保留，供比较）：
 *   · web  —— 命令是 `next build && next start`，`next/font/google` 在没有外网时
 *     对每个字体分片重试三次才放弃（构建照样成功，只是慢）。实测冷构建 3m24s。
 *   · api  —— 命令以 `docker compose up -d --wait` 打头，机器上并存几十个隔离栈时
 *     healthcheck 迟迟不转绿。实测本机同时有 38 个容器，这一格拿不到 120s 内的启动。
 *
 * 2026-09-02（babysit PR #2464/#2477 期间独立复现）—— 180s 又被同一种模式推过界
 * 了，这次是新依赖树带来的：`@copilotkit/runtime` 的 `agent/index.mjs`/
 * `v2/index.mjs` 拉进 `@ai-sdk/google-vertex`，其 `@ai-sdk/provider-utils` 触发
 * 一条 webpack "Critical dependency: the request of a dependency is an
 * expression" 警告（动态 require，webpack 静态分析不了，打包更慢）。三次独立观测
 * （PR #2464 一次、PR #2477 一次，且**在 main 分支自己的 commit `605619734c` 上
 * 也直接复现过**，与任何 PR 的改动无关）都停在同一行
 * `Error: Timed out waiting 180000ms from config.webServer`；其中一次日志显示
 * webpack 警告在 postgres ready 后 ~130s 才打出，整个编译在 180s 预算内还没吐出
 * 监听端口。跟 2026-08-24 那次一样的判断：不是机器忙，是依赖体积又长了一截，180s
 * 现在离真实耗时太近，改成 240s 留回等量级的安全边际。
 *
 * 仍然不为「单纯慢机器」放宽：那等于把一条会红的信号调成不会红，要在慢机器上跑
 * 就显式覆盖 `FULLSTACK_E2E_SERVER_TIMEOUT_MS`。这次改的是默认值本身对应的真实
 * 依赖重量，不是绕过信号。
 *
 * 2026-09-29（PR #4524）冷构建在 CI 的 240s 窗口内已完成编译与类型检查，
 * 但仍在 collecting build traces 时被 Playwright 终止；这说明当前生产构建本身
 * 已稳定贴近旧上限。后续 PR #4567 的 CI 生产构建在 3m54s 完成编译、页面
 * 生成和 trace 收集，但在 `next start` 绑定端口前命中 240s 上限，导致
 * 真实浏览器用例一条都未执行。这次仍是可观测的冷构建基线增长，
 * 因此把默认启动窗口调整为 600s；用例本身的超时、断言和失败信号不变。
 *
 * ⚠ `database-unavailable` 那条反证**不受它影响**：那一格要的就是「快速失败」，
 *   给它一个长窗口只会让反证等满。见下方 API 那格的三元。
 */
const serverStartTimeoutMs = Number(process.env.FULLSTACK_E2E_SERVER_TIMEOUT_MS ?? 600_000);
const fixtureEnv = {
  FULLSTACK_ENTITY_LOCALIZATION_TELEMETRY_HISTORY: JSON.stringify(TELEMETRY_HISTORY_E2E),
  FULLSTACK_ABOUT_ME_FIXTURE: JSON.stringify(ABOUT_ME_E2E),
  FULLSTACK_ENTITY_LOCALIZATION_ORG_ID: ENTITY_LOCALIZATION_E2E.orgId,
  FULLSTACK_ENTITY_LOCALIZATION_PROJECT_ID: ENTITY_LOCALIZATION_E2E.projectId,
  FULLSTACK_ENTITY_LOCALIZATION_ADMIN_USER_ID: ENTITY_LOCALIZATION_E2E.adminUserId,
  FULLSTACK_ENTITY_LOCALIZATION_ADMIN_EMAIL: ENTITY_LOCALIZATION_E2E.adminEmail,
  FULLSTACK_ENTITY_LOCALIZATION_ADMIN_PASSWORD: ENTITY_LOCALIZATION_E2E.adminPassword,
  FULLSTACK_ENTITY_LOCALIZATION_MEMBER_USER_ID: ENTITY_LOCALIZATION_E2E.memberUserId,
  FULLSTACK_ENTITY_LOCALIZATION_MEMBER_EMAIL: ENTITY_LOCALIZATION_E2E.memberEmail,
  FULLSTACK_ENTITY_LOCALIZATION_MEMBER_PASSWORD: ENTITY_LOCALIZATION_E2E.memberPassword,

  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_SUPERUSER_ID: PLATFORM_MEMBERS_E2E.superuserId,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_SUPERUSER_EMAIL: PLATFORM_MEMBERS_E2E.superuserEmail,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_SUPERUSER_NAME: PLATFORM_MEMBERS_E2E.superuserName,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_TARGET_ID: PLATFORM_MEMBERS_E2E.targetId,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_TARGET_EMAIL: PLATFORM_MEMBERS_E2E.targetEmail,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_TARGET_NAME: PLATFORM_MEMBERS_E2E.targetName,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_ORG_A_ID: PLATFORM_MEMBERS_E2E.orgAId,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_ORG_A_NAME: PLATFORM_MEMBERS_E2E.orgAName,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_PROJECT_A_ID: PLATFORM_MEMBERS_E2E.projectAId,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_ORG_B_ID: PLATFORM_MEMBERS_E2E.orgBId,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_ORG_B_NAME: PLATFORM_MEMBERS_E2E.orgBName,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_PROJECT_B_ID: PLATFORM_MEMBERS_E2E.projectBId,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_SUPERUSER_PASSWORD: ENTITY_LOCALIZATION_E2E.adminPassword,
  FULLSTACK_ENTITY_LOCALIZATION_PLATFORM_TARGET_PASSWORD: ENTITY_LOCALIZATION_E2E.memberPassword,
  PLATFORM_SUPERUSER_EMAILS: PLATFORM_MEMBERS_E2E.superuserEmail,

  FULLSTACK_E2E_FIXTURE: "1",
  FULLSTACK_E2E_TASKS_EMAIL: FULLSTACK_E2E.tasksEmail,
  FULLSTACK_E2E_TASKS_PASSWORD: FULLSTACK_E2E.tasksPassword,
  FULLSTACK_E2E_TASKS_USER_ID: FULLSTACK_E2E.tasksUserId,
  FULLSTACK_E2E_EMAIL: FULLSTACK_E2E.email,
  FULLSTACK_E2E_FEEDBACK_DRAFT_EMAIL: FULLSTACK_E2E.feedbackDraftEmail,
  FULLSTACK_E2E_FEEDBACK_DRAFT_USER_ID: FULLSTACK_E2E.feedbackDraftUserId,
  FULLSTACK_E2E_VOICE_JOURNEY_EMAIL: FULLSTACK_E2E.voiceJourneyEmail,
  FULLSTACK_E2E_VOICE_JOURNEY_USER_ID: FULLSTACK_E2E.voiceJourneyUserId,
  FULLSTACK_E2E_INTERVIEW_INTAKE_EMAIL: FULLSTACK_E2E.interviewIntakeEmail,
  FULLSTACK_E2E_INTERVIEW_INTAKE_USER_ID: FULLSTACK_E2E.interviewIntakeUserId,
  FULLSTACK_E2E_GUIDED_RESEARCH_EMAIL: FULLSTACK_E2E.guidedResearchEmail,
  FULLSTACK_E2E_I18N_INTERVIEW_EMAIL: FULLSTACK_E2E.i18nInterviewEmail,
  FULLSTACK_E2E_I18N_RECORDING_EMAIL: FULLSTACK_E2E.i18nRecordingEmail,
  FULLSTACK_E2E_I18N_RESEARCH_EMAIL: FULLSTACK_E2E.i18nResearchEmail,
  FULLSTACK_E2E_I18N_RESEARCH_QUERY_EMAIL: FULLSTACK_E2E.i18nResearchQueryEmail,
  FULLSTACK_E2E_GUIDED_RESEARCH_USER_ID: FULLSTACK_E2E.guidedResearchUserId,
  FULLSTACK_E2E_I18N_INTERVIEW_USER_ID: FULLSTACK_E2E.i18nInterviewUserId,
  FULLSTACK_E2E_I18N_RECORDING_USER_ID: FULLSTACK_E2E.i18nRecordingUserId,
  FULLSTACK_E2E_I18N_RESEARCH_USER_ID: FULLSTACK_E2E.i18nResearchUserId,
  FULLSTACK_E2E_I18N_RESEARCH_QUERY_USER_ID: FULLSTACK_E2E.i18nResearchQueryUserId,
  FULLSTACK_E2E_PASSWORD: FULLSTACK_E2E.password,
  FULLSTACK_E2E_ORG_ID: FULLSTACK_E2E.orgId,
  FULLSTACK_E2E_USER_ID: FULLSTACK_E2E.userId,
  FULLSTACK_E2E_PROJECT_ID: FULLSTACK_E2E.projectId,
  FULLSTACK_E2E_PROJECT_NAME: FULLSTACK_E2E.projectName,
  FULLSTACK_E2E_ARTIFACT_ID: FULLSTACK_E2E.artifactId,
  FULLSTACK_E2E_BOARD_ARTIFACT_ID: FULLSTACK_E2E.boardArtifactId,
  FULLSTACK_E2E_SENTINEL_FILE: FULLSTACK_E2E.sentinelFile,
  FULLSTACK_E2E_BRAIN_PUBLICATION_USER_ID: FULLSTACK_E2E.brainPublicationUserId,
  FULLSTACK_E2E_BRAIN_PUBLICATION_EMAIL: FULLSTACK_E2E.brainPublicationEmail,
  FULLSTACK_E2E_BRAIN_PUBLICATION_PASSWORD: FULLSTACK_E2E.brainPublicationPassword,
  FULLSTACK_E2E_BRAIN_EMAIL: FULLSTACK_E2E.brainEmail,
  FULLSTACK_E2E_BRAIN_PASSWORD: FULLSTACK_E2E.brainPassword,
  FULLSTACK_E2E_BRAIN_USER_ID: FULLSTACK_E2E.brainUserId,
  FULLSTACK_E2E_WORKFLOW_RUNS_ORG_ID: FULLSTACK_E2E.workflowRunsOrgId,
  FULLSTACK_E2E_WORKFLOW_RUNS_PROJECT_ID: FULLSTACK_E2E.workflowRunsProjectId,
  FULLSTACK_E2E_WORKFLOW_RUNS_USER_ID: FULLSTACK_E2E.workflowRunsUserId,
  FULLSTACK_E2E_WORKFLOW_RUNS_EMAIL: FULLSTACK_E2E.workflowRunsEmail,
  FULLSTACK_E2E_WORKFLOW_RUNS_PASSWORD: FULLSTACK_E2E.workflowRunsPassword,
  FULLSTACK_E2E_WORKFLOW_RUNS_INSTANCE_ID: FULLSTACK_E2E.workflowRunsInstanceId,
  FULLSTACK_E2E_WORKFLOW_RUNS_KEY: FULLSTACK_E2E.workflowRunsKey,
  FULLSTACK_E2E_WORKFLOW_RUNS_GOAL: FULLSTACK_E2E.workflowRunsGoal,
  FULLSTACK_E2E_ADMIN_EMAIL: FULLSTACK_E2E.adminEmail,
  FULLSTACK_E2E_ADMIN_PASSWORD: FULLSTACK_E2E.adminPassword,
  FULLSTACK_E2E_ADMIN_USER_ID: FULLSTACK_E2E.adminUserId,
  FULLSTACK_E2E_CANVAS_ADMIN_EMAIL: FULLSTACK_E2E.canvasAdminEmail,
  FULLSTACK_E2E_CANVAS_ADMIN_USER_ID: FULLSTACK_E2E.canvasAdminUserId,
  FULLSTACK_E2E_CANVAS_ADMIN_ORG_ID: FULLSTACK_E2E.canvasAdminOrgId,
  FULLSTACK_E2E_FEEDBACK_ADMIN_EMAIL: FULLSTACK_E2E.feedbackAdminEmail,
  FULLSTACK_E2E_FEEDBACK_ADMIN_PASSWORD: FULLSTACK_E2E.feedbackAdminPassword,
  FULLSTACK_E2E_FEEDBACK_ADMIN_USER_ID: FULLSTACK_E2E.feedbackAdminUserId,
  FULLSTACK_E2E_MEMBER_EMAIL: FULLSTACK_E2E.memberEmail,
  FULLSTACK_E2E_MEMBER_PASSWORD: FULLSTACK_E2E.memberPassword,
  FULLSTACK_E2E_MEMBER_USER_ID: FULLSTACK_E2E.memberUserId,
  // PJ-01 / #976：真的持组织角色 `lead` 的那位（新建项目唯一有权的角色；admin 不行，U-4）。
  // ⚠ 这三行属 **`fixtureEnv`**（下发给 seed 脚本与 API 进程），合错对象 tsc 不报错但种子读不到。
  FULLSTACK_E2E_LEAD_EMAIL: FULLSTACK_E2E.leadEmail,
  FULLSTACK_E2E_LEAD_PASSWORD: FULLSTACK_E2E.leadPassword,
  FULLSTACK_E2E_LEAD_USER_ID: FULLSTACK_E2E.leadUserId,
  FULLSTACK_E2E_COLLABORATION_LEAD_EMAIL: FULLSTACK_E2E.collaborationLeadEmail,
  FULLSTACK_E2E_COLLABORATION_ORG_ID: FULLSTACK_E2E.collaborationOrgId,
  FULLSTACK_E2E_COLLABORATION_PROJECT_ID: FULLSTACK_E2E.collaborationFixtureProjectId,
  FULLSTACK_E2E_COLLABORATION_LEAD_PASSWORD: FULLSTACK_E2E.collaborationLeadPassword,
  FULLSTACK_E2E_COLLABORATION_LEAD_USER_ID: FULLSTACK_E2E.collaborationLeadUserId,
  FULLSTACK_E2E_COLLABORATION_MEMBER_EMAIL: FULLSTACK_E2E.collaborationMemberEmail,
  FULLSTACK_E2E_COLLABORATION_MEMBER_PASSWORD: FULLSTACK_E2E.collaborationMemberPassword,
  FULLSTACK_E2E_COLLABORATION_MEMBER_USER_ID: FULLSTACK_E2E.collaborationMemberUserId,
  FULLSTACK_E2E_COLLABORATION_ADMIN_EMAIL: FULLSTACK_E2E.collaborationAdminEmail,
  FULLSTACK_E2E_COLLABORATION_ADMIN_PASSWORD: FULLSTACK_E2E.collaborationAdminPassword,
  FULLSTACK_E2E_COLLABORATION_ADMIN_USER_ID: FULLSTACK_E2E.collaborationAdminUserId,
  // #552：真的持 `security-reviewer` 职能的那位（两职能不合并，I-5/V14）。
  // ⚠ 这三行属于 **`fixtureEnv`**（下发给 seed 脚本与 API 进程），不是 `modelProviderEnv`
  //   之类别的对象 —— 合错对象时 tsc **不报错**，但 seed 读不到，表现成「种子没生效」。
  FULLSTACK_E2E_SECURITY_REVIEWER_EMAIL: FULLSTACK_E2E.securityReviewerEmail,
  FULLSTACK_E2E_SECURITY_REVIEWER_PASSWORD: FULLSTACK_E2E.securityReviewerPassword,
  FULLSTACK_E2E_SECURITY_REVIEWER_USER_ID: FULLSTACK_E2E.securityReviewerUserId,
  // F192（#598）之后：`skill-review-gate.spec.ts` 的两条 team-only 草稿改由种子建
  // （原来走「完全新建」面板现场建，那条入口已被 F192 冻结）——理由见 fixture 里
  // `reviewedSkillName` 上方的说明。只种到「草稿」，扫描/提交/批准仍是用例现场的事。
  FULLSTACK_E2E_REVIEWED_SKILL_NAME: FULLSTACK_E2E.reviewedSkillName,
  FULLSTACK_E2E_DRAFT_ONLY_SKILL_NAME: FULLSTACK_E2E.draftOnlySkillName,
  // #435：种一个**真的跑得起来**的 Agent。provider/model 只有这一份字面量（见 fixture）。
  FULLSTACK_E2E_AGENT_ID: FULLSTACK_E2E.agentId,
  FULLSTACK_E2E_AGENT_NAME: FULLSTACK_E2E.agentDisplayName,
  FULLSTACK_E2E_AGENT_MODEL_PROVIDER: FULLSTACK_E2E.agentModelProvider,
  FULLSTACK_E2E_AGENT_MODEL_ID: FULLSTACK_E2E.agentModelId,
  // #467：第 8a 步要挂的那个 skill。必须是「已启用」——理由见 fixture 里的说明。
  FULLSTACK_E2E_MOUNTABLE_SKILL_ID: FULLSTACK_E2E.mountableSkillId,
  FULLSTACK_E2E_MOUNTABLE_SKILL_NAME: FULLSTACK_E2E.mountableSkillName,
  // #466：第 7 步录音用的线程 + 它的授权矩阵（为什么必须预置见 fixture）。
  FULLSTACK_E2E_RECORDING_THREAD_ID: FULLSTACK_E2E.recordingThreadId,
  FULLSTACK_E2E_RECORDING_THREAD_TITLE: FULLSTACK_E2E.recordingThreadTitle,
  // #493：第 8c 步要**用**的那个模板（必须 published）与它的落点议程环节（必须 active）。
  // 两者都只是前置条件，绑定行一条都不种——理由见 fixture 里的说明。
  FULLSTACK_E2E_BOUND_TEMPLATE_KEY: FULLSTACK_E2E.boundTemplateKey,
  FULLSTACK_E2E_BOUND_TEMPLATE_NAME: FULLSTACK_E2E.boundTemplateName,
  FULLSTACK_E2E_AGENDA_SEGMENT_ID: FULLSTACK_E2E.agendaSegmentId,
  FULLSTACK_E2E_AGENDA_SEGMENT_TITLE: FULLSTACK_E2E.agendaSegmentTitle,
};

/**
 * #466 —— 显式选中的确定性 ASR 上游。**这不是 mock fallback**，理由与
 * `modelProviderEnv` 逐条同型（见 `configured-realtime-asr-provider.ts` 文件头）：
 * `ConfiguredRealtimeAsrProvider` 只认这一组变量，没有 list、没有 map、没有 default。
 *
 * 不配它会怎样：WS 面以 `ASR_NOT_CONFIGURED` **诚实地失败**，界面上
 * 转写页 `rec-live-error` 显示「尚未配置…转录」（#4744 前是 `chat-live-recording-error`），
 * 绝不会冒出一段编造的转录。
 *
 * ⚠ `KERNEL_ASR_MODEL` 是一个**配置值**，不是源码里的字面量 ——
 *   contract.md §3 与 `no-hardcoded-model-list.test.ts` 都要求模型名不进源码。
 */
/**
 * #4789 —— 显式选中的出站邮件上游（`scripts/loopback-mail-provider.ts`）。**不是 mock fallback**：
 * 两个 Cloudflare transport 只认 `CLOUDFLARE_API_BASE_URL`，它在生产被禁止覆盖
 * （`infrastructure/cloudflare-email-api-base.ts`）；不起替身进程则发信以 `network` 诚实失败。
 *
 * ⚠ `MAIL_OUTBOX_WORKER_ENABLED=1`：验证邮件走 outbox，worker 默认只在生产开；不开它，
 *   注册之后**永远没有**邮件发出，替身里自然什么都没有。令牌由 HMAC 从 challengeId 推出、
 *   与「是否已投递」无关，所以开 worker 不影响既有 spec 读令牌（`readVerificationToken`）。
 * ⚠ `APP_PUBLIC_URL` 指向本 config 的 web 服务：邮件里的链接必须是浏览器真的打得开的那个源。
 * 常量唯一事实源：`e2e/fullstack-smoke-fixture.ts` 的 `MAIL_LOOPBACK`。
 */
const mailProviderEnv = {
  CLOUDFLARE_API_BASE_URL: `http://127.0.0.1:${mailProviderPort}/client/v4`,
  CLOUDFLARE_ACCOUNT_ID: MAIL_LOOPBACK.accountId,
  CLOUDFLARE_EMAIL_API_TOKEN: MAIL_LOOPBACK.verificationToken,
  CLOUDFLARE_TXN_EMAIL_API_TOKEN: MAIL_LOOPBACK.transactionalToken,
  MAIL_FROM: MAIL_LOOPBACK.mailFrom,
  APP_PUBLIC_URL: `http://127.0.0.1:${webPort}`,
  MAIL_OUTBOX_WORKER_ENABLED: "1",
};

const asrProviderEnv = {
  KERNEL_ASR_PROVIDER: "fullstack-loopback-asr",
  KERNEL_ASR_BASE_URL: `ws://127.0.0.1:${asrProviderPort}`,
  KERNEL_ASR_API_KEY: "fullstack-smoke-loopback-asr-key-not-a-secret",
  // Voice is explicitly injected by start-fullstack-smoke-api.ts using this
  // isolated supplier port; production reads only the shared chat model config.
  KERNEL_ASR_MODEL: "loopback-transcribe",
  // 收尾等待：本地回环是毫秒级的，15 秒的生产默认值只会让失败等满 15 秒。
  KERNEL_ASR_FINISH_GRACE_MS: "5000",
  /**
   * `EnvTranscriptionPolicyProvider` 没配阈值就**拒绝入库**（设计如此，D-1 未裁决，
   * 该 bundle 不许自己挑一个数）。实测：不配它，第 7 步红在
   * `ingest failed: RECORDING_LOW_CONFIDENCE_THRESHOLD is not set` —— 门是活的。
   *
   * ⚠ 变量名取自 `env-transcription-policy.ts` 的 `LOW_CONFIDENCE_THRESHOLD_ENV`，
   *   不是猜的。第一版按 `KERNEL_` 前缀猜了一个，整条链路跑通但落库被拒。
   *
   * 回环上游回 0.97，阈值 0.5 ⇒ 判定为**不低置信度**。这让 `lowConfidence`
   * 有一个真实判据，而不是恒 false。
   */
  RECORDING_LOW_CONFIDENCE_THRESHOLD: "0.5",
};

/**
 * #435 —— 显式选中的确定性模型提供方。**这不是 mock fallback。**
 *
 * `ConfiguredModelProvider` 只认 `KERNEL_MODEL_PROVIDER` 这一个名字，并且拒绝任何与 run
 * 快照里 `model_provider` 不同的值（`configured-model-provider.ts:60-73`）——那里没有
 * list、没有 map、没有 "default"，所以**不存在**「悄悄退回到它」的路径。被测的仍然是
 * 真实适配器走真实 HTTP，只是上游是一个我们能预测其输出的进程；这与
 * `apps/api/tests/agent-runtime/no-tool-run-writeback.test.ts:108-137` 是同一套做法。
 *
 * 不配它会怎样：run 以 `MODEL_PROVIDER_NOT_CONFIGURED` **诚实地失败**，
 * 界面上 `chat-live-agent-run-status` 显示 failed，绝不会冒出一条编造的回复。
 */
const modelProviderEnv = {
  // Official role snapshots pin dashscope. Alias it only in this explicit
  // loopback fixture; this does not configure a real provider or prove quality.
  KERNEL_LOOPBACK_PROVIDER_ALIASES: "dashscope",
  KERNEL_GUIDED_SEARCH_URL: `http://127.0.0.1:${modelProviderPort}/search`,
  KERNEL_MODEL_PROVIDER: FULLSTACK_E2E.agentModelProvider,
  KERNEL_MODEL_BASE_URL: `http://127.0.0.1:${modelProviderPort}`,
  // 仅供本地回环进程校验存在性；`ConfiguredModelProvider` 要求 apiKey 非空才认为「已配置」。
  KERNEL_MODEL_API_KEY: "fullstack-smoke-loopback-key-not-a-secret",
  /**
   * #548 —— 与上面几条不同：这条**不是**为了让某个用例跑通，而是 API 进程**根本起不来**。
   *
   * `MODEL_CREDENTIAL_KEY` 缺失时 `credentialCipherFromEnv()` 抛错，`NestFactory.create`
   * 整个失败 —— 实测症状就是本 job 的
   * `[WebServer] Error: missing env var MODEL_CREDENTIAL_KEY` +
   * `Process from config.webServer was not able to start`，一条用例都没跑到。
   * 缺 key 是启动失败而不是静默降级，这是 `aes-credential-cipher.ts` 文件头写死的取舍；
   * 因此**每一个起 API 进程的地方**都得供一个，本文件是其中之一。
   */
  MODEL_CREDENTIAL_KEY: "fullstack-smoke-credential-key-not-a-secret",
  /**
   * `skill-agent-import-usecase-audit.spec.ts` ③ —— 模型 A skill 试跑要一个 modelId
   * （skill 本身没有 `model_provider`/`model_id` 列，见 `trial-run-skill.ts` 头注）。
   * 复用同一个 loopback provider/modelId：不给它配 ⇒ `MODEL_UNAVAILABLE`，
   * 那条用例会诚实地红在"没配置"而不是"接线错了"，两种红不该混在一起排查。
   */
  KERNEL_SKILL_TRIALRUN_MODEL_ID: FULLSTACK_E2E.agentModelId,
  KERNEL_SURVEY_MODEL_ID: FULLSTACK_E2E.agentModelId,
};

export default defineConfig({
  testDir: "./e2e",
  // Real AIDT Agent acceptance owns an external, explicitly opted-in supplier stack.
  // Keep this exact file out of the deterministic supplier-fixture lane.
  testIgnore: ["**/aidt-v2-student-journey.spec.ts", "**/aidt-v2-courses.spec.ts", "**/aidt-v2-context-prepared.spec.ts", "**/aidt-v2-completion.spec.ts", "**/aidt-v2-completion-continuation.spec.ts", "**/aidt-v2-deliverables.spec.ts", "**/aidt-v2-s2-supplement.spec.ts", "**/aidt-native-draft-zero.spec.ts", "**/aidt-member-existing-zero.spec.ts"],
  /**
   * #3002 —— **每条 journey 必须有自己的 outputDir**，否则 CI 上取不到失败产物。
   *
   * Playwright 在每次 run 开始时会**整个删掉** outputDir（`createRemoveOutputDirsTask`，
   * playwright/lib/runner/index.js `removeFolders([outputDir])`，除非 `--preserve-output`）。
   * `harness-verify.yml` 的 `e2e-full` job 里**顺序**跑三趟 playwright：
   *   ① `verify:full` → `verify:fullstack-smoke:raw`
   *   ② `verify:chat-read`
   *   ③ `verify:self-service-profile`
   * 三份 config 此前都用默认 outputDir（`apps/web/test-results`）⇒ 后一趟开跑就把前一趟的
   * `error-context.md` / `trace.zip` / 失败截图删干净。上传步骤在最后，只可能看见第③趟的产物；
   * 而第③趟通常是绿的、产物为空 ⇒ artifact 里只剩 `evidence/ci/e2e.log`。
   * 这正是 #3000 调查「卡死在没有 trace、只能靠猜、猜出一个被反证推翻的假设」的原因。
   *
   * 放在 `test-results/` **子目录**下：删除只作用于自己这一层（`removeFolders` 收的是
   * 具体 outputDir，不碰兄弟目录），同时仍被 `.gitignore` 里覆盖 test-results 的那条规则与
   * workflow 的 `path: apps/web/test-results/` 一起罩住，上传路径不用改。
   * 机械门控见 `.harness/scripts/lint-e2e-artifact-isolation.test.ts`。
   */
  outputDir: "test-results/fullstack-smoke",
  // #458 的写路径门控单独成文件（原因见该文件头），与 #387 共用同一套 webServer 与同一个库。
  // #492 的 `core-loop.spec.ts` 是核心闭环八步的验收规格**兼进度板**：未实现的步骤用
  // `test.fail()` 显式红着，不许 skip —— skip 会制造「闭环已通」的错觉。
  //
  // ⚠ 三个 project，一套 webServer，一个 docker 栈，一个 CI job。
  //   `webServer` 是 **config 级**的，它的启动命令里写死了 `seed-fullstack-smoke.ts`；
  //   而 #492 步骤 1 要验「注册**第一个**用户」，需要一个**零用户**的库。
  //   project 级能各自带 setup 与依赖，所以顺序由 `dependencies` 排，而不是另开一个 config：
  //
  //       seeded  ──▶  core-loop-reset  ──▶  core-loop-empty-db
  //     （吃种子的全部 spec）   （清库）        （只有 @empty-db 那一条）
  //
  //   清库在所有吃种子的 spec 之后才发生，因此 #387 / #458 / 步骤 2·5·6a 不受影响。
  //   反证复现：`CORE_LOOP_COUNTERPROOF=1 pnpm run verify:fullstack-smoke`（步骤 1 必红）。
  //
  // ⚠ #496 的 `canvas-template-create-smoke.spec.ts` 必须排在 **`seeded`** 里：它要用
  //   种子里的平台管理员登录。排进 `core-loop-empty-db` 会跑在 `core-loop-reset` 清过的
  //   库上，那时连账号都没有 —— 它会红，但**不是因为对的原因**。
  projects: partitionSmokeProjects([
    // #633（人类裁决 2026-08-06）：`core-loop.spec.ts` 是唯一接入发布门（backend-gates.yml
    // `deploy` 前置条件）的 spec —— 5 分钟合并→上线 SLA 不允许再等另外 5 个 spec 跑完，
    // #631 也报过「核心闭环步骤 1 被无关 spec 的抖动拖累」。因此它必须是**独立 project**，
    // 不与下面 `seeded` 混在同一个 project 里跑（同一 project 内的文件共享调度顺序，
    // 相当于隐式耦合）。核心闭环三个 project（本项 + reset + empty-db）与 `seeded`
    // **互不 dependencies**：
    //   · backend-gates.yml 的 `verify:core-loop` 只跑 `--project=core-loop-empty-db`，
    //     Playwright 沿 dependencies 反解只会拉起 core-loop-seeded → core-loop-reset →
    //     core-loop-empty-db 三个，`seeded` 完全不参与，这是速度的来源。
    //   · harness-verify.yml 的 `verify:fullstack-smoke` 跑 `--project=seeded-github-import`
    //     （沿 dependencies 反解先跑 `seeded` 再跑它自己，见下方 `seeded-github-import`
    //     project 头注），信息性、不阻塞合并（人类裁决：module verify 继续阻塞，
    //     浏览器 e2e 不再阻塞合并）。
    // ⚠ 代价：两条 project 链不再共享「reset 前所有种子态 spec 必须先跑完」这条保证
    //   （旧版靠 core-loop-reset dependencies: ["seeded"] 保证）。这个保证只有在**同一次
    //   Playwright 调用里两条链都被选中**时才有意义——而现在两条链在 CI 里从来不会同时
    //   被同一次调用选中（各自 `with-test-isolation` 独立起栈），本地如果手动不带
    //   `--project` 跑全量，两条链间的相对顺序不再保证，可能出现「seeded 那 5 个 spec
    //   跑在被 core-loop-reset 清过的库上」——如果需要本地全量回归，请用
    //   `pnpm run verify:full`，它会依次、各自独立地跑 `seeded` 与 `core-loop`
    //   （两次独立 with-test-isolation 起栈，见 package.json），不会互相踩。
    {
      name: "seeded",
      testMatch: [
        "fullstack-smoke.spec.ts",
        "chat-board-target-placement.spec.ts",
        "i18n-brain-navigation.spec.ts",
        "chat-memory-recall-presentation.spec.ts",
        "organization-brain-publication-journey.spec.ts",
        "i18n-public-design-share.spec.ts",
        "i18n-about-me.spec.ts",
        // Anonymous sharing layout/error regressions; real persistence uses its isolated API lane.
        "chat-public-share.spec.ts",
        "guided-research-runtime.spec.ts",
        "i18n-research-entry.spec.ts",
        "i18n-interview-journey.spec.ts",
        "i18n-recording-journey.spec.ts",
        "i18n-survey-journey.spec.ts",
        // Trust-console preview is deterministic, but keeping it in a CI-reachable project
        // prevents the browser acceptance contract from silently becoming local-only.
        "guided-research-trust-console.spec.ts",
        "digital-interview-research-quality.spec.ts",
        "digital-interview-report-export-live.spec.ts",
        "research-report-export-live.spec.ts",
        "study-workflow-actions.spec.ts",
        "interview-expert-library-live.spec.ts",
        "digital-interview-intake-failure-live.spec.ts",
        "digital-interview-density-live.spec.ts",
        "survey-complete-flow.spec.ts",
        "survey-trusted-publishing.spec.ts",
        // AG04：/agent 目录从左栏导航可达（种子 lead 登录后点入口，不是 goto 直连）。
        "agent-directory-entry-point.spec.ts",
        // #4582：项目中枢第三批真栈走查（问卷答卷入证据 / 大脑空态 / AI 权限关来源 / 观察者脱敏）。
        "project-hub-b3-walkthrough.spec.ts",
        "project-aidt-native.spec.ts",
        "aidt-member-collaboration.spec.ts",
        "aidt-entity-chat.spec.ts",
        "aidt-interview-recording-scroll.spec.ts",
        "aidt-definition-entities.spec.ts",
        "aidt-test-entities.spec.ts",
        "project-invited-list-persistence.spec.ts",
        // #2490：controller 路由 ↔ rewrite 成对的**运行时**反证（静态 lint 之外的那一半）。
        "rewrite-coverage-live-smoke.spec.ts",
        "capability-mutate-smoke.spec.ts",
        "canvas-template-create-smoke.spec.ts",
        // ⚠ R2（画布模板重设计）同理排在 `seeded`：它同样用种子里的平台管理员登录，
        //   验的是模板库屏对照 `Design.pdf` §3/§7 的实现完成度（卡片网格/A1 缩略图/
        //   真实标签筛选/改名换标签），与上一行那个验契约行为的 spec 分工不同。
        "canvas-template-library-design.spec.ts",
        // ⚠ 2026-09-01（#2469）同理排在 `seeded`：它同样用种子里的平台管理员登录。
        //   验的是「贴纸整体有没有被贴纸网格外层 overflow-hidden 腰斩」——跟上一行
        //   验「贴纸内文字有没有被裁切」是两层不同的断言，理由见文件头注。
        "canvas-tpl-sticky-not-clipped.spec.ts",
        // ⚠ #520 与 #496 同理，必须排在 `seeded` 里：它要用种子里的组织管理员登录。
        "skill-create-smoke.spec.ts",
        // ⚠ #552 同理排在 `seeded`：它要用种子里的三个账号（提交人 / 第二评审人 /
        //   安全评审人）以及 `skill_reviewer_functions` 里的职能指派。
        "skill-review-gate.spec.ts",
        // ⚠ PJ-01 / #976 同理排在 `seeded`：它要用种子里的 `lead`（新建项目唯一有权的角色）
        //   与 consultant（反证：非 lead 必须被服务端拒绝）两个账号。
        "project-create-smoke.spec.ts",
        "i18n-workflow-runs.spec.ts",
        "i18n-live-tasks.spec.ts",
        "i18n-project-list.spec.ts",
        "i18n-project-workbench.spec.ts",
        "i18n-project-general-overview.spec.ts",
        // ⚠ #853 同理排在 `seeded`：它要用种子里的 sentinel 工作坊（`FULLSTACK_E2E.projectId`）
        //   与该工作坊的 facilitator（`FULLSTACK_E2E.email`，agendaSegment.create 只属这个角色）。
        "agenda-segment-create-smoke.spec.ts",
        // ⚠ 蓝本管理闭环 + 契约缺口审计（2026-08-15 由 blueprint-to-project-journey.spec.ts
        //   重命名，见 issue #1323——旧名暗示测试走到了「建项目」，实际没有，见文件头注）
        //   同理排在 `seeded`：它要用种子里的组织管理员（`FULLSTACK_E2E.adminEmail`，
        //   唯一能写蓝本的角色）与 sentinel 项目（`FULLSTACK_E2E.projectId`，F29
        //   缺口门控那条用它做 404 归因排除）。
        "blueprint-contract-gap-audit.spec.ts",
        // ⚠ F208 同理排在 `seeded`：它同样要用种子里的组织管理员（唯一能写蓝本的角色）。
        //   它与上面那条互补——上面测的是蓝本管理闭环与契约缺口，这条专测
        //   「16 项配置全部是结构化面板」在真栈里成立（人类 2026-08-18 批评的正是
        //   「每个配置菜单都是一个 textbox」，组件测试是对着 mock 断的，这条对着真栈断）。
        "blueprint-designer-16-panels.spec.ts",
        // ⚠ F961 同理排在 `seeded`：它要用种子里的 sentinel 工作坊
        //   （`FULLSTACK_E2E.projectId`）与该工作坊的 facilitator——分组编排
        //   （`updateGrouping`）只属这个角色，而访谈对象表嵌在组卡内，没有组就无处可填。
        //   它会往 sentinel 工作坊里真实建一个分组：全仓 `grep project-prep-groups`
        //   确认没有任何别的 spec 断言「分组为空」，不会像 #520/#496 那样把别人写脏。
        "interview-subjects-smoke.spec.ts",
        // ⚠ #1666 同理排在 `seeded`：它要用种子里的 sentinel 工作坊
        //   （`FULLSTACK_E2E.projectId`，本次种子给它补了一份真实
        //   `project_workflow_orchestration`，`saveAsOrgTemplate` 要读到东西才能另存）、
        //   该工作坊的 facilitator（`FULLSTACK_E2E.email`）、以及 `leadEmail`
        //   （持久化反证要用它新建一个全新的隔离项目，避免往共享种子项目上做
        //   覆盖式写）。
        "save-as-org-template-smoke.spec.ts",
        // ⚠ P2（#1561）图像通道诚实降级：同理排在 `seeded`——它要用种子里可运行的
        //   agent（`FULLSTACK_E2E.agentId`）与确定性上游 `loopback-model-provider.ts`
        //   （回显真实收到的 userText，是本用例证明"图像通道真的组装进 ModelCallInput"
        //   的关键取证点）。
        "chat-vision-honest-degrade.spec.ts",
        // ⚠ F48/F49 同理排在 `seeded`：它要用种子里三个角色（引导师 `email` 挂 skill/
        //   发消息、非管理员 `memberEmail` 做 D3 反证、`adminEmail` 处置）与现成的
        //   可挂载 skill / 可运行 agent——同 `chat-vision-honest-degrade.spec.ts` 的理由，
        //   复用现成夹具，不重新发明 chat 链路。
        "feedback-loop-smoke.spec.ts",
        // ⚠ B1.6/B3.8（草稿/收件箱 E2E）同理排在 `seeded`：复用同一套种子里的
        // 引导师（`FULLSTACK_E2E.email`，草稿是 per-user 私有资源）与组织管理员
        // （`FULLSTACK_E2E.adminEmail`，收件箱要求分诊角色 `canTriage`，同
        // `feedback-loop-smoke.spec.ts` 管理员那条用例的权限来源）。
        "feedback-drafts-smoke.spec.ts",
        "inbox-smoke.spec.ts",
        // ⚠ B4.7（设计工作台端到端）同理排在 `seeded`：它同样要用种子里的组织管理员
        //   （`FULLSTACK_E2E.adminEmail`，收件箱/深化按钮要求 `canTriage`）。
        "design-workbench-smoke.spec.ts",
        // ⚠ 2026-08-27 chat 模拟（`TemplateSimulateDialog`）同理排在 `seeded`：它同样
        //   要用种子里的组织管理员（`FULLSTACK_E2E.adminEmail`，唯一有权改模板的角色）。
        //   来源模板现场建 + 发布（复用 #496 已门控的路径），不往种子里塞——理由同
        //   `mintSourceKey` 那段：往种子里加一条 published 行会打红管理员空态反空转断言。
        "canvas-template-simulate-smoke.spec.ts",
        // ⚠ 五条核心旅程里，不往目录/模板库留下持久污染的三条排在这里：
        //   ①用户注册（走的是全新组织，不碰种子组织的任何空态断言）、
        //   ②组织管理（团队/邀请是种子组织自己的写路径，同样不影响别的 spec 的空态）、
        //   ⑤语音+skill+跨渠道上下文（复用种子里已经存在的可挂载 skill/可运行 agent/
        //   录音线程，不新造任何会被别的 spec 断言"应为空"的持久资源）。
        //   另外两条（③ skill 导入、④ canvas 模板新建）**不能**排在这里——理由见下面
        //   `seeded-github-import` project 头注，它们跟着 `skill-agent-import-
        //   usecase-audit.spec.ts` 一起排在那个"跑在 seeded 之后"的 project 里。
        "core-journey-01-registration.spec.ts",
        // #4789：出站邮件回环自证（注册验证邮件进替身 + fault=reject 反证）。只注册自己的新用户，不碰种子。
        "mail-loopback-smoke.spec.ts",
        "core-journey-02-org-management.spec.ts",
        "core-journey-05-voice-skill-multichannel-context.spec.ts",
        // #3967: real Board HTTP + authenticated WS with three independently logged-in
        // users. Reuses the seeded admin/lead/consultant identities through the fixture
        // fallback in the spec; it creates and archives its own private Board.
        "whiteboard-live.spec.ts",
      ],
      grepInvert: EMPTY_DB_TAG_RE,
    },
    {
      name: "workspace-friends",
      testMatch: ["workspace-friends.spec.ts", "workspace-meetings.spec.ts"],
      retries: 0,
      workers: 1,
    },
    {
      // Import official roles after empty-catalog checks, in explicit order.
      name: "official-digital-human",
      testMatch: ["digital-human-journey.spec.ts"],
      dependencies: ["seeded", "board-collaboration-regressions"],
      retries: 0, // Published imports persist; retry cannot restore pending state.
      workers: 1,
      fullyParallel: false,
    },
    {
      name: "realtime-voice",
      use: { actionTimeout: 30_000 },
      testMatch: ["realtime-voice-journey.spec.ts"],
      dependencies: ["official-digital-human"],
      retries: 0,
      workers: 1,
    },
    {
      name: "official-role-workflow",
      testMatch: ["w029-browser-journey.spec.ts"],
      dependencies: ["official-digital-human"],
      retries: 0,
      workers: 1,
      fullyParallel: false,
    },
    {
      name: "board-image-ingress",
      testMatch: ["board-image-ingress-acceptance.spec.ts"],
      dependencies: ["official-role-workflow", "realtime-voice"],
      workers: 1,
      fullyParallel: false,
      retries: 0,
      timeout: 120_000,
    },
    {
      /**
       * 「agent/skill 从 GitHub 导入 → 文件浏览+编辑 → 后台测试 → chat `#` 调用」
       * 这条用户旅程的验收线**不能**并进上面的 `seeded`（尽管它同样要用种子里的组织
       * 管理员与 sentinel 项目）——它的用例①会真的往 skill 目录里落一行 GitHub 导入的
       * skill，而 `skill-create-smoke.spec.ts`（在 `seeded` 里）断言的是**目录从空态
       * 起步**（`skill-catalog-empty`，验证种子不预置示例 skill）。
       *
       * Playwright 不按 `testMatch` 数组声明的顺序跑文件，而是按发现到的文件名
       * **字典序**（`playwright test --list` 实测可证）：`skill-agent-import-...`
       * 排在 `skill-create-smoke` 之前，于是用例①的导入会先跑，把目录写脏，
       * `skill-create-smoke.spec.ts:81` 的空态断言随之打红——这不是两条用例谁的
       * 断言错了，是**同一个 project 内的隐式字典序**这件事本身靠不住（今天靠字母
       * 巧合躲过，明天随便一个新文件名就能把顺序打乱）。
       *
       * 用 `dependencies` 把它拆成单独 project、显式排在 `seeded` **之后**，
       * 而不是给用例①加"导入后自清理"：skill 契约目前没有任何删除路径能把一个
       * 真实导入的 skill 从目录里摘掉（`hardDeleteSkill` 契约里 `out: z.never()`，
       * 明写着"没有成功形状"，恒被拒绝，见 `packages/contracts/src/skills.ts` 头注
       * `KNOWN_CONTRACT_GAPS.S1`）——伪造一条清理路径反而会在验收线里悄悄验证一个
       * 不存在的能力。两条用例的断言力度都不削弱：`skill-create-smoke` 的空态
       * 断言继续对着一个真空目录跑，`skill-agent-import-usecase-audit` 的导入
       * 断言继续对着真实 GitHub 内容跑，只是执行顺序从"字典序巧合"变成
       * "Playwright dependency graph 显式保证"。
       *
       * ⚠ 核心旅程③（`core-journey-03-skill-lifecycle-chat.spec.ts`）同理排在这里：
       *   它同样会真实导入一个 GitHub skill 并留在目录里。核心旅程④
       *   （`core-journey-04-canvas-template-lifecycle-chat.spec.ts`）也排在这里，
       *   平台管理员发布新模板后，由另一组织的引导师实际绑定。
       */
      name: "seeded-github-import",
      testMatch: [
        // Display authoring imports Work Skills; keep it after catalog-empty assertions.
        "entity-localization.spec.ts",
        "i18n-platform-model-tests.spec.ts",
        "platform-model-catalog-i18n.spec.ts",
        "skill-agent-import-usecase-audit.spec.ts",
        "core-journey-03-skill-lifecycle-chat.spec.ts",
        "core-journey-04-canvas-template-lifecycle-chat.spec.ts",
        // 项目中枢 R10：邀请 → 加入 → 建 chat → 分享 → 项目大脑。有状态（把种子 member 真的加进
        // sentinel 项目、留下一条全场 chat），同旅程 ③ ④ 排在这条链。
        "core-journey-06-project-invite-chat-share.spec.ts",
        // BV01 owns its Board lifecycle and can run after the seeded empty-state assertions.
        "board-fabric-surface.spec.ts",
        // BV12–BV14 exercise canonical layout commands against the real Board stack.
        "board-selection-layout.spec.ts",
        // Board library mutations create their own resources and remove them in a strict hook.
        // Keep them after the seeded catalog-empty assertions, alongside the Fabric lifecycle.
        "board-library-management.spec.ts",
        // Iteration 03 owns continuous Sticky/Text input and batch operation boundaries.
        "board-thinking-input.spec.ts",
        // Iteration 04 owns rich visual objects and verifies their canonical state across
        // two clients, undo/redo, and a persisted reload boundary.
        "board-visual-content.spec.ts",
        // Iteration 05 owns Panels, Groups, semantic Connectors, layer operations,
        // rotated transforms, and cross-client spatial persistence.
        "board-spatial-relationships.spec.ts",
        // Draw preview/cancellation remains in smoke. The 30-minute meeting-room
        // acceptance runs in its dedicated Board CI lane with a private ledger key.
        "board-drawing-live-preview.spec.ts",
        // Screenshot feedback owns disposable Boards; keep its save/reload assertions CI-reachable.
        "board-feedback-20261005.spec.ts",
        // R09 owns disposable Boards/tenant and shares this existing isolated stack.
        "board-files-acceptance.spec.ts",
        "board-file-mixed-preview.spec.ts",
      ],
      grepInvert: EMPTY_DB_TAG_RE,
      // Official imports must follow seeded empty-catalog checks and precede
      // later mutation journeys; dependency ordering also survives parallel CI.
      dependencies: ["official-role-workflow", "realtime-voice", "board-image-ingress", "board-unified-mobile", "research-ux-r4"],
    },
    {
      // R4 has no dependency on the separately delivered R2/R3 product changes.
      name: "research-ux-r4",
      testMatch: ["research-ux-rounds.spec.ts"],
      grep: /R4 /,
      dependencies: ["seeded"],
    },
    {
      // New Board regressions use the existing fresh runtime after empty-state checks.
      name: "board-unified-desktop",
      testMatch: [...BOARD_UNIFIED_REGRESSION_SPECS],
      dependencies: ["seeded"],
      workers: 1, fullyParallel: false, retries: 0,
      use: {...devices["Desktop Chrome"], viewport: {width: 1440, height: 900}},
    },
    {
      // Physical canvas keyboard interaction must also fit a narrow viewport.
      name: "board-unified-mobile",
      testMatch: ["board-widget-keyboard.spec.ts"],
      dependencies: ["board-unified-desktop"],
      workers: 1, fullyParallel: false, retries: 0,
      use: {...devices["Desktop Chrome"], viewport: {width: 390, height: 844}},
    },
    {
      // In the CI seeded-github-import dependency closure, after empty-catalog checks.
      // The lock-wait producer needs privileged fixture setup on the SAME isolated PG;
      // keep both collaboration regressions serial, ahead of other Board mutations.
      name: "board-collaboration-regressions",
      testMatch: ["board-acl-race.spec.ts", "board-shared-outbox.spec.ts"],
      dependencies: ["seeded"],
      workers: 1,
      fullyParallel: false,
      timeout: 180_000, // ACL subprocess already has its own bounded 150s deadline.
      retries: 0,
    },
    {
      /**
       * F965 —— 「成果沉淀」tab 真栈截图取证（`project-results-shots.spec.ts`），
       * 供 rev-uiux 对齐 `ui-preview/project-v2/uc-00-3-results-*.png` 十张基准图。
       *
       * ⚠ **不是规格，是取证工具**（零 expect，只截图），同 `chat-main-shots.spec.ts`
       *   的理由：没有断言的 spec 接进被 CI 门控自动选中的 project 只会一直绿，
       *   等于加一条不会红的耗时步骤。因此**独立成一个具名 project**、不放进
       *   `seeded` 自己的 `testMatch` 数组——`harness-verify.yml` 的
       *   `verify:fullstack-smoke` 只显式点 `--project=seeded-github-import`
       *   （沿 `dependencies` 反解拉起 `seeded`），不会拉起这个 project，
       *   本 project 只由 `pnpm run shots:project-results` 显式点名调用。
       * ⚠ `dependencies: ["seeded"]` 复用同一次 `seeded` 起栈与种子（同
       *   `seeded-github-import`），不是第二份栈定义——种子里没有为这个项目预置
       *   `backflow`/`provenance` 数据，拍到的「成果去向/审计与反馈」两节是真实空态，
       *   已在 spec 文件头注里如实标注。
       */
      name: "project-results-shots",
      testMatch: ["project-results-shots.spec.ts"],
      grepInvert: EMPTY_DB_TAG_RE,
      dependencies: ["seeded"],
    },
    {
      name: "core-loop-seeded",
      testMatch: ["core-loop.spec.ts"],
      grepInvert: EMPTY_DB_TAG_RE,
    },
    {
      name: "core-loop-reset",
      testMatch: ["core-loop-reset.setup.ts"],
      // #633：改依赖 core-loop-seeded（不再是 seeded）—— 见上面 project 数组头部注释。
      dependencies: ["core-loop-seeded"],
    },
    {
      name: "core-loop-empty-db",
      testMatch: ["core-loop.spec.ts"],
      grep: EMPTY_DB_TAG_RE,
      dependencies: ["core-loop-reset"],
    },
    {
      /**
       * F01（phase-12-uiux-foundation/interaction-primitives）—— 弹层原语键盘可达性回归。
       * 目标页 `/kitchen-sink` 是纯静态设计系统展示页，不读 DB、不需要登录态，因此
       * 不依赖 `seeded`/`core-loop-*` 任何一条种子链，独立成一个不带 dependencies 的
       * project，只复用 config 顶层已经起好的 web 服务器。
       *
       * F02 —— `overlay-primitives-kitchen-sink.spec.ts`（select/tooltip + kitchen-sink
       * 展示区完整性）同一前提（同一页面、同样不需要种子/登录），并入同一个 project 的
       * testMatch，不另起 project/依赖链。
       *
       * F04（phase-12-uiux-foundation/motion-microinteraction）——
       * `motion-orchestration-reduced-motion.spec.ts`（消息到达编排动效的
       * `prefers-reduced-motion: reduce` 降级）同样落在 `/kitchen-sink`
       * （`MessageEntranceGallery`），同一前提，并入同一 project。
       *
       * F10 —— `composite-primitives-kitchen-sink.spec.ts`（Table/Menu/Pagination 复合
       * 组件展示区完整性 + Pagination 页码/游标两种交互）同一前提，同样并入。
       *
       * #2512 —— `icon-rail-short-viewport.spec.ts`（IconRail 短视口三段布局：中段滚动、
       * 头像固定、键盘焦点可见、紧凑模式 tooltip）落在 `/kitchen-sink` 的 `AppShell`，
       * 同一前提，同样并入。
       */
      name: "overlay-primitives-keyboard",
      testMatch: [
        "overlay-primitives-keyboard.spec.ts",
        "overlay-primitives-kitchen-sink.spec.ts",
        "motion-orchestration-reduced-motion.spec.ts",
        "composite-primitives-kitchen-sink.spec.ts",
        "icon-rail-short-viewport.spec.ts",
      ],
    },
    {
      /**
       * F08（phase-12-uiux-foundation/accessibility-guardrails）—— axe-core
       * `image-alt` 规则回归。同 `overlay-primitives-keyboard`：目标页 `/kitchen-sink`
       * 是纯静态设计系统展示页（`AppShell` 顶栏含组织头像 `<img>`、`ButtonGallery`/
       * `PrimitivesGallery` 含大量 `lucide-react` 图标），不读 DB、不需要登录态，
       * 独立成一个不带 dependencies 的 project，只复用 config 顶层已经起好的 web 服务器。
       */
      name: "axe-image-alt",
      testMatch: ["axe-image-alt.spec.ts"],
    },
    {
      /**
       * F06（phase-12-uiux-foundation/accessibility-guardrails）—— axe-core
       * `cat.keyboard` 规则组回归。同 `axe-image-alt`：目标页 `/kitchen-sink`
       * 不读 DB、不需要登录态，独立成一个不带 dependencies 的 project，只复用 config
       * 顶层已经起好的 web 服务器。
       */
      name: "axe-keyboard-focus",
      testMatch: ["axe-keyboard-focus.spec.ts"],
    },
    {
      /**
       * UC-17.8 B6.5 —— 研发闭环四屏（草稿 / 收件箱 / PM 设计工作台 / 设计详情）在
       * 375 / 768 / 1280 三档视口不横向溢出（uiux-standards U8）。目标页
       * `/preview/feedback-design-loop` 是取材页，数据全由 spec 内 `page.route()` 夹具提供
       * （与截图脚本共用 `scripts/lib/design-loop-fixtures.mjs`），不读 DB、不需要登录态——
       * 同 `axe-keyboard-focus`：独立成一个不带 dependencies 的 project，只复用起好的 web 服务器。
       */
      name: "design-loop-responsive",
      testMatch: ["design-loop-responsive.spec.ts"],
    },
    {
      /**
       * UC-17.8 B5.3 迭代 10 —— 原型画布四条主链路（起手模板→生成中→建议 chips /
       * 画板缩放平移聚焦 / 点选节点 + 属性面板 setProps / 版本历史预览 + 导出下载）。
       * 与 `design-loop-responsive` 同一取材页与同一份 `page.route()` 夹具，故同样
       * 独立成不带 dependencies 的 project，只复用起好的 web 服务器。
       */
      name: "design-prototype-loop",
      testMatch: ["design-prototype-loop.spec.ts"],
    },
    {
      /**
       * 迭代 22 —— 发布与分享：设计者那一侧（发布 → 拿到链接 → 取消发布）与访客那一侧
       * （`/d/<token>` 翻页、点得动的跳转、375px 不横向溢出、链接打不开时的话）。
       *
       * 与上面两条同一份 `page.route()` 夹具，访客页那几条另外自带
       * `/public/design-shares/*` 的路由夹具——不读 DB、不需要登录态（分享页本来就是
       * 给没账号的人点的），所以同样独立成不带 dependencies 的 project。
       */
      name: "design-share",
      testMatch: ["design-share.spec.ts"],
    },
  ], process.env.FULLSTACK_SMOKE_PARTITION),
  fullyParallel: false,
  /**
   * UC-17.8 B4——⚠ 这条 retries 是防御性兜底，不是这一轮排查的结论。补充证据推翻了
   * 「CPU 饥饿」猜想：给 `feedback-drafts-smoke.spec.ts`① 加了 90s 超时后，同一次跑里
   * 原始尝试与自动重试（都在**没有另一个 worker 并发**的情况下单独跑）在**同一行**
   * `feedback-kind-需求` 上确定性地各卡满 90s——说明这不是偶发资源竞争，是这个文件
   * 独有的某种真实状态问题（`feedback-loop-smoke.spec.ts` 同一组件同一按钮在同一次
   * 运行里稳定通过），retries 本身治不了它。真正的排查手段是 `clickWithDiagnostics`
   * （见该 spec 文件）：先短超时试点击，失败就把 DOM 现场打进 job log，退回
   * `{force:true}` 不再无诊断地卡满全部预算。这里保留 `retries: 1` 作为其余 74 条
   * 用例的兜底（CI 共享单进程 dev server 下确有偶发资源竞争的历史先例），但不再声称
   * 它解释或修好了这个具体失败。
   */
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["line"], ["json", { outputFile: "test-results/fullstack-smoke.json" }]]
    : "list",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    ...devices["Desktop Chrome"],
    /**
     * #466 —— 麦克风权限 + 假音频源。
     *
     * `--use-fake-device-for-media-stream` 给的是 Chrome 自己合成的一段音频
     * （不是静音），所以 `getUserMedia` → `AudioContext` → PCM16 这条链路上跑的是
     * **真实的浏览器采音代码**，只是设备是虚拟的。**没有**在任何地方打桩
     * `MediaRecorder` / `getUserMedia`：那样就只是在测我们自己的桩。
     *
     * `--use-fake-ui-for-media-stream` 让权限提示自动允许 —— headless 里没有人能点它。
     * `permissions: ["microphone"]` 是同一件事的 Playwright 侧表达，两个都留着：
     * 前者管提示，后者管权限状态。
     */
    permissions: ["microphone"],
    launchOptions: {
      // Headed Chromium on Retina macOS otherwise doubles CDP wheel deltas,
      // even when the browser context reports devicePixelRatio=1 (#5975).
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--force-device-scale-factor=1"],
    },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    // #435：模型提供方排在 API 之前 —— API 启动时就把 provider 配置读死了
    // （`readModelProviderConfig` 在组装期读一次，见 `configured-model-provider.ts:38-49`），
    // 但真正的连接发生在 run 执行时，所以顺序上只要它先 ready 即可。
    // #466：确定性 ASR 上游。与模型提供方同理，只要在 API 之前 ready 即可。
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-asr-provider.ts",
      url: `http://127.0.0.1:${asrProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_ASR_PROVIDER_PORT: asrProviderPort,
        LOOPBACK_OMNI_E2E_CONTROL: "1",
        LOOPBACK_ASR_TRANSCRIPT_PREFIX: FULLSTACK_E2E.asrTranscriptPrefix,
        // Survey inline intake asserts updates before stop, not only final output.
        LOOPBACK_ASR_EMIT_DELTA: "1",
      },
    },
    // #4789：出站邮件观察口。同样只要在 API 之前 ready（API 发信时才连它）。
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-mail-provider.ts",
      url: `http://127.0.0.1:${mailProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_MAIL_PROVIDER_PORT: mailProviderPort,
        LOOPBACK_MAIL_ACCOUNT_ID: MAIL_LOOPBACK.accountId,
        LOOPBACK_MAIL_ACCEPTED_TOKENS: [MAIL_LOOPBACK.verificationToken, MAIL_LOOPBACK.transactionalToken].join(","),
        LOOPBACK_MAIL_TIMEOUT_DELAY_MS: String(MAIL_LOOPBACK.timeoutDelayMs),
      },
    },
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-model-provider.ts",
      url: `http://127.0.0.1:${modelProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_MODEL_PROVIDER_PORT: modelProviderPort,
        LOOPBACK_MODEL_REPLY_PREFIX: FULLSTACK_E2E.agentReplyPrefix,
      },
    },
    /**
     * #1415 —— `apps/deep-agent-service` 的确定性替身，逐字抄
     * `playwright.chat-read.config.ts` 的同一段（`scripts/loopback-deep-agent-provider.ts`
     * 自己的头注：不是起真的 Python/LangGraph 服务，是在真实 `DeepAgentModelProvider`
     * 代码路径上换一个可预测的 HTTP 上游）。
     */
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-deep-agent-provider.ts",
      url: `http://127.0.0.1:${deepAgentProviderPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_DEEP_AGENT_PROVIDER_PORT: deepAgentProviderPort,
        LOOPBACK_DEEP_AGENT_PUBLISHED_MEMORY_PREFIX: FULLSTACK_E2E.publishedMemoryFixturePrefix,
      },
    },
    {
      command: "pnpm --filter @repo/api exec tsx scripts/loopback-skill-sandbox.ts",
      url: `http://127.0.0.1:${skillSandboxPort}/healthz`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LOOPBACK_SKILL_SANDBOX_PORT: skillSandboxPort,
      },
    },
    {
      command: [
        // Coordinated local runs reuse the already healthy infra stack. Never run
        // compose up against another task's services; readiness failures fail setup.
        process.env.WORKSPACEX_REUSE_INFRA === "1"
          ? `${compose} exec -T postgres pg_isready -h 127.0.0.1 -U postgres`
          : `${compose} up -d --wait postgres redis minio`,
        "pnpm --filter @repo/api exec tsx scripts/seed-fullstack-smoke.ts",
        `PGPORT=${apiPgPort} pnpm --filter @repo/api exec tsx scripts/start-fullstack-smoke-api.ts`,
      ].join(" && "),
      url: `http://127.0.0.1:${apiPort}/healthz`,
      stdout: "pipe",
      // ⚠ `database-unavailable` 反证要的就是**快速失败**，给它长窗口只会让反证等满。
      timeout:
        process.env.FULLSTACK_E2E_MODE === "database-unavailable" ? 20_000 : serverStartTimeoutMs,
      reuseExistingServer: false,
      env: {
        ...process.env, ...fixtureEnv, ...modelProviderEnv, ...mailProviderEnv,
        // Isolated acceptance API: no telemetry timer or outbound transport.
        WSX_TELEMETRY_DISABLED: "1",
        WORKSPACEX_DEPLOYMENT_MARKER: process.env.BOARD_ACCEPTANCE_RUNTIME_MARKER,
        // #466 反证 `no-asr-provider`：把 ASR 上游的配置整组撤掉，
        // WS 面必须以 `ASR_NOT_CONFIGURED` 诚实降级，而不是静默失败或换个提供方。
        ...(process.env.CORE_LOOP_COUNTERPROOF_7 === "no-asr-provider" ? {} : asrProviderEnv),
        // #466 反证 `drop-persist` / `noop-persist`：开关下发给 API 进程本身
        // （浏览器拦不住服务端内部的落库调用）。见 `interface/recording/segment-ingestion.ts`。
        ...(process.env.WORKSPACEX_COUNTERPROOF_INGEST
          ? { WORKSPACEX_COUNTERPROOF_INGEST: process.env.WORKSPACEX_COUNTERPROOF_INGEST }
          : {}),
        // #552 反证 B：`skip-status-persist` —— 评审照常判定、评审记录照常写、
        // HTTP 200 照常返回 `已启用`，但 `applyTransition` 一次都不调用。
        // 开关下发给 **API 进程**（浏览器拦不住服务端内部的落库调用），
        // 与上面 `WORKSPACEX_COUNTERPROOF_INGEST` 逐字同一个落法。
        // 见 `interface/controllers/skill-review.controller.ts` 的 `skipsStatusPersist`。
        ...(process.env.WORKSPACEX_COUNTERPROOF_SKILL_REVIEW
          ? { WORKSPACEX_COUNTERPROOF_SKILL_REVIEW: process.env.WORKSPACEX_COUNTERPROOF_SKILL_REVIEW }
          : {}),
        // #1415 —— 不供这一条，`DeepAgentModelProvider` 会以 `MODEL_PROVIDER_NOT_CONFIGURED`
        // 诚实失败（该 provider 自己的 config 头注），自助发布的 agent 试跑会打不通。
        // 逐字同一条纪律见 `playwright.chat-read.config.ts` 的同一变量。
        KERNEL_DEEP_AGENT_BASE_URL: `http://127.0.0.1:${deepAgentProviderPort}`,
        // The controlled engine makes no vendor calls; expose the same authenticated
        // usage/context callback capability required by the production private runtime.
        KERNEL_SUBTASK_CALLBACK_BASE_URL: `http://127.0.0.1:${apiPort}`,
        DEEP_AGENT_SERVICE_INTERNAL_KEY: "fullstack-private-runtime-fixture-key",
        // F962（#1608）—— 不供这一条，`HttpSkillSandbox` 在调用时诚实抛
        // `SANDBOX_UNAVAILABLE`，试跑执行链在「生成脚本」之后的沙箱这一步打不通。
        // 逐字同一条纪律见上面 `KERNEL_DEEP_AGENT_BASE_URL` 那条注释。
        KERNEL_SKILL_SANDBOX_BASE_URL: `http://127.0.0.1:${skillSandboxPort}`,
        // 仓库自带的 starter pack（work-product / work-research / work-sales …）。API 在非生产下
        // 也会默认到这里（`resolveSkillStarterPackRoot`），显式下发是为了让本地栈的配置可读、
        // 不依赖 NODE_ENV——漏配时 `/admin/skills/starter-pack-imports` 恒 404。
        SKILL_STARTER_PACK_ROOT: path.resolve(__dirname, "../../skills/starter-packs"),
        PORT: apiPort,
      },
    },
    {
      /**
       * UC-17.8 B4——`rm -rf .next-fullstack-e2e` 加在 `next build` 之前，是这一轮排查
       * 挖出的真根因，不是随手加的保险。CI 实测 `feedback-drafts-smoke.spec.ts`①
       * 确定性卡在 `feedback-kind-需求` 点击上，诊断打印出的 `feedback-form` 容器
       * 真实 outerHTML 带着 `data-stage="compose"`——这个属性在
       * `feedback-dialog.tsx` **整个 git 历史里从未出现过**（`git log -S"data-stage"`
       * 零命中），且仓库里没有第二处定义 `data-testid="feedback-form"` 的地方。
       * 唯一能解释「编译产物包含源码从未写过的标记」的是：`NEXT_DIST_DIR`
       * （`.next-fullstack-e2e`）命中 `.gitignore` 里那条 `.next-` 开头目录通配的规则，
       * `actions/checkout` 默认不清理未跟踪/被忽略的文件——如果这个 job 落在被
       * 复用的 runner 工作目录上，上一次跑（哪怕是别的 PR/commit）残留的
       * `.next-fullstack-e2e/cache`（Next.js 的持久化 webpack/SWC 增量编译缓存）
       * 会被 `next build` 直接复用，对某个文件的编译产物没有正确按内容失效，
       * 静默 serve 一份跟当前源码对不上的旧编译结果。`next build` 没有官方
       * `--no-cache` 开关，显式删掉整个 dist 目录（含它内部的 `cache/` 子目录）
       * 是唯一确定性阻断这条路径的办法——每次 build 都是真正意义上的干净构建，
       * 不依赖"这次 runner 是不是复用的"这种猜测。
       */
      command: `rm -rf .next-fullstack-e2e && next build && next start -p ${webPort}`,
      url: `http://127.0.0.1:${webPort}/login`,
      stdout: "pipe",
      // 默认 360s；显式设置 `FULLSTACK_E2E_SERVER_TIMEOUT_MS` 时使用车道覆盖值。见上方定义。
      timeout: serverStartTimeoutMs,
      reuseExistingServer: false,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: `http://127.0.0.1:${webPort}`,
        NEXT_PUBLIC_API_PATH_PREFIX: "/__fullstack_api",
        // #466：**WS 不能走 Next 的 rewrite** —— 那是 HTTP 代理，`Upgrade` 到那里就断了。
        // 所以流式面直连 API 源。这不是绕过 CORS（WS 本来就不受 CORS 约束）：
        // 能不能连由服务端握手判定，见 `apps/api/src/interface/ws/asr-stream.gateway.ts`。
        NEXT_PUBLIC_API_WS_URL: `http://127.0.0.1:${apiPort}`,
        FULLSTACK_E2E_API_ORIGIN: apiOrigin,
        FULLSTACK_E2E_BREAK_CONTROLLER: breakController,
        // Preview fixtures stay closed in ordinary production builds. This explicit lane-only
        // switch makes the trust-console browser contract reachable in the production-mode
        // build exercised by fullstack smoke.
        FULLSTACK_E2E_PREVIEWS: "1",
        FULLSTACK_E2E_BOARD_RECEIPTS: "1",
        NEXT_DIST_DIR: ".next-fullstack-e2e",
        /**
         * #951 —— 让 `next build` 的 `next/font/google` 完全不联网（hermetic）。
         *
         * 不配它会怎样：build 期间 next 真去 fonts.googleapis.com 拉 CSS + 逐片下载字体，
         * Google 边缘节点偶发返回不带扩展名的字体 URL 时，loader.js:112 对 null 取 `[1]`
         * 崩掉整个 build，CI 表现为
         * `[WebServer] TypeError: Cannot read properties of null (reading '1')` +
         * `Process from config.webServer was not able to start`（2026-08-11 一天三红）。
         *
         * 这不是 mock 掉被测物：字体是纯视觉资源，smoke 断言全走 data-testid 与文本；
         * 与本文件里 loopback model/ASR 上游是同一条哲学——外部非确定性上游一律换成
         * 我们能预测输出的本地事实。键与 layout.tsx 失配时 build 会以
         * `Missing mocked response for URL: ...` 确定性变红，指向 mock 文件自己。
         */
        NEXT_FONT_GOOGLE_MOCKED_RESPONSES: path.resolve(
          __dirname,
          "e2e/support/google-fonts-mock.cjs",
        ),
      },
    },
  ],
});
