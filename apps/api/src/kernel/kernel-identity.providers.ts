/** Identity, auth, organization, billing, platform, and core infrastructure providers for KernelModule. */
import type { Provider } from "@nestjs/common";
import { ORG_INVITATION_DELIVERY } from "../application/auth/org-invitation-delivery";
import { OrgInvitationMailDelivery } from "../infrastructure/auth/org-invitation-mail-delivery";
import { AUXILIARY_MODEL_ACCOUNTING } from "../application/billing/auxiliary-model-accounting";
import { PgAuxiliaryModelAccounting } from "../infrastructure/billing/pg-auxiliary-model-accounting";
import { ORGANIZATION_CREATION_REPOSITORY } from "../application/auth/create-organization";
import { PgOrganizationCreationRepository } from "../infrastructure/auth/pg-organization-creation-repository";
import { CORE_MODEL_RUNTIME_GUARD, createCoreModelRuntimeGuard } from "../infrastructure/model/core-model-runtime-guard";
import { MODEL_TESTBENCH_PROVIDERS } from "../infrastructure/model/model-testbench-providers";
import { ORG_CORE_MODEL_REPOSITORY, ORG_CORE_MODEL_AVAILABILITY, type OrgCoreModelAvailability } from "../application/model/org-core-model-ports";
import { ORG_CORE_MODEL_CANDIDATE_READER } from "../application/model/org-core-model-candidates";
import { VerifiedOrgCoreModelAvailability } from "../infrastructure/model/org-core-model-availability";
import { PgOrgCoreModelRepository } from "../infrastructure/model/pg-org-core-model-repository";
import { AI_QUOTA_RUNTIME_CONFIGURATION, type AiQuotaRuntimeConfiguration } from "../infrastructure/agent-run/ai-runtime-wiring";
import { AI_USAGE_REPOSITORY } from "../application/auth/ai-usage-ports";
import { PgAiUsageRepository } from "../infrastructure/auth/pg-ai-usage-repository";
import { enterpriseManagementProviders } from "../enterprise-management.wiring";
import { PLATFORM_ORGANIZATION_REPOSITORY } from "../application/system/platform-organization-ports";
import { PgPlatformOrganizationRepository } from "../infrastructure/system/pg-platform-organization-repository";
import { platformOrgCatalogConfig } from "../infrastructure/db/pg-config";
import { SurveyAttachmentRateLimitGuard, SURVEY_ATTACHMENT_RATE_LIMITER, SURVEY_ATTACHMENT_REQUESTS_PER_MINUTE } from "../interface/guards/survey-attachment-rate-limit.guard";
import { SurveySubmissionRateLimitGuard } from "../interface/guards/survey-submission-rate-limit.guard";
import { randomUUID } from "node:crypto";
import { DATABASE_PORT, DIAGNOSTICS_READER_DB_PORT } from "../application/ports/database.port";
import { LOGGER_PORT, type LoggerPort } from "../application/ports/logger.port";
import { PRINCIPAL_RESOLVER_PORT } from "../application/ports/principal-resolver.port";
import { diagnosticsReaderConfig } from "../infrastructure/db/pg-config";
import { PgDatabase, pgHealthProbe } from "../infrastructure/db/pg-database";
import { ConsoleLogger } from "../infrastructure/logging/console-logger";
import { ERROR_LOG_PORT } from "../application/ports/error-log.port";
import { DEBUG_TRACE_PORT } from "../application/ports/debug-trace.port";
import { DebugRecorder, debugRecorderOptionsFromEnv } from "../application/diagnostics/debug-recorder";
import { PgDebugEventStore } from "../infrastructure/diagnostics/pg-debug-event-store";
import { DEBUG_REQUEST_RECORDER, DebugRequestRecorder } from "../interface/middleware/debug-request-recorder";
import { PgErrorLogWriter, errorLogAiDepsForEdition } from "../infrastructure/logging/pg-error-log-writer";
import { readDeploymentEdition } from "../infrastructure/deployment/edition";
import { ERROR_LOG_SUMMARY_MODEL_CONFIG, type ErrorLogSummaryModelConfig } from "../application/system/summarize-error-log";
import { readErrorLogSummaryModelConfig } from "../infrastructure/logging/error-log-summary-model-config";
import { RATE_LIMITER_PORT } from "../application/ports/rate-limiter.port";
import { InMemoryRateLimiter } from "../infrastructure/system/in-memory-rate-limiter";
import { PlatformSuperuserGuard } from "../interface/guards/platform-superuser.guard";
import { PlatformOperatorGuard } from "../interface/guards/platform-operator.guard";
import { ClientErrorReportRateLimitGuard } from "../interface/guards/client-error-report-rate-limit.guard";
import { CLOCK, CREDENTIAL_REPOSITORY, LOGIN_ATTEMPT_REPOSITORY, MAILER, PASSWORD_HASHER, RESET_TOKEN_REPOSITORY, SESSION_TOKEN_STORE, TOKEN_FACTORY, type CredentialRepository, type SessionTokenStore } from "../application/auth/ports";
import { BcryptPasswordHasher } from "../infrastructure/auth/bcrypt-password-hasher";
import { PgLoginAttemptRepository, PgResetTokenRepository } from "../infrastructure/auth/pg-credential-repository";
import { RedisSessionTokenStore, redisConfig } from "../infrastructure/auth/redis-session-token-store";
import { fileSessionStoreFromEnv, sessionStoreKindFromEnv } from "../infrastructure/auth/file-session-token-store";
import { SessionTokenPrincipalResolver } from "../infrastructure/auth/session-token-principal-resolver";
import { SystemClock, UuidTokenFactory } from "../infrastructure/auth/system-clock";
import { DeliveringPasswordMailer } from "../infrastructure/auth/delivering-password-mailer";
import { WECHAT_IDENTITY, type ResolveWechatUser } from "../application/auth/wechat-identity";
import { findOrCreateWechatAccount } from "../infrastructure/auth/wechat-account";
import { resolveWechatProfile } from "../infrastructure/auth/wechat-profile";
import type { Clock } from "../application/auth/ports";
import { HEALTH_PROBE_FACTORY } from "../interface/ports.di";
import { AUTHORIZATION_CACHE, DECISION_ID_FACTORY, IDENTITY_REPOSITORY, SESSION_STORE, type IdentityRepository } from "../application/identity/ports";
import { PgIdentityRepository } from "../infrastructure/identity/pg-identity-repository";
import { InMemoryAuthorizationCache, InMemorySessionStore, UuidDecisionIdFactory } from "../infrastructure/identity/in-memory-session-store";
import { EGRESS_GUARD, EGRESS_LEDGER, EXPORT_TRANSPORT, LOCAL_MODEL_RUNTIME } from "../application/identity/local-org-ports";
import { ProcessEgressGuard, ProcessEgressLedger } from "../infrastructure/egress/local-egress-guard";
import { PgLocalRequestAccounting } from "../infrastructure/auth/pg-local-request-accounting";
import { HttpLocalModelRuntime, localRuntimeEndpoint, localRuntimeModelId } from "../infrastructure/identity/http-local-model-runtime";
import { LOCAL_EXPORT_REPOSITORY } from "../application/identity/local-export-ports";
import { PgLocalExportRepository } from "../infrastructure/identity/pg-local-export-repository";
import { ObjectStoreExportTransport } from "../infrastructure/identity/object-store-export-transport";
import { OBJECT_STORE, type ObjectStore } from "../application/artifact/ports";
import { CAPABILITY_REPOSITORY, IN_FLIGHT_CALLS } from "../application/identity/capability-ports";
import { PgCapabilityRepository } from "../infrastructure/identity/pg-capability-repository";
import { InMemoryInFlightCalls } from "../infrastructure/identity/in-memory-in-flight-calls";
import { CONTENT_REPOSITORY } from "../application/identity/content-ports";
import { PROVENANCE_WRITER } from "../application/provenance/ports";
import { PgContentRepository } from "../infrastructure/content/pg-content-repository";
import { PgProvenanceRepository } from "../infrastructure/provenance/pg-provenance-repository";
import type { DatabasePort } from "../application/ports/database.port";
import { REGISTRATION_REPOSITORY } from "../application/auth/ports";
import { PgRegistrationRepository } from "../infrastructure/auth/pg-registration-repository";
import { EMAIL_VERIFICATION_REPOSITORY, EMAIL_VERIFICATION_TOKEN_CODEC, VERIFICATION_MAIL_TRANSPORT } from "../application/auth/email-verification-ports";
import { PgEmailVerificationRepository } from "../infrastructure/auth/pg-email-verification-repository";
import { type CloudflareEmailConfig } from "../infrastructure/auth/cloudflare-email-transport";
import { CLOUDFLARE_EMAIL_CONFIG, MailOutboxWorker } from "../infrastructure/auth/mail-outbox-worker";
import { HmacEmailVerificationTokenCodec, emailVerificationSecret } from "../infrastructure/auth/email-verification-token-codec";
import { ORG_LIFECYCLE_REPOSITORY } from "../application/auth/ports";
import { PgOrgLifecycleRepository } from "../infrastructure/auth/pg-org-lifecycle-repository";
import { WORKSPACE_FRIENDS } from "../application/workspace-messaging/friends";
import { WORKSPACE_MESSAGING, type WorkspaceMessaging } from "../application/workspace-messaging/messaging";
import { WORKSPACE_MESSAGING_AI } from "../application/workspace-messaging/ai-assistant";
import { WORKSPACE_SPATIAL_3D } from "../application/workspace-messaging/spatial-3d";
import { WORKSPACE_PRESENCE_REGISTRY, WorkspacePresenceRegistry } from "../application/workspace-messaging/presence-registry";
import { PgWorkspaceFriends } from "../infrastructure/workspace-messaging/pg-workspace-friends";
import { PgWorkspaceMessaging } from "../infrastructure/workspace-messaging/pg-workspace-messaging";
import { PgWorkspaceMessagingAi } from "../infrastructure/workspace-messaging/pg-workspace-messaging-ai";
import { PgWorkspaceSpatial3d } from "../infrastructure/workspace-messaging/pg-workspace-spatial-3d";
import { NOTIFICATION_PREFERENCES, RealtimeNotificationCenter, type NotificationPreferencesStore } from "../application/notifications/preferences";
import { PgNotificationPreferences } from "../infrastructure/notifications/pg-notification-preferences";
import { MODEL_CALL_PORT, TOKEN_USAGE_METER, type ModelCallPort, type TokenUsageMeterPort } from "../application/agent-run/ports";
import { ConfiguredModelProvider, readModelProviderConfig } from "../infrastructure/agent-run/configured-model-provider";
import { NOTIFICATION_CENTER, type NotificationPublisher } from "../application/notifications/notification-center";
import { PgNotificationCenter } from "../infrastructure/notifications/pg-notification-center";
import { NotifyingMailTransport } from "../infrastructure/notifications/notifying-mail-transport";
import { PgProductFeedbackRepository } from "../infrastructure/feedback/pg-product-feedback-repository";
import { PRODUCT_FEEDBACK_REPOSITORY } from "../application/feedback/ports";
import { INBOX_ORDER_REPOSITORY } from "../application/inbox/inbox-order.port";
import { PgInboxOrderRepository } from "../infrastructure/inbox/pg-inbox-order-repository";
import { INBOX_TAG_REPOSITORY } from "../application/inbox/inbox-tags.port";
import { PgInboxTagRepository } from "../infrastructure/inbox/pg-inbox-tag-repository";
import { SERVICE_ALERT_SETTINGS } from "../application/system/service-alert-settings";
import { ConfiguredServiceAlerts } from "../infrastructure/system/configured-service-alerts";
import { PgServiceAlerts } from "../infrastructure/system/pg-service-alerts";
import { SERVICE_STATUS_OBSERVER, SERVICE_STATUS_TARGETS, SERVICE_UPTIME_PROBE, SERVICE_UPTIME_REPOSITORY, SERVICE_UPTIME_TARGET } from "../application/system/uptime-ports";
import { HttpServiceUptimeProbe } from "../infrastructure/system/http-service-uptime-probe";
import { PgServiceUptimeRepository } from "../infrastructure/system/pg-service-uptime-repository";
import { ConfiguredServiceUptimeTarget, SERVICE_UPTIME_CONFIG, serviceStatusTargets, serviceUptimeConfig, type ServiceUptimeConfig } from "../infrastructure/system/service-uptime-config";
import { ServiceUptimePollWorker } from "../infrastructure/system/service-uptime-poll-worker";
import { CRM_CONTACT_REPOSITORY } from "../application/crm/crm-contact-ports";
import { PgCrmContactRepository } from "../infrastructure/crm/pg-crm-contact-repository";
import { TELEMETRY_FACTS_SOURCE, TELEMETRY_STATE_REPOSITORY, TELEMETRY_TRANSPORT } from "../application/telemetry/telemetry-ports";
import { TELEMETRY_CONFIG, readTelemetryConfig } from "../infrastructure/telemetry/telemetry-config";
import { PgTelemetryStateRepository } from "../infrastructure/telemetry/pg-telemetry-state-repository";
import { PgTelemetryFacts } from "../infrastructure/telemetry/pg-telemetry-facts";
import { HttpTelemetryTransport } from "../infrastructure/telemetry/http-telemetry-transport";
import { TelemetryReportWorker } from "../infrastructure/telemetry/telemetry-report-worker";
import { FIRST_VALUE_FACT_STORE, FIRST_VALUE_RECORDER, FirstValueRecorder, type FirstValueFactStore } from "../application/first-value/first-value-recorder";
import { PgFirstValueFacts } from "../infrastructure/first-value/pg-first-value-facts";
import { FEEDBACK_SUBMITTER_DIRECTORY, GITHUB_ISSUE_CREATOR, GITHUB_ISSUE_IMAGE_UPLOADER, type FeedbackSubmitterDirectory } from "../application/feedback/notification-ports";
import { PgFeedbackSubmitterDirectory } from "../infrastructure/feedback/pg-feedback-submitter-directory";
import { FetchGithubIssueCreator, GITHUB_ISSUE_CONFIG, lazyGithubIssueConfig, type GithubIssueConfig } from "../infrastructure/feedback/github-issue-creator";
import { TRANSACTIONAL_MAIL_TRANSPORT, type TransactionalMailTransport } from "../application/notifications/transactional-mail-ports";
import { TRANSACTIONAL_MAIL_CONFIG, type TransactionalMailConfig } from "../infrastructure/notifications/cloudflare-transactional-email-transport";
import {
  createActiveTransactionalMailTransport,
  createActiveVerificationMailTransport,
  lazyActiveTransactionalMailConfig,
  lazyActiveVerificationEmailConfig,
} from "../infrastructure/notifications/mail-provider-router";
import { FEEDBACK_GITHUB_ISSUE_SCANNER } from "../application/feedback/github-issue-poll-ports";
import { PgFeedbackGithubIssueScanner } from "../infrastructure/feedback/pg-feedback-github-issue-scanner";
import { FeedbackGithubIssuePollWorker } from "../infrastructure/feedback/feedback-github-issue-poll-worker";
import { FEEDBACK_ATTACHMENT_REPOSITORY } from "../application/feedback/attachment-ports";
import { PgFeedbackAttachmentRepository } from "../infrastructure/feedback/pg-feedback-attachment-repository";
import { FEEDBACK_STRUCTURE_MODEL_CONFIG } from "../application/feedback/structure-feedback-draft";
import { readFeedbackStructureModelConfig } from "../infrastructure/feedback/feedback-structure-model-config";
import { FEEDBACK_DRAFT_REPOSITORY } from "../application/feedback/draft-ports";
import { PgFeedbackDraftRepository } from "../infrastructure/feedback/pg-feedback-draft-repository";
import { ORG_INVITE_REPOSITORY } from "../application/auth/org-invite-ports";
import { PgOrgInviteRepository } from "../infrastructure/auth/pg-org-invite-repository";
import { ORG_INVITE_LINK_REPOSITORY } from "../application/auth/org-invite-link-ports";
import { PgOrgInviteLinkRepository } from "../infrastructure/auth/pg-org-invite-link-repository";
import { LIVE_SESSION_REPOSITORY } from "../application/auth/live-session-ports";
import { PgLiveSessionRepository } from "../infrastructure/auth/pg-live-session-repository";
import { newLiveSessionId } from "../domain/auth/live-session";
import { INVITE_LINK_REPOSITORY } from "../application/auth/invite-link-ports";
import { PgInviteLinkRepository } from "../infrastructure/auth/pg-invite-link-repository";
import { AVATAR_REPOSITORY } from "../application/identity/avatar-ports";
import { PgAvatarRepository } from "../infrastructure/auth/pg-avatar-repository";
import { ORG_MEMBER_REPOSITORY } from "../application/auth/org-member-ports";
import { PgOrgMemberRepository } from "../infrastructure/auth/pg-org-member-repository";
import { ORG_PROFILE_REPOSITORY } from "../application/auth/org-profile-ports";
import { PgOrgProfileRepository } from "../infrastructure/auth/pg-org-profile-repository";
import { HOME_CONFIG_REPOSITORY } from "../application/home/home-config-ports";
import { PgHomeConfigRepository } from "../infrastructure/home/pg-home-config-repository";
import { LIMIT_RULE_REPOSITORY, TOKEN_QUOTA_REPOSITORY } from "../application/auth/token-quota-ports";
import { PgLimitRuleRepository } from "../infrastructure/auth/pg-limit-rule-repository";
import { PgTokenQuotaRepository } from "../infrastructure/auth/pg-token-quota-repository";
import { PLATFORM_MEMBER_REPOSITORY } from "../application/system/platform-member-ports";
import { PgPlatformMemberRepository } from "../infrastructure/system/pg-platform-member-repository";
import { TEMPORARY_GRANT_REPOSITORY } from "../application/identity/temporary-grant-ports";
import { PgTemporaryGrantRepository } from "../infrastructure/identity/pg-temporary-grant-repository";
import { COMPLIANCE_VOCABULARY_READER, MODEL_CREDENTIAL_CIPHER, MODEL_POOL_CLOCK, MODEL_POOL_REPOSITORY } from "../application/model/ports";
import { PgModelPoolRepository } from "../infrastructure/model/pg-model-pool-repository";
import { OrgComplianceVocabulary } from "../infrastructure/model/org-compliance-vocabulary";
import { SystemModelPoolClock } from "../infrastructure/model/system-model-pool-clock";
import { credentialCipherFromEnv } from "../infrastructure/model/aes-credential-cipher";

