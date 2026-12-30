/**
 * Aliyun DirectMail (阿里云邮件推送) Zero-SDK Fetch Adapter (Refs #8889)
 *
 * Implements Alibaba Cloud DirectMail OpenAPI `SingleSendMail` (Version `2015-11-23`)
 * using standard RFC 3986 percent-encoding + `HMAC-SHA1` RPC signature over `fetch`.
 *
 * Discipline shared with `CloudflareEmailTransport` / `CloudflareTransactionalEmailTransport`:
 *   - Narrow egress seam: uses native `fetch` only, zero heavy cloud SDK dependencies.
 *   - Production endpoint allowlist: in `NODE_ENV === "production"`, `apiBaseUrl` MUST point to
 *     an official Alibaba Cloud DirectMail host (`dm.aliyuncs.com` or `dm.<region>.aliyuncs.com`)
 *     over HTTPS so credentials/challenges can never be redirected to an untrusted host.
 *   - Non-production permissive loopback: tests & local loopback providers may override
 *     `ALIYUN_DM_API_BASE_URL` (e.g. `http://127.0.0.1:...`).
 *   - Proxy-deferred lazy configuration so an unconfigured optional mail subsystem never crashes
 *     API process startup during DI instantiation.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { VerificationMailTransport } from "../../application/auth/email-verification-ports";
import {
  TransactionalMailError,
  type TransactionalMailMessage,
  type TransactionalMailResult,
  type TransactionalMailTransport,
} from "../../application/notifications/transactional-mail-ports";
import { MailTransportError } from "../auth/cloudflare-email-transport";
import { renderBrandEmailHtml } from "./email-branding";

export const ALIYUN_DM_API_VERSION = "2015-11-23";
export const ALIYUN_DM_DEFAULT_REGION = "cn-hangzhou";
export const ALIYUN_DM_CN_ENDPOINT = "https://dm.aliyuncs.com";

const OFFICIAL_DM_HOST_RE = /^dm(?:\.[a-z]{2}-[a-z0-9-]+)?\.aliyuncs\.com$/i;

const PERMANENT_BOUNCE_CODES = new Set([
  "InvalidToAddress",
  "InvalidMailAddress.NotFound",
  "InvalidReceiverName",
  "InvalidReceiver",
  "SendMail.AddressBlocked",
  "InvalidAddress",
]);

export interface AliyunDirectMailConfig {
  readonly accessKeyId: string;
  readonly accessKeySecret: string;
  readonly accountName: string;
  readonly fromAlias: string;
  readonly addressType: 0 | 1;
  readonly replyToAddress: boolean;
  readonly tagName?: string;
  readonly regionId: string;
  readonly apiBaseUrl: string;
  readonly appPublicUrl: string;
  readonly workerEnabled: boolean;
  readonly requestTimeoutMs: number;
}

export function defaultAliyunDirectMailBaseUrl(regionId: string): string {
  const trimmed = regionId.trim().toLowerCase() || ALIYUN_DM_DEFAULT_REGION;
  if (trimmed === "cn-hangzhou") return ALIYUN_DM_CN_ENDPOINT;
  return `https://dm.${trimmed}.aliyuncs.com`;
}

export function isOfficialAliyunDirectMailUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && OFFICIAL_DM_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function resolveAliyunDirectMailBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
  regionId = ALIYUN_DM_DEFAULT_REGION,
): string {
  const raw = env.ALIYUN_DM_API_BASE_URL;
  if (!raw || raw.trim() === "") {
    return defaultAliyunDirectMailBaseUrl(regionId);
  }
  const normalized = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("ALIYUN_DM_API_BASE_URL must be an absolute http(s) URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("ALIYUN_DM_API_BASE_URL must use http or https");
  }
  if (env.NODE_ENV === "production" && !isOfficialAliyunDirectMailUrl(normalized)) {
    throw new Error(
      "ALIYUN_DM_API_BASE_URL in production must be an official HTTPS Alibaba Cloud DirectMail endpoint (dm.aliyuncs.com or dm.<region>.aliyuncs.com)",
    );
  }
  return normalized;
}

export function aliyunDirectMailConfig(env: NodeJS.ProcessEnv = process.env): AliyunDirectMailConfig {
  const production = env.NODE_ENV === "production";
  const regionId = (env.ALIYUN_DM_REGION_ID ?? ALIYUN_DM_DEFAULT_REGION).trim() || ALIYUN_DM_DEFAULT_REGION;
  const accessKeyId = (env.ALIYUN_DM_ACCESS_KEY_ID ?? env.ALIBABA_CLOUD_ACCESS_KEY_ID ?? "").trim();
  const accessKeySecret = (env.ALIYUN_DM_ACCESS_KEY_SECRET ?? env.ALIBABA_CLOUD_ACCESS_KEY_SECRET ?? "").trim();
  const accountName = (env.ALIYUN_DM_ACCOUNT_NAME ?? env.MAIL_FROM ?? "").trim();
  const fromAlias = (env.ALIYUN_DM_FROM_ALIAS ?? "WorkspaceX").trim() || "WorkspaceX";
  const addressTypeRaw = (env.ALIYUN_DM_ADDRESS_TYPE ?? "1").trim();
  const addressType: 0 | 1 = addressTypeRaw === "0" ? 0 : 1;
  const replyToAddress = env.ALIYUN_DM_REPLY_TO_ADDRESS === "true";
  const tagName = env.ALIYUN_DM_TAG_NAME?.trim() || undefined;
  const appPublicUrl = (env.APP_PUBLIC_URL ?? (production ? "" : "http://localhost:3000")).trim();

  if (production && (!accessKeyId || !accessKeySecret || !accountName || !appPublicUrl)) {
    throw new Error("Aliyun DirectMail delivery configuration is incomplete");
  }
  if (production && !appPublicUrl.startsWith("https://")) {
    throw new Error("APP_PUBLIC_URL must use HTTPS in production");
  }
  if (production && !accountName.includes("@")) {
    throw new Error("ALIYUN_DM_ACCOUNT_NAME / MAIL_FROM must be a valid sender email address");
  }

  return {
    accessKeyId,
    accessKeySecret,
    accountName,
    fromAlias,
    addressType,
    replyToAddress,
    ...(tagName ? { tagName } : {}),
    regionId,
    apiBaseUrl: resolveAliyunDirectMailBaseUrl(env, regionId),
    appPublicUrl,
    workerEnabled: production || env.MAIL_OUTBOX_WORKER_ENABLED === "1",
    requestTimeoutMs: 10_000,
  };
}

export function lazyAliyunDirectMailConfig(
  env: NodeJS.ProcessEnv = process.env,
): AliyunDirectMailConfig {
  let resolved: AliyunDirectMailConfig | null = null;
  const get = (): AliyunDirectMailConfig => (resolved ??= aliyunDirectMailConfig(env));
  const KEYS = new Set<string | symbol>([
    "accessKeyId",
    "accessKeySecret",
    "accountName",
    "fromAlias",
    "addressType",
    "replyToAddress",
    "tagName",
    "regionId",
    "apiBaseUrl",
    "appPublicUrl",
    "workerEnabled",
    "requestTimeoutMs",
  ]);
  return new Proxy({} as AliyunDirectMailConfig, {
    get: (_t, prop) => (KEYS.has(prop) ? get()[prop as keyof AliyunDirectMailConfig] : undefined),
    has: (_t, prop) => KEYS.has(prop),
    ownKeys: () => [...KEYS] as (string | symbol)[],
    getOwnPropertyDescriptor: (_t, prop) =>
      KEYS.has(prop)
        ? { configurable: true, enumerable: true, get: () => get()[prop as keyof AliyunDirectMailConfig] }
        : undefined,
  });
}

/**
 * Alibaba Cloud POP/RPC RFC 3986 strict percent-encoder.
 * `encodeURIComponent` leaves `! ' ( ) *` unencoded; POP signature rules require uppercase `%XX`
 * for all reserved/special characters while keeping `[A-Za-z0-9-_.~]` unencoded.
 */
