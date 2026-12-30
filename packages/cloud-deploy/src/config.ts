import { z } from "zod";

export const RDS_TLS_EXCEPTION_KIND = "aliyun-postgresql-serverless-no-tls" as const;

const text = z.string().min(1).max(512).regex(/^(?!.*REPLACE_WITH_)[^\s\u0000-\u001f]+$/);
const identifier = text.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
const region = text.regex(/^[a-z]{2}-[a-z]+-\d+$|^[a-z]{2}-[a-z]+$/);
// Only references are accepted. No values are read or expanded by this package.
const secretRef = text.regex(/^(env:[A-Z][A-Z0-9_]*|file:\/(?:[a-zA-Z0-9_-][a-zA-Z0-9._-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*)$/);
const absoluteDirectory = text.regex(/^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9._-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/);
const ipv4Cidr = z.string().regex(/^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/).refine(value => {
  const [address, prefix] = value.split("/");
  return address!.split(".").every(octet => Number(octet) <= 255) && Number(prefix) <= 32 && value !== "0.0.0.0/0";
});
const ipv4 = z.string().regex(/^(?:\d{1,3}\.){3}\d{1,3}$/).refine(value =>
  value.split(".").every(octet => Number(octet) <= 255));
// URLs cannot contain credentials, query strings or fragments. Configuration URLs are
// not fetched during validation. The cloud preflight must verify routing and reachability.
const origin = text.regex(/^https:\/\/[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?(?::[1-9][0-9]{0,4})?\/?$/).url();
const modelUrl = text.regex(/^https:\/\/[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?(?::[1-9][0-9]{0,4})?(?:\/[a-zA-Z0-9._~-]+)*\/?$/).url();
const email = z.string().max(254).email();
const hostname = z.string().min(1).max(253).regex(/^(?!-)[a-z0-9-]{1,63}(?<!-)(?:\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/);
const githubRepositoryPart = z.string().min(1).max(100).regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?$/);
const websocketUrl = text.regex(/^wss:\/\/[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?(?::[1-9][0-9]{0,4})?(?:\/[a-zA-Z0-9._~-]+)*\/?$/).url();
const commonEnvironment = {
  regionId: region,
  ecsInstanceId: text.regex(/^i-[a-zA-Z0-9]+$/),
  runtimeRole: identifier,
  ossBucket: text.regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
  ossEndpoint: text.regex(/^https:\/\/oss-[a-z0-9-]+(?:-internal)?\.aliyuncs\.com$/),
  ossPrefix: text.regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/),
  publicUrl: origin,
  tlsSecretRef: secretRef,
};
const starter = z.object({
  ...commonEnvironment,
  profile: z.literal("starter"),
  dataVolumePath: absoluteDirectory,
  backupTargetRef: secretRef,
}).strict();
const production = z.object({
  ...commonEnvironment,
  profile: z.literal("production"),
  preflightTargetIp: ipv4.optional(),
  rdsInstanceId: text.regex(/^pgm-[a-zA-Z0-9]+$/),
  redisInstanceId: text.regex(/^r-[a-zA-Z0-9]+$/),
  databaseSecretRef: secretRef,
  migrationSecretRef: secretRef,
  redisSecretRef: secretRef,
  backupRetentionDays: z.number().int().min(1).max(3650),
  rdsTlsException: z.object({
    kind: z.literal(RDS_TLS_EXCEPTION_KIND),
    allowedCidrs: z.array(ipv4Cidr).min(1).max(32),
  }).strict().optional(),
}).strict();

/** Structural contract shared by runtime validation and the generated JSON Schema. */
export const deploymentInputSchema = z.object({
  schemaVersion: z.literal(1),
  environment: z.discriminatedUnion("profile", [starter, production]),
  provision: z.object({
    release: text.regex(/^v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*)?$/),
    adminEmail: email,
    platformSuperuserEmails: z.array(email).min(1).max(32).optional(),
    modelProfile: z.object({
      baseUrl: modelUrl,
      modelId: identifier,
      apiKeySecretRef: secretRef,
    }).strict(),
    // Explicit capability: absent leaves the tariff writer unavailable. No app/owner fallback.
    billingTariffProfile: z.object({ passwordSecretRef: secretRef }).strict().optional(),
    asrProfile: z.object({
      recordingTurnSilenceMs: z.number().int().min(200).max(2000).optional(),
      provider: identifier,
      baseUrl: websocketUrl,
      modelId: identifier,
      apiKeySecretRef: secretRef,
    }).strict().optional(),
    githubIssueProfile: z.object({
      tokenSecretRef: secretRef,
      repoOwner: githubRepositoryPart,
      repoName: githubRepositoryPart,
      attachmentsBranch: identifier,
    }).strict().optional(),
    // Transactional & verification email delivery (Cloudflare Email Service or Aliyun DirectMail).
    // Omitted = the API starts but every send is refused as MAIL_NOT_CONFIGURED.
    mailProfile: z.union([
      z.object({
        provider: z.literal("cloudflare").optional(),
        cloudflareAccountId: identifier,
        apiTokenSecretRef: secretRef,
        mailFrom: email,
        // The domain onboarded in Cloudflare Email Sending; mailFrom must be on it.
        sendingDomain: hostname,
      }).strict(),
      z.object({
        provider: z.literal("aliyun"),
        accessKeyIdSecretRef: secretRef,
        accessKeySecretRef: secretRef,
        accountName: email,
        sendingDomain: hostname,
        fromAlias: text.max(64).optional(),
        regionId: region.optional(),
        tagName: identifier.optional(),
      }).strict(),
    ]).optional(),
  }).strict(),
}).strict();

/** Cross-field conditions also run in the CLI; JSON Schema is only structural validation. */
export const deploymentConfigSchema = deploymentInputSchema.superRefine((config, ctx) => {
  const env = config.environment;
  const endpoints = [
    `https://oss-${env.regionId}.aliyuncs.com`,
    `https://oss-${env.regionId}-internal.aliyuncs.com`,
  ];
  if (!endpoints.includes(env.ossEndpoint)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["environment", "ossEndpoint"], message: "REGION_MISMATCH" });
  }
  if (env.profile === "production" && env.databaseSecretRef === env.migrationSecretRef) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["environment", "migrationSecretRef"], message: "SEPARATE_ROLES_REQUIRED" });
  }
  const mail = config.provision.mailProfile;
  if (mail) {
    const sender = mail.provider === "aliyun" ? mail.accountName : mail.mailFrom;
    const senderField = mail.provider === "aliyun" ? "accountName" : "mailFrom";
    if (sender.slice(sender.lastIndexOf("@") + 1).toLowerCase() !== mail.sendingDomain) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["provision", "mailProfile", senderField], message: "MAIL_FROM_NOT_ON_SENDING_DOMAIN" });
    }
  }
  const superusers = config.provision.platformSuperuserEmails;
  if (superusers && new Set(superusers.map(value => value.trim().toLowerCase())).size !== superusers.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["provision", "platformSuperuserEmails"], message: "DUPLICATE_PLATFORM_SUPERUSER" });
  }
});