export const kernelIdentityProviders: Provider[] = [
  {
      provide: WECHAT_IDENTITY,
      inject: [DATABASE_PORT],
      useFactory: (db: DatabasePort): ResolveWechatUser => async (code) => {
        const profile = await resolveWechatProfile(code);
        return findOrCreateWechatAccount(db, profile.unionId, profile.displayName);
      },
    },
  ...enterpriseManagementProviders,
  SurveySubmissionRateLimitGuard,
  SurveyAttachmentRateLimitGuard,
  // `app_diag_ro` -- a genuinely separate credential from `app_rw` (see `pg-config.ts`'s
    // and `pg-error-log-writer.ts`'s headers). Only `PgErrorLogWriter.list()` ever touches
    // this pool.
    { provide: DIAGNOSTICS_READER_DB_PORT, useFactory: () => new PgDatabase(diagnosticsReaderConfig()) },
  { provide: LOGGER_PORT, useFactory: () => new ConsoleLogger() },
  // 2026-09-02：`ERROR_LOG_SUMMARY_MODEL_CONFIG` 是"系统异常 AI 摘要"这个元任务的
    // 固定模型配置，同 `FEEDBACK_STRUCTURE_MODEL_CONFIG` 既有先例。
    {
      provide: ERROR_LOG_SUMMARY_MODEL_CONFIG,
      useFactory: () => readErrorLogSummaryModelConfig(),
    },
  {
      provide: ERROR_LOG_PORT,
      useFactory: (
        db: DatabasePort,
        readDb: DatabasePort,
        summaryModel: ErrorLogSummaryModelConfig,
        logger: LoggerPort,
      ) => new PgErrorLogWriter(db, readDb,
        /*
         * 2026-09-22 —— 本地版**不注入** AI 摘要依赖，于是走 `PgErrorLogWriter` 自己
         * 早就写好的那条路：「未注入 = 不生成 AI 摘要，`record()` 行为逐字节相同」。
         *
         * 取证：用户那台机器的 `logs/api.log` 里有数十条
         * `error log summarization timed out`——一个给运维看的元任务，在只有一个模型槽的
         * 机器上每条异常都要占用 30 s，异常成串出现时（那份日志里一分钟二十多条）直接
         * 把用户正在等的回答挤到后面。上限是 5 条**并发**，也就是最坏情况下五个 4B 请求
         * 同时排在用户前面。判据来自契约的能力矩阵，不是这里自己发明的条件。
         */
        errorLogAiDepsForEdition(readDeploymentEdition(), {
          // Error reports can be anonymous. This bounded platform diagnostic
          // operation has no organization or user wallet to charge.
          model: new ConfiguredModelProvider(readModelProviderConfig()),
          summaryModel,
          log: (message, detail) => logger.info(message, { ...detail, traceId: "error-log-ai-summary" }),
        })),
      inject: [DATABASE_PORT, DIAGNOSTICS_READER_DB_PORT, ERROR_LOG_SUMMARY_MODEL_CONFIG, LOGGER_PORT],
    },
  // issue #3082 —— debug recorder：写 app_rw、读 app_diag_ro，同 ERROR_LOG_PORT 的两池分工。
    {
      provide: DEBUG_TRACE_PORT,
      useFactory: (db: DatabasePort, readDb: DatabasePort, logger: LoggerPort) =>
        new DebugRecorder(new PgDebugEventStore(db, readDb), {
          ...debugRecorderOptionsFromEnv(),
          onFlushError: (err) => logger.error("debug recorder flush failed (events stay buffered)", { traceId: "debug-recorder", err }),
        }),
      inject: [DATABASE_PORT, DIAGNOSTICS_READER_DB_PORT, LOGGER_PORT],
    },
  {
      provide: DEBUG_REQUEST_RECORDER,
      useFactory: (trace: DebugRecorder) => new DebugRequestRecorder(trace, {
        slowMs: Number(process.env.DEBUG_TRACE_SLOW_MS) || undefined,
        stallMs: Number(process.env.DEBUG_TRACE_STALL_MS) || undefined,
      }),
      inject: [DEBUG_TRACE_PORT],
    },
  {
      provide: SURVEY_ATTACHMENT_RATE_LIMITER,
      useFactory: (clock: Clock) => new InMemoryRateLimiter(clock, 60_000, SURVEY_ATTACHMENT_REQUESTS_PER_MINUTE),
      inject: [CLOCK],
    },
  {
      provide: RATE_LIMITER_PORT,
      useFactory: (clock: Clock) => new InMemoryRateLimiter(clock),
      inject: [CLOCK],
    },
  PlatformSuperuserGuard,
  PlatformOperatorGuard,
  ClientErrorReportRateLimitGuard,
  {
      provide: PRINCIPAL_RESOLVER_PORT,
      useFactory: (sessions: SessionTokenStore, clock: Clock) =>
        new SessionTokenPrincipalResolver({ sessions, clock }),
      inject: [SESSION_TOKEN_STORE, CLOCK],
    },
  { provide: HEALTH_PROBE_FACTORY, useValue: pgHealthProbe },
  // Constructing it installs the patch. Eager, not lazy: a guard that installs itself on
    // first use is a guard that is absent for everything that happened before first use.
    { provide: EGRESS_GUARD, useFactory: () => new ProcessEgressGuard() },
  // E4: what the user sees as 「本次启动出网 N 次」 -- read from the same patched chokepoint.
    { provide: EGRESS_LEDGER, useFactory: () => new ProcessEgressLedger(readDeploymentEdition()) },
  { provide: LOCAL_MODEL_RUNTIME, useFactory: (repo:IdentityRepository,meter:TokenUsageMeterPort) => new HttpLocalModelRuntime(localRuntimeEndpoint(),localRuntimeModelId(),new PgLocalRequestAccounting(repo,meter),process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1"),inject:[IDENTITY_REPOSITORY,TOKEN_USAGE_METER] },
  { provide: WORKSPACE_PRESENCE_REGISTRY, useFactory: () => new WorkspacePresenceRegistry() },
  { provide: NOTIFICATION_PREFERENCES, useFactory: (db: DatabasePort) => new PgNotificationPreferences(db), inject: [DATABASE_PORT] },
  { provide: WORKSPACE_FRIENDS, useFactory: (db: DatabasePort, presence: WorkspacePresenceRegistry, notifications: NotificationPublisher) => new PgWorkspaceFriends(db, presence, notifications), inject: [DATABASE_PORT, WORKSPACE_PRESENCE_REGISTRY, NOTIFICATION_CENTER] },
  { provide: WORKSPACE_MESSAGING, useFactory: (db: DatabasePort, presence: WorkspacePresenceRegistry, notifications: NotificationPublisher) => new PgWorkspaceMessaging(db, presence, notifications), inject: [DATABASE_PORT, WORKSPACE_PRESENCE_REGISTRY, NOTIFICATION_CENTER] },
  { provide: WORKSPACE_MESSAGING_AI, useFactory: (db: DatabasePort, messaging: WorkspaceMessaging, presence: WorkspacePresenceRegistry, notifications: NotificationPublisher) => new PgWorkspaceMessagingAi(db, messaging, presence, notifications), inject: [DATABASE_PORT, WORKSPACE_MESSAGING, WORKSPACE_PRESENCE_REGISTRY, NOTIFICATION_CENTER] },
  { provide: WORKSPACE_SPATIAL_3D, useFactory: (db: DatabasePort, presence: WorkspacePresenceRegistry) => new PgWorkspaceSpatial3d(db, presence), inject: [DATABASE_PORT, WORKSPACE_PRESENCE_REGISTRY] },
  /* ── #548 模型池 ───────────────────────────────────────────────────────── */
    {
      provide: MODEL_POOL_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgModelPoolRepository(db),
      inject: [DATABASE_PORT],
    },
  { provide: COMPLIANCE_VOCABULARY_READER, useFactory: () => new OrgComplianceVocabulary() },
  { provide: MODEL_POOL_CLOCK, useFactory: () => new SystemModelPoolClock() },
  // ⚠ `useFactory`（惰性）而不是 `useValue`：`credentialCipherFromEnv` 在缺
    // `MODEL_CREDENTIAL_KEY` 时抛错，而 `useValue` 会在**模块被 import 时**求值——
    // 于是每一个只是 import 了 kernel.module 的测试都会在收集阶段炸掉，与本条无关。
    // 惰性之后，缺 key 只影响真正要用它的那次注入，且仍然是启动失败而不是静默降级。
    { provide: MODEL_CREDENTIAL_CIPHER, useFactory: () => credentialCipherFromEnv() },
  {
      provide: CONTENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgContentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: CAPABILITY_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgCapabilityRepository(db),
      inject: [DATABASE_PORT],
    },
  // Process-local, and honestly so: nothing in phase-00 starts a model call, so every
    // count is really zero. The path exists end to end so 04-agent reports into it rather
    // than inventing a number for `affectedInFlightCalls` (see the port's note).
    { provide: IN_FLIGHT_CALLS, useClass: InMemoryInFlightCalls },
  // F17. Called INSIDE the aperture (see `export-to-organization.ts` step 5), so a future
    // cross-deployment transport inherits the approval check instead of having to remember it.
    {
      provide: EXPORT_TRANSPORT,
      useFactory: (store: ObjectStore) => new ObjectStoreExportTransport(store),
      inject: [OBJECT_STORE],
    },
  {
      provide: LOCAL_EXPORT_REPOSITORY,
      // Takes the provenance WRITER, not its own INSERT: `provenance_events` is one table
      // with one writer (X-2), and the export needs an append inside a transaction it owns.
      useFactory: (db: DatabasePort, prov: PgProvenanceRepository) =>
        new PgLocalExportRepository(db, prov),
      inject: [DATABASE_PORT, PROVENANCE_WRITER],
    },
  // ⚠ Still process-local, and that is CORRECT -- do not "fix" it by pointing it at Redis.
    //
    // This is `identity`'s SessionStore: the per-user project-scoped CONTEXT that
    // `switchOrganization` clears (O-12). It is NOT the session-token store; that one is
    // `SESSION_TOKEN_STORE` below, and it IS Redis-backed as of F20. The two share a word
    // and nothing else. Gap A-3 ("session storage is still in-process") was about the token
    // store, and it is closed.
    { provide: SESSION_STORE, useClass: InMemorySessionStore },
  /* ── F20 / F21 auth ─────────────────────────────────────────────────────── */
    {
      provide: LOGIN_ATTEMPT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgLoginAttemptRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: RESET_TOKEN_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgResetTokenRepository(db),
      inject: [DATABASE_PORT],
    },
  // Opaque token + Redis (domain §3 ①): JWT cannot satisfy I-5 "all existing sessions
    // invalid immediately" without a blacklist, which is this with extra steps.
    // `KERNEL_SESSION_STORE=file` is the desktop/local build (issue #3716): one machine, no
    // Redis. Default stays redis -- the cloud composition is unchanged byte-for-byte.
    {
      provide: SESSION_TOKEN_STORE,
      useFactory: () =>
        sessionStoreKindFromEnv() === "file"
          ? fileSessionStoreFromEnv()
          : new RedisSessionTokenStore(redisConfig()),
    },
  { provide: PASSWORD_HASHER, useClass: BcryptPasswordHasher },
  { provide: TOKEN_FACTORY, useClass: UuidTokenFactory },
  { provide: CLOCK, useClass: SystemClock },
  // Real delivery (issue #2602): `DeliveringPasswordMailer` wraps an `OutboxMailer`
    // (recording is unchanged -- every test that reads `MAILER` back out of the
    // container still sees `.drain()`/`.clear()`) and additionally, best-effort, sends
    // through the SAME `TransactionalMailTransport` "系统异常 → 测试邮件" already uses.
    // Gap A-4 (local organization / zero-egress) is unaddressed by this and remains
    // open -- see `outbox-mailer.ts`'s head comment for the full history.
    { provide: MAILER, useClass: DeliveringPasswordMailer },
  { provide: AUTHORIZATION_CACHE, useClass: InMemoryAuthorizationCache },
  { provide: DECISION_ID_FACTORY, useClass: UuidDecisionIdFactory },
  // F19. ⚠ No `SESSION_STORE` here: F20 owns session issuance, and the identity bundle's
    // binding above is the one that exists. Two features each providing it would be two
    // session stores, which is indistinguishable from one until a user is logged out at
    // random.
    {
      provide: ORGANIZATION_CREATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrganizationCreationRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: REGISTRATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgRegistrationRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: EMAIL_VERIFICATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgEmailVerificationRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: EMAIL_VERIFICATION_TOKEN_CODEC,
      useFactory: () => new HmacEmailVerificationTokenCodec(emailVerificationSecret()),
    },
  // ⚠ lazy：配置校验推迟到**第一次真正用到**时。用 `cloudflareEmailConfig()`
    //   会让整个 API 在 DI 阶段因为一个可能用不到的子系统而起不来（见该函数注释）。
    { provide: ORG_INVITATION_DELIVERY, useClass: OrgInvitationMailDelivery },
  { provide: CLOUDFLARE_EMAIL_CONFIG, useFactory: () => lazyActiveVerificationEmailConfig() },
  {
      provide: VERIFICATION_MAIL_TRANSPORT,
      useFactory: (config: CloudflareEmailConfig) => createActiveVerificationMailTransport(config),
      inject: [CLOUDFLARE_EMAIL_CONFIG],
    },
  MailOutboxWorker,
  /**
     * Phase 14 F03 (`streaming-transport` 契约束) -- 一个进程内单例，`AGENT_RUN_EXECUTOR`
     * （publish 侧）与 `interface/ws/agent-run-events.gateway.ts`（subscribe 侧，见
     * `main.ts` 的 `attachStreamingSurfaces`）必须共享同一个实例，否则一侧发布的事件
     * 另一侧永远看不到。与 `SUBTASK_RUN_STORE` 同一份已知
     * 取舍：进程重启丢缓冲、多副本不共享，见 `run-event-bus.ts` 头注"为什么现在用内存"）。
     */
    /** 全局通知中心（contracts/notifications.ts）：集成 Slack/Zoom 分层策略与阿里云 DirectMail 离线邮件升级。 */
    {
      provide: NOTIFICATION_CENTER,
      useFactory: (
        db: DatabasePort,
        presence: WorkspacePresenceRegistry,
        prefs: NotificationPreferencesStore,
        txConfig: TransactionalMailConfig,
        recipients: FeedbackSubmitterDirectory,
        emailConfig: CloudflareEmailConfig,
        logger: LoggerPort,
      ) =>
        new RealtimeNotificationCenter(new PgNotificationCenter(db), presence, prefs, {
          mail: createActiveTransactionalMailTransport(txConfig),
          recipients,
          appPublicUrl: () => emailConfig.appPublicUrl,
          log: (message, detail) =>
            logger.error(message, { traceId: randomUUID(), err: detail.err ?? message, ...detail }),
        }),
      inject: [
        DATABASE_PORT,
        WORKSPACE_PRESENCE_REGISTRY,
        NOTIFICATION_PREFERENCES,
        TRANSACTIONAL_MAIL_CONFIG,
        FEEDBACK_SUBMITTER_DIRECTORY,
        CLOUDFLARE_EMAIL_CONFIG,
        LOGGER_PORT,
      ],
    },
  // F159. 计量的唯一写入实现。挂在执行器上而不是 provider 上：provider 只知道
    // 「这次返回了多少 token」，不知道这次调用属于哪个组织的哪个人——那是 run 才有的事实。
    ...MODEL_TESTBENCH_PROVIDERS,
  {provide:ORG_CORE_MODEL_AVAILABILITY,useFactory:(db:DatabasePort,configuration:AiQuotaRuntimeConfiguration|null,model:ModelCallPort)=>new VerifiedOrgCoreModelAvailability(db,configuration,model),inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_CONFIGURATION,MODEL_CALL_PORT]},
  {provide:ORG_CORE_MODEL_CANDIDATE_READER,useExisting:ORG_CORE_MODEL_AVAILABILITY},
  {provide:CORE_MODEL_RUNTIME_GUARD,useFactory:(db:DatabasePort,availability:OrgCoreModelAvailability)=>createCoreModelRuntimeGuard(db,availability),inject:[DATABASE_PORT,ORG_CORE_MODEL_AVAILABILITY]},
  {provide:ORG_CORE_MODEL_REPOSITORY,useFactory:(db:DatabasePort,availability:OrgCoreModelAvailability)=>new PgOrgCoreModelRepository(db,availability,scoped=>new PgIdentityRepository(scoped)),inject:[DATABASE_PORT,ORG_CORE_MODEL_AVAILABILITY]},
  {provide:AUXILIARY_MODEL_ACCOUNTING,useFactory:(db:DatabasePort)=>new PgAuxiliaryModelAccounting(db),inject:[DATABASE_PORT]},
  {
      provide: ORG_LIFECYCLE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgLifecycleRepository(db),
      inject: [DATABASE_PORT],
    },
  // F10：组织成员邀请与激活（UC-1.6）。
    {
      provide: ORG_INVITE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgInviteRepository(db),
      inject: [DATABASE_PORT],
    },
  // shared-invite-links delta：组织共享邀请链接（多次使用、hash 落库）。
    {
      provide: ORG_INVITE_LINK_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgInviteLinkRepository(db),
      inject: [DATABASE_PORT],
    },
  // 项目中枢 R2：F15 `InviteLinkRepository` 的生产实现（`project-invite.controller.ts` 消费）。
    {
      provide: INVITE_LINK_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInviteLinkRepository(db),
      inject: [DATABASE_PORT],
    },
  // F05（phase-10 group-checkin 束）：`LiveSessionRepository` 的生产实现——
    // `checkin-board.controller.ts` 消费的 `board()` 就是这里落的库。
    {
      provide: LIVE_SESSION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgLiveSessionRepository(db, newLiveSessionId),
      inject: [DATABASE_PORT],
    },
  // F11：成员移除（停用访问，不删产出）。issue #2615：同批的团队增删改 provider
    // （`TEAM_REPOSITORY`/`PgTeamRepository`）已随组织去掉团队概念一并移除。
    {
      provide: ORG_MEMBER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgMemberRepository(db),
      inject: [DATABASE_PORT],
    },
  // member-role-management delta：平台级名册只读端口；改角色复用上面的 ORG_MEMBER_REPOSITORY。
    { provide: AI_USAGE_REPOSITORY, useFactory:(db:DatabasePort)=>new PgAiUsageRepository(db), inject:[DATABASE_PORT] },
  {
      provide: PLATFORM_ORGANIZATION_REPOSITORY,
      useFactory: (db: DatabasePort) => { const cfg = platformOrgCatalogConfig(); return new PgPlatformOrganizationRepository(db, cfg ? new PgDatabase(cfg) : null); },
      inject: [DATABASE_PORT],
    },
  {
      provide: PLATFORM_MEMBER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPlatformMemberRepository(db),
      inject: [DATABASE_PORT],
    },
  // platform-admin-role delta：落库的"平台管理员"名册，PlatformOperatorGuard 与
    // grant/revokePlatformAdmin 都靠它判定/写入。
    // F160（token-quota-and-usage delta）。额度读写与计量写入分成两个仓储：
    // 后者（PgTokenUsageRepository）是账的唯一写入点，前者只读账、写额度。
    // F162 限额策略。与额度仓储分开：规则是配置，额度是数额，两者的读写路径没有共享逻辑。
    {
      provide: LIMIT_RULE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgLimitRuleRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: TOKEN_QUOTA_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgTokenQuotaRepository(db),
      inject: [DATABASE_PORT],
    },
  // org-profile-membership delta（#363）。
    {
      provide: ORG_PROFILE_REPOSITORY,
      useFactory: (db: DatabasePort, store: ObjectStore) => new PgOrgProfileRepository(db, store),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
  // 组织首页配置（ad-hoc feature，Refs #4634）。
    {
      provide: HOME_CONFIG_REPOSITORY,
      useFactory: (db: DatabasePort, store: ObjectStore) => new PgHomeConfigRepository(db, store),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
  // #638 delta，迭代 2：`uploadOwnAvatar`/`updateOwnProfile` 的头像元数据仓储。
    {
      provide: AVATAR_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAvatarRepository(db),
      inject: [DATABASE_PORT],
    },
  // F127：独立 provider，见 `pg-temporary-grant-repository.ts` 文件头。
    // `temporary-grant-ports.ts` 头部把这张表标为「F05 故意没建」的缺口——本 provider
    // 是 F127 补上的存储层，接进 `advanceAgendaSegment` 的 `revokedTemporaryGrants`。
    {
      provide: TEMPORARY_GRANT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgTemporaryGrantRepository(db),
      inject: [DATABASE_PORT],
    },
  // FB-2: same factory shape and same reason as the three above -- `submitFeedback.in` has
    // no `orgId` (it comes from the principal), so a feedback repository not bound to a
    // tenant would be a thing that can write feedback into somebody else's organization.
    {
      provide: PRODUCT_FEEDBACK_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProductFeedbackRepository(db),
      inject: [DATABASE_PORT],
    },
  // UC-17.8——收件箱看板列内排序：同 `PRODUCT_FEEDBACK_REPOSITORY` 的理由，
    // `reorderInboxItem.in` 没有 `orgId`，仓储必须按组织构造。
    {
      provide: INBOX_ORDER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInboxOrderRepository(db),
      inject: [DATABASE_PORT],
    },
  // 2026-09-08——收件箱反馈 / 设计方案标签侧表，同上按组织构造。
    {
      provide: INBOX_TAG_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInboxTagRepository(db),
      inject: [DATABASE_PORT],
    },
  // 2026-08-30："转开发"建 GitHub issue + 任意分诊转移发状态变更邮件（ADR-108）。
    // ⚠ 两个配置都走 lazy Proxy——同 `CLOUDFLARE_EMAIL_CONFIG` 那一条：它们是可选子
    // 系统，没有任何一次部署要求"进程启动时就必须能建 issue / 发反馈通知邮件"。
    {
      provide: GITHUB_ISSUE_CONFIG,
      useFactory: () => lazyGithubIssueConfig(),
    },
  {
      provide: GITHUB_ISSUE_CREATOR,
      useFactory: (config: GithubIssueConfig) => new FetchGithubIssueCreator(config),
      inject: [GITHUB_ISSUE_CONFIG],
    },
  // ⑥ 附件图片上传(`uploadImage`)与建 issue(`create`)共用**同一个** `FetchGithubIssueCreator`
    // 实例——同一份 PAT/仓库配置,`useExisting` 只是给它挂第二个 token,不是新建一份配置。
    // 见 `notification-ports.ts` 里 `GithubIssueImageUploader` 头注(含 2026-09-03 人类决策记录)。
    { provide: GITHUB_ISSUE_IMAGE_UPLOADER, useExisting: GITHUB_ISSUE_CREATOR },
  {
      provide: FEEDBACK_SUBMITTER_DIRECTORY,
      useFactory: (db: DatabasePort) => new PgFeedbackSubmitterDirectory(db),
      inject: [DATABASE_PORT],
    },
  // FB-5：附件仓储不按组织构造（同 `MESSAGE_RATING_REPOSITORY`）——每个方法自己接收
    // `orgId` 参数,见 `attachment-ports.ts` 与 `pg-feedback-attachment-repository.ts`。
    {
      provide: FEEDBACK_ATTACHMENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgFeedbackAttachmentRepository(db),
      inject: [DATABASE_PORT],
    },
  // FB-5：语音转录整理用例的固定模型配置——同 `THREAD_TITLE_MODEL_CONFIG` 既有先例,
    // 用户点击触发,不需要"是否启用"这道开关(那道开关是给"每条消息都可能触发"的场景用的)。
    {
      provide: FEEDBACK_STRUCTURE_MODEL_CONFIG,
      useFactory: () => readFeedbackStructureModelConfig(),
    },
  // UC-17.8 B1：草稿仓储按组织构造（`forOrg`），同 `PRODUCT_FEEDBACK_REPOSITORY` 的理由。
    {
      provide: FEEDBACK_DRAFT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgFeedbackDraftRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: TRANSACTIONAL_MAIL_CONFIG,
      useFactory: () => lazyActiveTransactionalMailConfig(),
    },
  {
      provide: TRANSACTIONAL_MAIL_TRANSPORT,
      // 2026-09-08 / #8889：支持阿里云 DirectMail 与 Cloudflare 双云路由；每封发给注册用户的事务邮件同时推一条 `email` 通知到通知中心（只带主题，不带正文）。
      useFactory: (config: TransactionalMailConfig, credentials: CredentialRepository, notifications: NotificationPublisher, logger: LoggerPort) =>
        new NotifyingMailTransport(createActiveTransactionalMailTransport(config), credentials, notifications, (message, detail) =>
          logger.error(message, { traceId: randomUUID(), err: detail.err ?? message, ...detail })),
      inject: [TRANSACTIONAL_MAIL_CONFIG, CREDENTIAL_REPOSITORY, NOTIFICATION_CENTER, LOGGER_PORT],
    },
  // 2026-09-03：反馈闭环反向对账（定时把已关闭的 GitHub issue 同步回反馈状态 +
    // 通知提交人）。`FeedbackGithubIssuePollWorker` 复用上面已经注册的
    // `GITHUB_ISSUE_CONFIG` / `GITHUB_ISSUE_CREATOR` / `FEEDBACK_SUBMITTER_DIRECTORY` /
    // `TRANSACTIONAL_MAIL_TRANSPORT` / `PRODUCT_FEEDBACK_REPOSITORY`,只多绑一个
    // 新端口 `FEEDBACK_GITHUB_ISSUE_SCANNER`。
    {
      provide: FEEDBACK_GITHUB_ISSUE_SCANNER,
      useFactory: (db: DatabasePort) => new PgFeedbackGithubIssueScanner(db),
      inject: [DATABASE_PORT],
    },
  FeedbackGithubIssuePollWorker,
  // issue #2645：运营状态屏的服务中断时长/可用性可视化——定时 ping `DEV_APP_UPTIME_URL`，
    // 写进 `service_uptime_checks`，`SystemUptimeController` 只读折算成红绿 bar。
    {
      provide: SERVICE_UPTIME_CONFIG,
      useFactory: () => serviceUptimeConfig(),
    },
  {
      provide: SERVICE_UPTIME_PROBE,
      useFactory: () => new HttpServiceUptimeProbe(),
    },
  {
      provide: SERVICE_UPTIME_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgServiceUptimeRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SERVICE_UPTIME_TARGET,
      useFactory: (config: ServiceUptimeConfig) => new ConfiguredServiceUptimeTarget(config),
      inject: [SERVICE_UPTIME_CONFIG],
    },
    { provide: SERVICE_STATUS_TARGETS, useFactory: () => serviceStatusTargets() },
    {
      provide: SERVICE_ALERT_SETTINGS,
      useFactory: (db: DatabasePort, transport: TransactionalMailTransport, logger: LoggerPort, config: TransactionalMailConfig) =>
        new ConfiguredServiceAlerts(db, new PgServiceAlerts(db, transport, logger), config),
      inject: [DATABASE_PORT, TRANSACTIONAL_MAIL_TRANSPORT, LOGGER_PORT, TRANSACTIONAL_MAIL_CONFIG],
    },
    { provide: SERVICE_STATUS_OBSERVER, useExisting: SERVICE_ALERT_SETTINGS },
    ServiceUptimePollWorker,
  // D9：客户实例侧运行信号上报（出站、可关、可查看最近一次原样报告）。
    { provide: TELEMETRY_CONFIG, useFactory: () => readTelemetryConfig() },
  { provide: TELEMETRY_STATE_REPOSITORY, useFactory: (db: DatabasePort) => new PgTelemetryStateRepository(db), inject: [DATABASE_PORT] },
  { provide: CRM_CONTACT_REPOSITORY, useFactory: (db: DatabasePort) => new PgCrmContactRepository(db), inject: [DATABASE_PORT] },
  { provide: TELEMETRY_FACTS_SOURCE, useFactory: (db: DatabasePort) => new PgTelemetryFacts(db), inject: [DATABASE_PORT] },
  { provide: TELEMETRY_TRANSPORT, useFactory: () => new HttpTelemetryTransport() },
  // E3：第一个价值时刻本地事实（先写者胜；记录 fire-and-forget，失败只记日志）。
    { provide: FIRST_VALUE_FACT_STORE, useFactory: (db: DatabasePort) => new PgFirstValueFacts(db), inject: [DATABASE_PORT] },
  {
      provide: FIRST_VALUE_RECORDER,
      useFactory: (store: FirstValueFactStore, logger: LoggerPort) => new FirstValueRecorder(store, logger),
      inject: [FIRST_VALUE_FACT_STORE, LOGGER_PORT],
    },
  TelemetryReportWorker,
];
