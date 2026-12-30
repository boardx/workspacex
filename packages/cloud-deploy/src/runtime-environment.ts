import type { DeploymentConfig } from "./config";
import { deploymentStorageEnvironment } from "./storage-config";
import { productionDataEnvironment } from "./data-secrets";
import { resolveSecret, assertSecretOperationActive, type SecretOperationContext } from "./secrets";
import { ensureTrustedDeploymentSecret, readTrustedDeploymentSecret } from "./trusted-generated-secrets";

export type RuntimeEnvironmentMaps = Record<"api" | "agent" | "migration" | "bootstrap" | "web" | "dependencies" | "memoryMigration", Record<string, string>>;
export const stableDeploymentSecretNames = ["model-cipher", "email-verification", "native-binding", "service-key", "admin-password", "app-password", "owner-password", "diag-password", "redis-password", "agent-password", "memory-password", "memory-owner-password"] as const;

/** Return private service-specific maps. Never send these maps to the plan/CLI stdout.
 * Agent persistence and TLS files are additional required inputs at startup.
 */
export async function runtimeEnvironment(config: DeploymentConfig, secretDirectory: string, source: NodeJS.ProcessEnv = process.env, context: SecretOperationContext = {}): Promise<RuntimeEnvironmentMaps> {
  assertSecretOperationActive(context);
  const names = stableDeploymentSecretNames;
  const read = config.environment.profile === "production" ? readTrustedDeploymentSecret : ensureTrustedDeploymentSecret;
  const outcomes = await Promise.allSettled(names.map(name => read(secretDirectory, name, context)));
  // Wait for all in-flight file cleanup before returning failure or cancellation.
  const values: string[] = [];
  for (const outcome of outcomes) {
    if (outcome.status === "rejected") throw outcome.reason;
    values.push(outcome.value);
  }
  assertSecretOperationActive(context);
  const secret = Object.fromEntries(names.map((name, i) => [name, values[i]!])) as Record<typeof names[number], string>;
  const mailProfile = config.provision.mailProfile;
  const [modelKey, asrKey, githubIssueToken, mailPrimarySecret, mailSecondarySecret] = await Promise.all([
    resolveSecret(config.provision.modelProfile.apiKeySecretRef, source, context),
    config.provision.asrProfile
      ? resolveSecret(config.provision.asrProfile.apiKeySecretRef, source, context)
      : Promise.resolve(undefined),
    config.provision.githubIssueProfile
      ? resolveSecret(config.provision.githubIssueProfile.tokenSecretRef, source, context)
      : Promise.resolve(undefined),
    mailProfile
      ? resolveSecret(
          mailProfile.provider === "aliyun"
            ? mailProfile.accessKeyIdSecretRef
            : mailProfile.apiTokenSecretRef,
          source,
          context,
        )
      : Promise.resolve(undefined),
    mailProfile && mailProfile.provider === "aliyun"
      ? resolveSecret(mailProfile.accessKeySecretRef, source, context)
      : Promise.resolve(undefined),
  ]);
  const model = {
    KERNEL_MODEL_PROVIDER: "openai-compatible",
    KERNEL_MODEL_BASE_URL: config.provision.modelProfile.baseUrl,
    KERNEL_MODEL_API_KEY: modelKey,
    KERNEL_DEEP_AGENT_MODEL_ID: config.provision.modelProfile.modelId,
    KERNEL_DEFAULT_AGENT_MODEL_ID: config.provision.modelProfile.modelId,
  };
  const asr: Record<string, string> = {};
  if (config.provision.asrProfile) {
    if (!asrKey) throw new Error("ASR_CONFIGURATION_INVALID");
    Object.assign(asr, {
      KERNEL_ASR_PROVIDER: config.provision.asrProfile.provider,
      KERNEL_ASR_BASE_URL: config.provision.asrProfile.baseUrl,
      KERNEL_ASR_API_KEY: asrKey,
      KERNEL_ASR_MODEL: config.provision.asrProfile.modelId,
      ...(config.provision.asrProfile.recordingTurnSilenceMs === undefined ? {} : {
        KERNEL_ASR_RECORDING_TURN_SILENCE_MS: String(config.provision.asrProfile.recordingTurnSilenceMs),
      }),
    });
  }
  const githubIssue: Record<string, string> = {};
  if (config.provision.githubIssueProfile) {
    if (!githubIssueToken) throw new Error("GITHUB_ISSUE_CONFIGURATION_INVALID");
    Object.assign(githubIssue, {
      GITHUB_ISSUE_TOKEN: githubIssueToken,
      GITHUB_ISSUE_REPO_OWNER: config.provision.githubIssueProfile.repoOwner,
      GITHUB_ISSUE_REPO_NAME: config.provision.githubIssueProfile.repoName,
      GITHUB_ISSUE_ATTACHMENTS_BRANCH: config.provision.githubIssueProfile.attachmentsBranch,
    });
  }
  const mail: Record<string, string> = {};
  if (mailProfile) {
    if (mailProfile.provider === "aliyun") {
      if (!mailPrimarySecret || !mailSecondarySecret) throw new Error("MAIL_CONFIGURATION_INVALID");
      Object.assign(mail, {
        MAIL_PROVIDER: "aliyun",
        ALIYUN_DM_ACCESS_KEY_ID: mailPrimarySecret,
        ALIYUN_DM_ACCESS_KEY_SECRET: mailSecondarySecret,
        ALIYUN_DM_ACCOUNT_NAME: mailProfile.accountName,
        MAIL_FROM: mailProfile.accountName,
        ...(mailProfile.fromAlias ? { ALIYUN_DM_FROM_ALIAS: mailProfile.fromAlias } : {}),
        ...(mailProfile.regionId ? { ALIYUN_DM_REGION_ID: mailProfile.regionId } : {}),
        ...(mailProfile.tagName ? { ALIYUN_DM_TAG_NAME: mailProfile.tagName } : {}),
      });
    } else {
      if (!mailPrimarySecret) throw new Error("MAIL_CONFIGURATION_INVALID");
      Object.assign(mail, {
        CLOUDFLARE_ACCOUNT_ID: mailProfile.cloudflareAccountId,
        CLOUDFLARE_EMAIL_API_TOKEN: mailPrimarySecret,
        MAIL_FROM: mailProfile.mailFrom,
        CLOUDFLARE_EMAIL_SENDING_DOMAIN: mailProfile.sendingDomain,
        // The API refuses production sends until the operator attests Email Preview is off.
        CLOUDFLARE_EMAIL_PREVIEW_DISABLED: "true",
      });
    }
  }
  const billingTariff: Record<string, string> = {};
  if (config.provision.billingTariffProfile) {
    const password = await resolveSecret(config.provision.billingTariffProfile.passwordSecretRef, source, context);
    if (!password || password.length < 16 || password.length > 4096 || password !== password.trim() || /[\r\n\0]/.test(password)) {
      throw new Error("BILLING_TARIFF_CONFIGURATION_INVALID");
    }
    Object.assign(billingTariff, { BILLING_TARIFF_DB_USER: "app_billing_tariff_writer", BILLING_TARIFF_DB_PASSWORD: password });
  }
  const platformSuperuser: Record<string, string> = config.provision.platformSuperuserEmails
    ? { PLATFORM_SUPERUSER_EMAILS: config.provision.platformSuperuserEmails.join(",") }
    : {};
  let data: Record<string, string>;
  const environment = config.environment;
  if (environment.profile === "production") {
    try {
      const [db, migration, redis] = await Promise.all([environment.databaseSecretRef, environment.migrationSecretRef, environment.redisSecretRef].map(ref => resolveSecret(ref, source, context)));
      data = productionDataEnvironment(JSON.parse(db!), JSON.parse(migration!), JSON.parse(redis!), environment.rdsTlsException?.kind);
    } catch { assertSecretOperationActive(context); throw new Error("PRODUCTION_DATA_CONFIGURATION_INVALID"); }
  } else {
    data = { PGHOST: "postgres", PGPORT: "5432", PGDATABASE: "workspacex", PGSSLMODE: "disable",
      APP_DB_USER: "app_rw", APP_DB_PASSWORD: secret["app-password"],
      MIGRATION_DB_USER: "postgres", MIGRATION_DB_PASSWORD: secret["owner-password"],
      DIAG_DB_USER: "app_diag_ro", DIAG_DB_PASSWORD: secret["diag-password"],
      AGENT_DB_USER: "agent_server", AGENT_DB_PASSWORD: secret["agent-password"], AGENT_DB_DATABASE: "workspacex_agent",
      MEMORY_DB_USER: "memory_rw", MEMORY_DB_PASSWORD: secret["memory-password"], MEMORY_DB_OWNER: "memory_owner",
      MEMORY_DB_OWNER_PASSWORD: secret["memory-owner-password"], MEMORY_DB_DATABASE: "workspacex_memory",
      REDIS_HOST: "redis", REDIS_PORT: "6379", REDIS_PASSWORD: secret["redis-password"], REDIS_TLS: "false" };
  }
  if (billingTariff.BILLING_TARIFF_DB_PASSWORD && [data.APP_DB_PASSWORD, data.DIAG_DB_PASSWORD, data.MIGRATION_DB_PASSWORD].includes(billingTariff.BILLING_TARIFF_DB_PASSWORD)) {
    throw new Error("BILLING_TARIFF_CONFIGURATION_INVALID");
  }
  const apiData = Object.fromEntries(Object.entries(data).filter(([key]) => !key.startsWith("MIGRATION_DB_") && !key.startsWith("AGENT_DB_") && !key.startsWith("MEMORY_DB_")));
  const sharedNative = { NATIVE_SESSION_SOCKET: "/run/sessions/skill-sandbox.sock", DEEP_AGENT_SERVICE_INTERNAL_KEY: secret["service-key"] };
  const api: Record<string, string> = { ...deploymentStorageEnvironment(config), ...apiData, ...model, ...asr, ...githubIssue, ...mail, ...billingTariff, ...platformSuperuser, ...sharedNative,
    // API report generation consumes real provider deltas, as in local runtime.
    KERNEL_MODEL_STREAM_ENABLED: "1",
    NODE_ENV: "production", PORT: "3200",
    // Verification-mail links and the default uptime probe target both derive from the public origin.
    APP_PUBLIC_URL: config.environment.publicUrl, MODEL_CREDENTIAL_KEY: secret["model-cipher"],
    EMAIL_VERIFICATION_SECRET: secret["email-verification"],
    NATIVE_SESSION_BINDING_KEY: secret["native-binding"], KERNEL_NATIVE_RUNTIME: "1",
    KERNEL_SKILL_SANDBOX_SOCKET: "/run/sandbox/skill-sandbox.sock",
    KERNEL_DEEP_AGENT_BASE_URL: "http://agent:8000", KERNEL_SUBTASK_CALLBACK_BASE_URL: "http://api:3200" };
  const agent: Record<string, string> = { ...model, ...sharedNative,
    NATIVE_SESSION_SERVICE_BASE_URL: "http://api:3200", NATIVE_SESSION_SERVICE_KEY: secret["service-key"] };
  const memoryMigration: Record<string, string> = {};
  if (environment.profile === "starter") {
    agent.MEMORY_STORE_DATABASE_URL = `postgresql://memory_rw:${secret["memory-password"]}@postgres:5432/workspacex_memory`;
    agent.MEMORY_STORE_SCHEMA = "workspacex_memory";
    Object.assign(memoryMigration, { MEMORY_STORE_DATABASE_URL: agent.MEMORY_STORE_DATABASE_URL, MEMORY_STORE_MIGRATION_DATABASE_URL: `postgresql://memory_owner:${secret["memory-owner-password"]}@postgres:5432/workspacex_memory`, MEMORY_STORE_SCHEMA: agent.MEMORY_STORE_SCHEMA });
    agent.DATABASE_URI = `postgresql://agent_server:${secret["agent-password"]}@postgres:5432/workspacex_agent`;
    agent.REDIS_URI = `redis://:${secret["redis-password"]}@redis:6379/1`;
  }
  const bootstrapData = Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith("PG") || key.startsWith("APP_DB_") || key === "WORKSPACEX_RDS_TLS_EXCEPTION"));
  const bootstrap: Record<string, string> = { ...bootstrapData, WORKSPACEX_DEPLOY_PROFILE: environment.profile, KERNEL_DEFAULT_AGENT_MODEL_ID: config.provision.modelProfile.modelId, PROVISION_ADMIN_EMAIL: config.provision.adminEmail,
    PROVISION_ADMIN_PASSWORD: secret["admin-password"], PROVISION_ADMIN_NAME: "Administrator", PROVISION_ORG_NAME: "Workspace" };
  assertSecretOperationActive(context);
  return { api, agent, memoryMigration, migration: { ...data, WORKSPACEX_DEPLOY_PROFILE: environment.profile }, bootstrap,
    web: { NODE_ENV: "production", PORT: "3000", API_INTERNAL_URL: "http://api:3200" },
    dependencies: { POSTGRES_USER: data.MIGRATION_DB_USER!, POSTGRES_PASSWORD: data.MIGRATION_DB_PASSWORD!, POSTGRES_DB: data.PGDATABASE!, REDIS_PASSWORD: data.REDIS_PASSWORD! } };
}

/** Docker/Compose raw env-file format, never shell source. Newline injection is refused. */
export function serializeRuntimeEnvironment(values: Record<string, string>): string {
  return Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key) || /[\r\n\0]/.test(value)) throw new Error("INVALID_RUNTIME_ENVIRONMENT");
    return `${key}=${value}`;
  }).join("\n") + "\n";
}
