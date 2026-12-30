/**
 * Dual-Cloud Mail Provider Router (`MAIL_PROVIDER=auto|aliyun|cloudflare`, Refs #8889)
 *
 * Selects Aliyun DirectMail (`dm.aliyuncs.com` / `SingleSendMail`) on Alibaba Cloud CN deployments
 * (`MAIL_PROVIDER=aliyun`, or `MAIL_PROVIDER=auto` when `ALIYUN_DM_ACCESS_KEY_ID` is configured)
 * while keeping Cloudflare Email Service 100% compatible on US/Cloudflare deployments.
 */
import type { VerificationMailTransport } from "../../application/auth/email-verification-ports";
import type { TransactionalMailTransport } from "../../application/notifications/transactional-mail-ports";
import {
  CloudflareEmailTransport,
  lazyCloudflareEmailConfig,
  type CloudflareEmailConfig,
} from "../auth/cloudflare-email-transport";
import {
  AliyunDirectMailTransactionalTransport,
  AliyunDirectMailVerificationTransport,
  lazyAliyunDirectMailConfig,
} from "./aliyun-directmail";
import {
  CloudflareTransactionalEmailTransport,
  lazyTransactionalMailConfig,
  type TransactionalMailConfig,
} from "./cloudflare-transactional-email-transport";

export type ActiveMailProvider = "aliyun" | "cloudflare";

export function resolveMailProvider(env: NodeJS.ProcessEnv = process.env): ActiveMailProvider {
  const explicit = (env.MAIL_PROVIDER ?? "auto").trim().toLowerCase();
  if (explicit === "aliyun" || explicit === "directmail" || explicit === "aliyun-directmail") {
    return "aliyun";
  }
  if (explicit === "cloudflare") {
    return "cloudflare";
  }
  if (explicit !== "auto" && explicit !== "") {
    throw new Error(`Unsupported MAIL_PROVIDER "${env.MAIL_PROVIDER}" (expected auto | aliyun | cloudflare)`);
  }
  const hasAliyun =
    Boolean(env.ALIYUN_DM_ACCESS_KEY_ID?.trim()) ||
    Boolean(env.ALIYUN_DM_ACCOUNT_NAME?.trim());
  return hasAliyun ? "aliyun" : "cloudflare";
}

/**
 * Exposes the `CloudflareEmailConfig` shape expected by `MailOutboxWorker`,
 * `DeliveringPasswordMailer`, and `APP_PUBLIC_URL_PROVIDER`, backed by Aliyun DirectMail
 * config when `resolveMailProvider(env) === "aliyun"`.
 */
export function lazyActiveVerificationEmailConfig(
  env: NodeJS.ProcessEnv = process.env,
): CloudflareEmailConfig {
  if (resolveMailProvider(env) !== "aliyun") {
    return lazyCloudflareEmailConfig(env);
  }
  const aliyun = lazyAliyunDirectMailConfig(env);
  const KEYS = new Set<string | symbol>([
    "accountId",
    "apiToken",
    "mailFrom",
    "appPublicUrl",
    "previewDisabledAttested",
    "workerEnabled",
    "requestTimeoutMs",
    "apiBaseUrl",
  ]);
  const mapProp = (prop: string | symbol) => {
    switch (prop) {
      case "accountId":
        return aliyun.accessKeyId;
      case "apiToken":
        return aliyun.accessKeySecret;
      case "mailFrom":
        return aliyun.accountName;
      case "appPublicUrl":
        return aliyun.appPublicUrl;
      case "previewDisabledAttested":
        return true;
      case "workerEnabled":
        return aliyun.workerEnabled;
      case "requestTimeoutMs":
        return aliyun.requestTimeoutMs;
      case "apiBaseUrl":
        return aliyun.apiBaseUrl;
      default:
        return undefined;
    }
  };
  return new Proxy({} as CloudflareEmailConfig, {
    get: (_t, prop) => (KEYS.has(prop) ? mapProp(prop) : undefined),
    has: (_t, prop) => KEYS.has(prop),
    ownKeys: () => [...KEYS] as (string | symbol)[],
    getOwnPropertyDescriptor: (_t, prop) =>
      KEYS.has(prop)
        ? { configurable: true, enumerable: true, get: () => mapProp(prop) }
        : undefined,
  });
}

/**
 * Exposes the `TransactionalMailConfig` shape expected by `ConfiguredServiceAlerts`
 * (`Boolean(mail.accountId && mail.apiToken && mail.mailFrom)`), backed by Aliyun DirectMail
 * config when `resolveMailProvider(env) === "aliyun"`.
 */
export function lazyActiveTransactionalMailConfig(
  env: NodeJS.ProcessEnv = process.env,
): TransactionalMailConfig {
  if (resolveMailProvider(env) !== "aliyun") {
    return lazyTransactionalMailConfig(env);
  }
  const aliyun = lazyAliyunDirectMailConfig(env);
  const KEYS = new Set<string | symbol>([
    "accountId",
    "apiToken",
    "mailFrom",
    "requestTimeoutMs",
    "apiBaseUrl",
  ]);
  const mapProp = (prop: string | symbol) => {
    switch (prop) {
      case "accountId":
        return aliyun.accessKeyId;
      case "apiToken":
        return aliyun.accessKeySecret;
      case "mailFrom":
        return aliyun.accountName;
      case "requestTimeoutMs":
        return aliyun.requestTimeoutMs;
      case "apiBaseUrl":
        return aliyun.apiBaseUrl;
      default:
        return undefined;
    }
  };
  return new Proxy({} as TransactionalMailConfig, {
    get: (_t, prop) => (KEYS.has(prop) ? mapProp(prop) : undefined),
    has: (_t, prop) => KEYS.has(prop),
    ownKeys: () => [...KEYS] as (string | symbol)[],
    getOwnPropertyDescriptor: (_t, prop) =>
      KEYS.has(prop)
        ? { configurable: true, enumerable: true, get: () => mapProp(prop) }
        : undefined,
  });
}

export function createActiveVerificationMailTransport(
  cloudflareConfig: CloudflareEmailConfig,
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): VerificationMailTransport {
  if (resolveMailProvider(env) === "aliyun") {
    return new AliyunDirectMailVerificationTransport(lazyAliyunDirectMailConfig(env), request);
  }
  return new CloudflareEmailTransport(cloudflareConfig, request);
}

export function createActiveTransactionalMailTransport(
  cloudflareConfig: TransactionalMailConfig,
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): TransactionalMailTransport {
  if (resolveMailProvider(env) === "aliyun") {
    return new AliyunDirectMailTransactionalTransport(lazyAliyunDirectMailConfig(env), request);
  }
  return new CloudflareTransactionalEmailTransport(cloudflareConfig, request);
}
