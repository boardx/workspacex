/**
 * Local <-> Cloud **configuration parity inventory** (PROP-LOCAL-WORKSPACE-001 §1.3 / §6
 * "single required env inventory", previously unimplemented).
 *
 * ## What it answers
 *
 * "Why doesn't Local edition set this env var that the API reads?" — previously nothing answered
 * that. `config.ts` only lists what Local **sets**; among the 90+ unset vars, deciding which ones
 * have good defaults, which are cloud-only, which disable a local capability, and which would
 * weaken local guarantees was left to guesswork. Every new `KERNEL_*` risked silently introducing
 * a gap — `SKILL_STARTER_PACK_ROOT` slipped through exactly this way: unset meant pack source
 * always returned NOT_FOUND, making Local's starter-pack import surface 404 with nothing failing.
 *
 * Therefore this inventory is a **gate**, not documentation: `test/parity.test.ts` scans real
 * `env.X` reads in `apps/api/src`; any variable neither supplied by `config.ts` nor listed here
 * immediately fails tests. Adding a new env var forces the author to decide how Local handles it
 * instead of silently leaving a hole.
 *
 * ⚠ This file does **not** repeat what `config.ts` supplies: `supplied` is computed, not written
 *   down. Never declare the same fact in two places (AGENTS.md).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Disposition of an unsupplied env var in Local mode. Closed set of four categories.
 *
 * ⚠ There is intentionally no "unknown" tier. Not knowing which tier applies means its impact on
 *   Local mode has not been evaluated yet — which is the whole point of this inventory.
 */
export type ParityStatus =
  /** API built-in default is already right for Local (timeouts, feature defaults, model IDs falling back to `KERNEL_MODEL_ID`, etc.). */
  | "default-ok"
  /** Only meaningful in container/cloud orchestration; Local has no such component, so absence changes nothing. */
  | "cloud-only"
  /** Absence = a capability is **explicitly disabled** locally. Must be labeled honestly to users, never fail silently. */
  | "unavailable-locally"
  /** Setting it locally would weaken Local's security guarantees; must stay unset. */
  | "must-stay-unset";

export interface ParityGroup {
  readonly status: ParityStatus;
  readonly reason: string;
  readonly names: readonly string[];
}

/**
 * Env vars not supplied by `config.ts`, grouped by disposition.
 *
 * ⚠ Order does not matter, grouping does; each name may appear in at most one group (enforced by tests).
 */
export const WEB_SEARCH_ENV_KEYS = ["KERNEL_GUIDED_SEARCH_URL", "KERNEL_GUIDED_LOCAL_DISCOVERY"] as const;
export const BILLING_PAYMENT_ENV_KEYS: readonly string[] = [
  "BILLING_DEPLOYMENT",
  "BILLING_CATALOG_MARKET",
  "BILLING_STRIPE_ENABLED",
  "BILLING_WECHAT_ENABLED",
  "WECHAT_PAY_APP_ID",
  "WECHAT_PAY_MCH_ID",
  "WECHAT_PAY_API_V3_KEY",
  "WECHAT_PAY_MCH_SERIAL_NO",
  "WECHAT_PAY_PRIVATE_KEY",
  "WECHAT_PAY_PRIVATE_KEY_PATH",
  "WECHAT_PAY_PLATFORM_PUBLIC_KEY",
  "WECHAT_PAY_PLATFORM_PUBLIC_KEY_PATH",
  "WECHAT_PAY_PLATFORM_KEY_ID",
  "WECHAT_PAY_NOTIFY_URL",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PAYMENT_LINK",
  "STRIPE_MANAGEMENT_PORTAL",
  "STRIPE_RETURN_URL",
  "STRIPE_RETURN_LINK",
];