export function aliyunPercentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/\*/g, "%2A")
    .replace(/%7E/gi, "~")
    .replace(/[!'()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function buildAliyunCanonicalQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => `${aliyunPercentEncode(key)}=${aliyunPercentEncode(params[key] ?? "")}`)
    .join("&");
}

export function signAliyunRpcParams(
  method: "POST" | "GET",
  params: Record<string, string>,
  accessKeySecret: string,
): { readonly signature: string; readonly encodedBody: string } {
  const canonical = buildAliyunCanonicalQuery(params);
  const stringToSign = `${method}&${aliyunPercentEncode("/")}&${aliyunPercentEncode(canonical)}`;
  const signature = createHmac("sha1", `${accessKeySecret}&`)
    .update(stringToSign, "utf8")
    .digest("base64");
  const fullParams: Record<string, string> = { ...params, Signature: signature };
  return {
    signature,
    encodedBody: buildAliyunCanonicalQuery(fullParams),
  };
}

interface SingleSendMailCallInput {
  readonly to: string;
  readonly subject: string;
  readonly textBody: string;
  readonly htmlBody: string;
  readonly tagName?: string;
  readonly signatureNonce?: string;
  readonly timestampIso?: string;
}

interface DirectMailEnvelope {
  readonly EnvId?: unknown;
  readonly RequestId?: unknown;
  readonly Code?: unknown;
  readonly Message?: unknown;
}

async function executeSingleSendMail(
  config: AliyunDirectMailConfig,
  input: SingleSendMailCallInput,
  request: typeof fetch,
  now: () => Date,
): Promise<{ readonly providerMessageId: string; readonly status: number }> {
  const timestamp = (input.timestampIso ?? now().toISOString()).replace(/\.\d{3}Z$/, "Z");
  const nonce = input.signatureNonce ?? randomUUID();
  const effectiveTag = input.tagName ?? config.tagName;

  const params: Record<string, string> = {
    AccessKeyId: config.accessKeyId,
    AccountName: config.accountName,
    Action: "SingleSendMail",
    AddressType: String(config.addressType),
    Format: "JSON",
    FromAlias: config.fromAlias,
    HtmlBody: input.htmlBody,
    RegionId: config.regionId,
    ReplyToAddress: config.replyToAddress ? "true" : "false",
    SignatureMethod: "HMAC-SHA1",
    SignatureNonce: nonce,
    SignatureVersion: "1.0",
    Subject: input.subject.slice(0, 250),
    TextBody: input.textBody,
    Timestamp: timestamp,
    ToAddress: input.to,
    Version: ALIYUN_DM_API_VERSION,
    ...(effectiveTag ? { TagName: effectiveTag } : {}),
  };

  const { encodedBody } = signAliyunRpcParams("POST", params, config.accessKeySecret);

  const abort = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      abort.abort();
      reject(new TransactionalMailError("timeout"));
    }, config.requestTimeoutMs);
  });

  const sendOp = async () => {
    let response: Response;
    try {
      response = await request(`${config.apiBaseUrl}/`, {
        method: "POST",
        signal: abort.signal,
        headers: {
          "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
          accept: "application/json",
          "x-sdk-client": "workspacex-directmail-fetch/1.0",
        },
        body: encodedBody,
      });
    } catch {
      throw new TransactionalMailError(abort.signal.aborted ? "timeout" : "network");
    }

    const body = (await response.json().catch(() => null)) as DirectMailEnvelope | null;
    if (!response.ok) {
      const code = typeof body?.Code === "string" ? body.Code : "";
      if (PERMANENT_BOUNCE_CODES.has(code)) {
        throw new TransactionalMailError("provider_permanent_bounce");
      }
      throw new TransactionalMailError(`provider_http_${response.status}`);
    }

    if (!body || typeof body !== "object") {
      throw new TransactionalMailError("provider_invalid_response");
    }
    if (typeof body.Code === "string" && body.Code.length > 0) {
      if (PERMANENT_BOUNCE_CODES.has(body.Code)) {
        throw new TransactionalMailError("provider_permanent_bounce");
      }
      throw new TransactionalMailError("provider_invalid_response");
    }
    const envId = typeof body.EnvId === "string" && body.EnvId.trim().length > 0 ? body.EnvId.trim() : "";
    const reqId = typeof body.RequestId === "string" && body.RequestId.trim().length > 0 ? body.RequestId.trim() : "";
    const providerMessageId = envId || reqId;
    if (!providerMessageId) {
      throw new TransactionalMailError("provider_invalid_response");
    }
    return { providerMessageId, status: response.status };
  };

  try {
    return await Promise.race([sendOp(), timedOut]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export class AliyunDirectMailTransactionalTransport implements TransactionalMailTransport {
  constructor(
    private readonly config: AliyunDirectMailConfig,
    private readonly request: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private resolveConfig(): AliyunDirectMailConfig {
    try {
      return {
        accessKeyId: this.config.accessKeyId,
        accessKeySecret: this.config.accessKeySecret,
        accountName: this.config.accountName,
        fromAlias: this.config.fromAlias,
        addressType: this.config.addressType,
        replyToAddress: this.config.replyToAddress,
        ...(this.config.tagName ? { tagName: this.config.tagName } : {}),
        regionId: this.config.regionId,
        apiBaseUrl: this.config.apiBaseUrl,
        appPublicUrl: this.config.appPublicUrl,
        workerEnabled: this.config.workerEnabled,
        requestTimeoutMs: this.config.requestTimeoutMs,
      };
    } catch (cause) {
      throw new TransactionalMailError("configuration_invalid", { cause });
    }
  }

  async send(message: TransactionalMailMessage): Promise<TransactionalMailResult> {
    const config = this.resolveConfig();
    if (!config.accessKeyId || !config.accessKeySecret || !config.accountName) {
      throw new TransactionalMailError("configuration_missing");
    }
    const htmlBody = renderBrandEmailHtml({
      heading: message.subject,
      text: message.text,
      ...(message.cta ? { cta: message.cta } : {}),
      ...(message.preheader ? { preheader: message.preheader } : {}),
    });
    const result = await executeSingleSendMail(
      config,
      {
        to: message.to,
        subject: message.subject,
        textBody: message.text,
        htmlBody,
        ...(message.tagName ? { tagName: message.tagName } : {}),
      },
      this.request,
      this.now,
    );
    return { providerMessageId: result.providerMessageId };
  }
}

export class AliyunDirectMailVerificationTransport implements VerificationMailTransport {
  constructor(
    private readonly config: AliyunDirectMailConfig,
    private readonly request: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async deliver(input: { outboxId: string; to: string; verificationUrl: string }) {
    let config: AliyunDirectMailConfig;
    try {
      config = {
        accessKeyId: this.config.accessKeyId,
        accessKeySecret: this.config.accessKeySecret,
        accountName: this.config.accountName,
        fromAlias: this.config.fromAlias,
        addressType: this.config.addressType,
        replyToAddress: this.config.replyToAddress,
        ...(this.config.tagName ? { tagName: this.config.tagName } : {}),
        regionId: this.config.regionId,
        apiBaseUrl: this.config.apiBaseUrl,
        appPublicUrl: this.config.appPublicUrl,
        workerEnabled: this.config.workerEnabled,
        requestTimeoutMs: this.config.requestTimeoutMs,
      };
    } catch {
      throw new MailTransportError("configuration_invalid", false);
    }

    if (!config.accessKeyId || !config.accessKeySecret || !config.accountName) {
      throw new MailTransportError("configuration_missing", false);
    }

    const htmlBody = renderBrandEmailHtml({
      heading: "验证你的 WorkspaceX 邮箱",
      text: "点击下方按钮完成邮箱验证。如果这不是你本人的操作，忽略这封邮件即可。",
      cta: { label: "验证邮箱", url: input.verificationUrl },
    });

    try {
      const res = await executeSingleSendMail(
        config,
        {
          to: input.to,
          subject: "Verify your WorkspaceX email",
          textBody: `Verify your email: ${input.verificationUrl}`,
          htmlBody,
          signatureNonce: `${input.outboxId}-${randomUUID().slice(0, 8)}`,
        },
        this.request,
        this.now,
      );
      return { providerMessageId: res.providerMessageId };
    } catch (error) {
      if (error instanceof TransactionalMailError) {
        if (error.category === "provider_permanent_bounce" || error.category.startsWith("configuration_")) {
          throw new MailTransportError(error.category, false);
        }
        if (error.category.startsWith("provider_http_")) {
          const status = Number(error.category.slice("provider_http_".length));
          throw new MailTransportError(error.category, status === 429 || status >= 500);
        }
        throw new MailTransportError(error.category, true);
      }
      throw new MailTransportError("network", true);
    }
  }
}