export type DeploymentConfig = z.infer<typeof deploymentConfigSchema>;
export type DeploymentProfile = DeploymentConfig["environment"]["profile"];
export type ConfigError = { path: string; code: string };

export function validateDeploymentConfig(input: unknown):
  | { ok: true; config: DeploymentConfig; plan: ReturnType<typeof deploymentPlan> }
  | { ok: false; errors: ConfigError[] } {
  const result = deploymentConfigSchema.safeParse(input);
  if (!result.success) {
    // Zod's messages can contain unknown property names and received enum values. Only
    // emit fixed codes and schema-owned paths, never user-controlled messages or values.
    const errors = result.error.issues.map((issue) => ({
      path: issue.path.join(".") || "$",
      code: issue.code === "custom" ? issue.message : issue.code,
    }));
    return { ok: false, errors };
  }
  return { ok: true, config: result.data, plan: deploymentPlan(result.data) };
}

function deploymentPlan(config: DeploymentConfig) {
  return {
    profile: config.environment.profile,
    release: config.provision.release,
    database: config.environment.profile === "starter" ? "ecs-postgresql" : "rds-postgresql",
    redis: config.environment.profile === "starter" ? "ecs-redis" : "managed-redis",
    objectStorage: "oss" as const,
    applicationReplicas: 1,
    provisionDeadlineSeconds: 300,
    cloudVerified: false as const,
    status: "configuration-valid-cloud-preflight-required" as const,
  };
}