export const LOCAL_ENV_PARITY: readonly ParityGroup[] = [
  {
    status: "cloud-only",
    reason: "Local transcript synthesis uses the configured Ollama model. Inherited DashScope credentials or model overrides could select a remote model or forward a cloud key to a local endpoint.",
    names: ["DASHSCOPE_API_KEY", "DASHSCOPE_BASE_URL", "DASHSCOPE_MODEL", "KERNEL_TRANSCRIPT_SYNTHESIS_MODEL_ID"],
  },
  {
    status: "default-ok",
    reason: "The thumbnail renderer discovers local Chromium when the override is unset. If Chromium is unavailable, the optional thumbnail worker stays idle and the whiteboard remains usable.",
    names: ["BOARD_THUMBNAIL_CHROMIUM"],
  },
  {
    status: "cloud-only",
    reason: "Global tariff activation uses a separately provisioned cloud PostgreSQL writer role. " +
      "Local PGlite does not provision this role or its credentials; when both values are absent, " +
      "billingTariffWriterConfig returns no writer and price activation remains unavailable. " +
      "Local configuration must not invent or inherit cloud writer credentials.",
    names: ["BILLING_TARIFF_DB_USER", "BILLING_TARIFF_DB_PASSWORD"],
  },
  {
    status: "default-ok",
    reason: "PATH 由 processes.ts 的 baseEnv 继承宿主环境，图片解码子进程沿用该搜索路径。" +
      "它不是 API 专用配置，本地无需覆盖宿主 PATH 或另造一份可执行文件搜索路径。",
    names: ["PATH"],
  },
  {
    status: "default-ok",
    reason: "Omitting this opt-in endpoint keeps the existing guided research reader. " +
      "The desktop bundle does not start a Firecrawl Local service.",
    names: ["KERNEL_GUIDED_FIRECRAWL_LOCAL_URL"],
  },
  {
    status: "default-ok",
    reason: "The API uses the existing Credit tariff at 100% when no environment rate is configured.",
    names: ["WORKSPACEX_CREDIT_RATE_BPS"],
  },
  {
    status: "unavailable-locally",
    reason: "微信充值和 Stripe 订阅需要外部支付服务及商户凭据，本地版零出网且不配置这些凭据。" +
      "缺失时 billing/config 返回空渠道，购买入口隐藏；本地模型使用不需要在线支付。",
    names: BILLING_PAYMENT_ENV_KEYS,
  },
  {
    status: "default-ok",
    reason: "Product quota admission is a cloud opt-in enabled only by the value 1. " +
      "Leaving it unset preserves the local PGlite/model runtime default without requiring cloud quota configuration.",
    names: ["KERNEL_AI_PRODUCT_QUOTA_ENABLED"],
  },
  {
    status: "cloud-only",
    reason: "The platform organization catalog uses a dedicated cloud database role with separate " +
      "credentials. Local PGlite has no separate catalog role; the API returns no catalog connection " +
      "when both credentials are absent, so local configuration must not invent cloud credentials.",
    names: ["PLATFORM_ORG_CATALOG_DB_USER", "PLATFORM_ORG_CATALOG_DB_PASSWORD"],
  },
  {
    status: "default-ok",
    reason:
      "API 自带的默认值就是本地形态要的答案：超时/轮询/日志阈值，默认开着的 autostart，" +
      "以及一路回退到 KERNEL_MODEL_ID 的那些专用模型 id。显式再设一遍只会多一份会漂移的副本。",
    names: [
      "AGENT_STARTER_PACK_ROOT", // Repo has no agent starter pack dir; unset in cloud too, not a local gap
      // AG03: falls back to repo-relative `requirements/work-stack-v2/workflows/` (present in both
      // local and cloud), so the default is already right — not a local gap.
      "WORKFLOW_DEFINITIONS_ROOT",
      // Vars merged into main later and previously unclassified (#4549 realtime digital human / KG S8 / survey / workflow SSE):
      // remaining digital-human voice/transcription configs have built-in defaults; survey model falls back
      // to KERNEL_MODEL_ID; the rest are intervals/flags/SLO thresholds whose defaults are right for Local.
      "KERNEL_OMNI_REALTIME_VOICE", "KERNEL_OMNI_REALTIME_VOICE_MAP", "KERNEL_OMNI_REALTIME_TRANSCRIPTION_MODEL",
      "KERNEL_SURVEY_MODEL_ID",
      "KERNEL_TRANSCRIPT_SYNTHESIS_MODEL_ID",
      "KERNEL_WORKFLOW_SSE_REPLAY_WINDOW", "KG_CONSOLIDATION_INTERVAL_MS", "KG_CONSOLIDATION_WORKER",
      "KG_EXTRACTION_GATE_MODEL", "KG_EXTRACTION_SLO_FAILURE_RATE", "KG_EXTRACTION_SLO_P95_MS",
      "KG_EXTRACTION_SLO_STUCK_LEASES",
      "DEBUG_TRACE_ENABLED", "DEBUG_TRACE_SLOW_MS", "DEBUG_TRACE_STALL_MS",
      "KERNEL_AGENT_RUN_AUTOSTART", "KERNEL_AGENT_RUN_STALE_RUNNING_MS",
      "KERNEL_ATTACHMENT_EXTRACTION_AUTOSTART", "KERNEL_SKILL_TRIALRUN_AUTOSTART",
      "KERNEL_ASR_FINISH_GRACE_MS", "KERNEL_ASR_NEUTRAL_CONFIDENCE",
      "KERNEL_ASR_RECORDING_TURN_SILENCE_MS", "KERNEL_ASR_TURN_SILENCE_MS",
      "KERNEL_CANVAS_TEMPLATE_MODEL_ID", "KERNEL_CANVAS_TEMPLATE_MODEL_PROVIDER",
      "KERNEL_GUIDED_RESEARCH_MODEL_PROVIDER",
      "KERNEL_DIGITAL_INTERVIEW_SKILL_MODEL_ID",
      "KERNEL_ERROR_LOG_SUMMARY_MODEL_ID", "KERNEL_SKILL_TRIALRUN_MODEL_ID",
      // Knowledge extraction model (added to API 2026-09-24): falls back to KERNEL_DEFAULT_AGENT_MODEL_ID ->
      // KERNEL_MODEL_ID, which Local sets to the local chat model — works locally with zero egress.
      "KERNEL_KG_EXTRACTION_MODEL_ID",
      // Whiteboard pagination cursor signing secret (added to API 2026-09-26): when unset, derives a
      // purpose-scoped key via HMAC from MODEL_CREDENTIAL_KEY, which Local generates per install.
      // Leaving it unset is intentional: a second secret only adds drift without improving security.
      "WHITEBOARD_CURSOR_SECRET",
      "KERNEL_DEEP_AGENT_POLL_INTERVAL_MS",
      "KERNEL_DESIGN_CHAT_TIMEOUT_MS", "KERNEL_KEEP_LOGS",
      // Full HTML pages by default; only explicit 0 reverts to component tree, no need to repeat locally.
      "DESIGN_HTML_PAGES",
      "KERNEL_MODEL_TIMEOUT_MS",
      "KERNEL_STANDARD_SCHEDULER", // Off in cloud too (no deployment in this repo sets it)
      "PGSTATEMENT_TIMEOUT_MS", "PG_POOL_MAX", "STANDARD_SQL_BINDINGS",
      // Workspace messaging AI fallback aliases (pg-workspace-messaging-ai.ts): Local config.ts already
      // supplies KERNEL_MODEL_BASE_URL and KERNEL_MODEL_ID, which take precedence over these fallbacks.
      "OLLAMA_CHAT_MODEL", "OLLAMA_HOST", "OPENAI_BASE_URL",
    ],
  },
  {
    status: "cloud-only",
    reason:
      "只对容器编排/托管数据服务有意义。本地没有 Redis、没有 RDS、没有 OSS、没有 unix socket 形态的沙箱，" +
      "也没有 Cloudflare/GitHub 这类外部服务账号——缺失不改变本地任何一条行为。",
    names: [
      "REDIS_HOST", "REDIS_PORT", "REDIS_USERNAME", "REDIS_PASSWORD", "REDIS_PREFIX",
      "REDIS_TLS", "REDIS_CONNECT_TIMEOUT_MS", "WORKSPACEX_DB",
      "PGSSLROOTCERT", "WORKSPACEX_RDS_TLS_EXCEPTION",
      "OSS_ACCESS_KEY_ID", "OSS_ACCESS_KEY_SECRET", "OSS_SECURITY_TOKEN",
      "WORKSPACEX_DEPLOY_PROFILE", "WORKSPACEX_DEPLOYMENT_MARKER", "DEV_APP_UPTIME_URL",
      "KERNEL_SKILL_SANDBOX_SOCKET",
      "CLOUDFLARE_API_BASE_URL", // Cloud Cloudflare API endpoint override; Local has no external service accounts
      "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_EMAIL_API_TOKEN",
      "CLOUDFLARE_TXN_EMAIL_API_TOKEN", "CLOUDFLARE_EMAIL_SENDING_DOMAIN",
      "CLOUDFLARE_EMAIL_PREVIEW", "CLOUDFLARE_EMAIL_PREVIEW_DISABLED",
      "MAIL_FROM", "MAIL_OUTBOX_WORKER_ENABLED",
      "GITHUB_ISSUE_TOKEN", "GITHUB_ISSUE_REPO_OWNER", "GITHUB_ISSUE_REPO_NAME",
      "GITHUB_ISSUE_ATTACHMENTS_BRANCH",
      // Managed encryption / scheduled GC / download signing for whiteboard object storage (merged later):
      // SSE/KMS only apply to OSS backend (Local uses fs); GC scheduler is multi-tenant cloud-only
      // (WHITEBOARD_GC_SCHEDULER=1); when download signing key is unset the API falls back to a disabled signer.
      "WORKSPACEX_BOARD_OBJECT_SSE", "WORKSPACEX_BOARD_OBJECT_KMS_KEY_ID",
      "WHITEBOARD_GC_SCHEDULER", "WHITEBOARD_GC_INTERVAL_MS", "WHITEBOARD_GC_TENANTS",
      "WORKSPACEX_BOARD_DOWNLOAD_SIGNING_KEY",
      // WeChat QR login OAuth credentials (cloud online login only; single-user Local desktop has no WeChat login)
      "WECHAT_APP_ID", "WECHAT_APP_SECRET",
      // DashScope cloud model fallback credentials for transcript synthesis (cloud-only; Local strips these via baseEnv and uses loopback KERNEL_MODEL_BASE_URL)
      "DASHSCOPE_API_KEY", "DASHSCOPE_BASE_URL", "DASHSCOPE_MODEL",
      // Extra reverse-proxy IPs trusted for X-Real-IP rate limiting (cloud ingress topologies only; Local trusts loopback by default)
      "TRUSTED_PROXY_IPS",
    ],
  },
  {
    status: "unavailable-locally",
    reason:
      "缺失 = 这条能力在本地版明确关闭（PROP §1.3 最后一行）。这些必须在用户看得见的地方如实标注" +
      "「本地版不可用 / 连接云端后可用」，不许静默失败——判据见 capabilities.ts。",
    names: [
      ...WEB_SEARCH_ENV_KEYS,
      "WORKSPACEX_BROWSER_MCP_ENDPOINT",       // browser tools
      "MCP_EXECUTOR_DB_USER", "MCP_EXECUTOR_DB_PASSWORD", // remote MCP credential execution
      "KERNEL_IMAGE_PROVIDER",                 // image generation (vendor parameters below)
      "KERNEL_BAILIAN_IMAGE_BASE_URL", "KERNEL_BAILIAN_IMAGE_MODEL_ID",
      "KERNEL_BAILIAN_IMAGE_POLL_INTERVAL_MS", "KERNEL_BAILIAN_IMAGE_TIMEOUT_MS",
      "KERNEL_OPENAI_API_KEY", "KERNEL_OPENAI_ORGANIZATION", "KERNEL_OPENAI_PROJECT",
      "KERNEL_OPENAI_IMAGE_BASE_URL", "KERNEL_OPENAI_IMAGE_MODEL_ID",
      "KERNEL_OPENAI_IMAGE_TIMEOUT_MS", "OPENAI_API_KEY",
      "KERNEL_IMAGE_MAX_BILLABLE_TOKENS",     // online image billing cap; do not invent a cap for a disabled local provider
      "KERNEL_VISION_BASE_URL", "KERNEL_VISION_MODEL_ID",  // DashScope native vision extraction API
      "KERNEL_VISION_TIMEOUT_MS", "KERNEL_VISION_MAX_IMAGE_BYTES",
      "KERNEL_VISION_MAX_INPUT_TOKENS",      // online vision input billing cap, also disabled locally
      "KERNEL_DEEP_RESEARCH_BASE_URL",         // standalone deep-research service, not bundled locally
      "KERNEL_DEEP_RESEARCH_POLL_INTERVAL_MS", "KERNEL_DEEP_RESEARCH_TIMEOUT_MS",
      // ⚠ Both streaming flags and the three meta-model vars (thread title / follow-up / feedback)
      //   are explicitly supplied by `config.ts` (#3749 B2.2 routes them to the small model), so
      //   none of them belong in this tier.
    ],
  },
  {
    status: "must-stay-unset",
    reason:
      "本地版的 API 以 NODE_ENV=development 运行（它从源码跑，不是产物）。凡是判据写成 " +
      "`NODE_ENV !== production` 的逃生口，在本地版就只差这一个变量——所以「不设」必须是" +
      "会被机械核对的事实，而不是一句约定。processes.ts 的 baseEnv 还会把它们从父进程里滤掉。",
    names: [
      "KERNEL_ALLOW_TEST_PRINCIPAL", "KERNEL_AGENT_CATALOG_SCHEMA",
      "WORKSPACEX_COUNTERPROOF_INGEST", "WORKSPACEX_COUNTERPROOF_SKILL_REVIEW",
      // Bypass actor store for Board public API isolated acceptance and loopback provider aliases:
      // CI/dev-only escape hatches that must not become backdoors in Local edition.
      "BOARD_AGENT_API_ACCEPTANCE", "WORKSPACEX_ISOLATION_ID", "KERNEL_LOOPBACK_PROVIDER_ALIASES",
    ],
  },
  {
    status: "must-stay-unset",
    reason:
      "KG 回忆消融只供显式隔离的验收进程使用：要求 KG_EVAL_FIXTURE=1 且数据库为 wsx_kg_。" +
      "本地用户服务不能继承父进程的验收开关；不设时沿用正常回忆策略。专用 seed runner 仍可显式传入。",
    names: ["KG_EVAL_FIXTURE", "KG_EVAL_RECALL_MODE"],
  },
  {
    status: "unavailable-locally",
    reason:
      "阿里云邮件推送（DirectMail）仅供云端事务邮件使用，本地版零出网且不配置外部发信凭据；" +
      "缺失时发信端口保持未配置状态，本地工作区免邮件验证码即可离线使用。",
    names: [
      "MAIL_PROVIDER",
      "ALIBABA_CLOUD_ACCESS_KEY_ID",
      "ALIBABA_CLOUD_ACCESS_KEY_SECRET",
      "ALIYUN_DM_ACCESS_KEY_ID",
      "ALIYUN_DM_ACCESS_KEY_SECRET",
      "ALIYUN_DM_ACCOUNT_NAME",
      "ALIYUN_DM_ADDRESS_TYPE",
      "ALIYUN_DM_API_BASE_URL",
      "ALIYUN_DM_FROM_ALIAS",
      "ALIYUN_DM_REGION_ID",
      "ALIYUN_DM_REPLY_TO_ADDRESS",
      "ALIYUN_DM_TAG_NAME",
    ],
  },
];

/** Lookup map of `name -> disposition`. Duplicate names are caught by `parityDuplicates`. */
export function parityIndex(groups: readonly ParityGroup[] = LOCAL_ENV_PARITY): ReadonlyMap<string, ParityStatus> {
  const out = new Map<string, ParityStatus>();
  for (const g of groups) for (const n of g.names) out.set(n, g.status);
  return out;
}

/** Names appearing in multiple groups — conflicting dispositions. */
export function parityDuplicates(groups: readonly ParityGroup[] = LOCAL_ENV_PARITY): readonly string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const g of groups) for (const n of g.names) (seen.has(n) ? dup : seen).add(n);
  return [...dup].sort();
}

/**
 * Scan a source tree for env var names actually read by code.
 *
 * ⚠ Matches both `env.X` and `env["X"]`, not just `process.env.X`: many functions in this repo
 *   accept `NodeJS.ProcessEnv` as a parameter (`emailVerificationSecret(env = process.env)`),
 *   and scanning only `process.env.` missed half of them in v1.
 * ⚠ Indirect reads like `process.env[SOME_CONST]` cannot be detected statically. That trade-off
 *   gives zero false positives, and missed names usually have a direct read at their definition.
 *   Documented here so future readers do not assume the scan is exhaustive.
 */
export function scanEnvNames(roots: readonly string[]): readonly string[] {
  const re = /\benv(?:\.([A-Z][A-Z0-9_]{2,})\b|\[\s*["'`]([A-Z][A-Z0-9_]{2,})["'`]\s*\])/g;
  const names = new Set<string>();
  for (const root of roots) {
    for (const file of walkTypeScript(root)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(re)) names.add(m[1] ?? m[2] ?? "");
    }
  }
  names.delete("");
  return [...names].sort();
}

function walkTypeScript(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules") continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walkTypeScript(p, out);
    else if (p.endsWith(".ts") && !p.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

export interface ParityReport {
  /** Read in source but neither supplied nor classified — gap from a newly added var; fails tests. */
  readonly unclassified: readonly string[];
  /** Classified here yet also supplied by `config.ts` — conflicting declaration; fails tests. */
  readonly classifiedButSupplied: readonly string[];
  /** Listed here but no longer read anywhere in source — stale entry; fails tests so the inventory shrinks with code. */
  readonly stale: readonly string[];
  /** Same name in multiple groups — fails tests. */
  readonly duplicated: readonly string[];
}

export function parityReport(input: {
  readonly scanned: readonly string[];
  readonly supplied: Iterable<string>;
  readonly groups?: readonly ParityGroup[];
}): ParityReport {
  const groups = input.groups ?? LOCAL_ENV_PARITY;
  const index = parityIndex(groups);
  const supplied = new Set(input.supplied);
  const scanned = new Set(input.scanned);
  return {
    unclassified: input.scanned.filter((n) => !supplied.has(n) && !index.has(n)),
    classifiedButSupplied: [...index.keys()].filter((n) => supplied.has(n)).sort(),
    stale: [...index.keys()].filter((n) => !scanned.has(n)).sort(),
    duplicated: parityDuplicates(groups),
  };
}
