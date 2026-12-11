/**
 * 本地形态 ↔ 云端形态的**配置平价清单**（PROP-LOCAL-WORKSPACE-001 §1.3 / §6 的
 * 「必需 env 单一清单」，此前一直没有落地）。
 *
 * ## 它回答的问题
 *
 * 「API 读的这个环境变量，本地版为什么没有？」——此前这个问题没有任何地方能回答。
 * `config.ts` 只说本地**设了什么**；没设的那九十多个里，哪些是"默认值本来就对"、
 * 哪些是"云端专属"、哪些是"某个能力在本地就是关的"、哪些是"设了就会削弱本地版的承诺"，
 * 全靠读代码的人自己推。于是每加一个 `KERNEL_*`，本地版就可能多一个**没人发现的缺口**
 * ——`SKILL_STARTER_PACK_ROOT` 就是这么漏掉的：未配置时 pack source 永远返回 NOT_FOUND，
 * 本地版的 starter pack 导入面整个是 404，而没有任何东西会因此变红。
 *
 * 所以这份清单不是文档，是**门控**：`test/parity.test.ts` 扫描 `apps/api/src` 的真实
 * `env.X` 读取点，任何一个既不在 `config.ts` 供给、也不在本清单里的名字，测试当场红。
 * 新增一个环境变量的人被迫回答「本地版怎么办」，而不是默认留个洞。
 *
 * ⚠ 本文件**不复述** `config.ts` 供给的那一份：`supplied` 是算出来的，不是写下来的。
 *   同一事实不得声明在两处（AGENTS.md）。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 一个未供给的环境变量，在本地形态里的处置。四类，闭集。
 *
 * ⚠ 没有「不知道」这一档，是故意的。分不清属于哪一档，说明还没判断过这条对本地版的
 *   影响——那正是这份清单存在的理由。
 */
export type ParityStatus =
  /** API 内建默认值对本地形态就是对的（超时、开关默认值、回退到 `KERNEL_MODEL_ID` 的模型 id…）。 */
  | "default-ok"
  /** 只在容器/云端编排里有意义；本地没有那个部件，缺失不改变任何行为。 */
  | "cloud-only"
  /** 缺失 = 某个能力在本地**明确关闭**。必须在用户可见处如实标注，不能静默失败。 */
  | "unavailable-locally"
  /** 本地设了就会削弱本地版的安全承诺；必须保持不设。 */
  | "must-stay-unset";

export interface ParityGroup {
  readonly status: ParityStatus;
  readonly reason: string;
  readonly names: readonly string[];
}

/**
 * 未由 `config.ts` 供给的环境变量，按处置分组。
 *
 * ⚠ 顺序无意义，分组才有意义；一个名字只能出现在一组里（测试钉住）。
 */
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
      "AGENT_STARTER_PACK_ROOT", // 仓库根本没有 agent starter pack 目录，云端同样未配；不是本地缺口
      // AG03：未配置时退回仓库相对路径 requirements/work-stack-v2/workflows/（本地/云端都存在
      // 同一份实体文档目录），默认值本来就对——不是本地缺口。
      "WORKFLOW_DEFINITIONS_ROOT",
      // main 上后合入、此前漏归档的变量（#4549 实时数字人 / KG S8 / 问卷 / workflow SSE）：
      // 数字人剩余音色/转录配置有内置默认；问卷模型回退 KERNEL_MODEL_ID；其余是带默认值的
      // 间隔/开关/SLO 阈值——默认值就是本地要的答案。
      "KERNEL_OMNI_REALTIME_VOICE", "KERNEL_OMNI_REALTIME_VOICE_MAP", "KERNEL_OMNI_REALTIME_TRANSCRIPTION_MODEL",
      "KERNEL_SURVEY_MODEL_ID",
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
      // 知识抽取模型（2026-09-24 加入 API）：不设时回落 KERNEL_DEFAULT_AGENT_MODEL_ID →
      // KERNEL_MODEL_ID，本地版把前者设成本地聊天模型，所以抽取就用本地模型——正确，且不出网。
      "KERNEL_KG_EXTRACTION_MODEL_ID",
      // 白板分页游标的签名密钥（2026-09-26 加入 API）：不设时用 HMAC 从 MODEL_CREDENTIAL_KEY
      // 派生一把用途隔离的密钥，而本地版每次安装都自己生成 MODEL_CREDENTIAL_KEY。
      // **不设才是对的**：再设一把等于多一份要保管、会漂移的密钥，安全性不增反降。
      "WHITEBOARD_CURSOR_SECRET",
      "KERNEL_DEEP_AGENT_POLL_INTERVAL_MS",
      "KERNEL_DESIGN_CHAT_TIMEOUT_MS", "KERNEL_KEEP_LOGS",
      // 默认走完整 HTML 页面；仅显式 0 回到组件树，本地无需重复配置默认值。
      "DESIGN_HTML_PAGES",
      "KERNEL_MODEL_TIMEOUT_MS",
      "KERNEL_STANDARD_SCHEDULER", // 云端同样不开（仓库里没有任何部署设它）
      "PGSTATEMENT_TIMEOUT_MS", "STANDARD_SQL_BINDINGS",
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
      "CLOUDFLARE_API_BASE_URL", // 云端 Cloudflare API 端点覆盖，本地无外部服务账号
      "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_EMAIL_API_TOKEN",
      "CLOUDFLARE_TXN_EMAIL_API_TOKEN", "CLOUDFLARE_EMAIL_SENDING_DOMAIN",
      "CLOUDFLARE_EMAIL_PREVIEW", "CLOUDFLARE_EMAIL_PREVIEW_DISABLED",
      "MAIL_FROM", "MAIL_OUTBOX_WORKER_ENABLED",
      "GITHUB_ISSUE_TOKEN", "GITHUB_ISSUE_REPO_OWNER", "GITHUB_ISSUE_REPO_NAME",
      "GITHUB_ISSUE_ATTACHMENTS_BRANCH",
      // 白板对象存储的托管加密 / 定时 GC / 下载授权（main 上后合入）：SSE/KMS 只在 OSS 后端读取，
      // 本地是 fs 后端（host-managed）；GC 调度只在云端多租户里开（WHITEBOARD_GC_SCHEDULER=1）；
      // 下载授权签名密钥未设时 API 退回 Disabled signer（不签发、不放行），本地不额外造一把密钥。
      "WORKSPACEX_BOARD_OBJECT_SSE", "WORKSPACEX_BOARD_OBJECT_KMS_KEY_ID",
      "WHITEBOARD_GC_SCHEDULER", "WHITEBOARD_GC_INTERVAL_MS", "WHITEBOARD_GC_TENANTS",
      "WORKSPACEX_BOARD_DOWNLOAD_SIGNING_KEY",
      // 微信扫码登录 OAuth 凭据（仅云端线上登录使用，本地桌面单人模式无微信扫码登录）
      "WECHAT_APP_ID", "WECHAT_APP_SECRET",
    ],
  },
  {
    status: "unavailable-locally",
    reason:
      "缺失 = 这条能力在本地版明确关闭（PROP §1.3 最后一行）。这些必须在用户看得见的地方如实标注" +
      "「本地版不可用 / 连接云端后可用」，不许静默失败——判据见 capabilities.ts。",
    names: [
      "KERNEL_GUIDED_SEARCH_URL",              // web_search
      "WORKSPACEX_BROWSER_MCP_ENDPOINT",       // 浏览器工具
      "MCP_EXECUTOR_DB_USER", "MCP_EXECUTOR_DB_PASSWORD", // 远程 MCP 凭据执行
      "KERNEL_IMAGE_PROVIDER",                 // 图片生成（下面四个是它的供应商侧参数）
      "KERNEL_BAILIAN_IMAGE_BASE_URL", "KERNEL_BAILIAN_IMAGE_MODEL_ID",
      "KERNEL_BAILIAN_IMAGE_POLL_INTERVAL_MS", "KERNEL_BAILIAN_IMAGE_TIMEOUT_MS",
      "KERNEL_OPENAI_API_KEY", "KERNEL_OPENAI_ORGANIZATION", "KERNEL_OPENAI_PROJECT",
      "KERNEL_OPENAI_IMAGE_BASE_URL", "KERNEL_OPENAI_IMAGE_MODEL_ID",
      "KERNEL_OPENAI_IMAGE_TIMEOUT_MS", "OPENAI_API_KEY",
      "KERNEL_IMAGE_MAX_BILLABLE_TOKENS",     // 在线图片计费上限；不为本地关闭的 provider 虚造上限
      "KERNEL_VISION_BASE_URL", "KERNEL_VISION_MODEL_ID",  // DashScope 原生视觉抽取接口
      "KERNEL_VISION_TIMEOUT_MS", "KERNEL_VISION_MAX_IMAGE_BYTES",
      "KERNEL_VISION_MAX_INPUT_TOKENS",      // 在线视觉输入计费上限，同属本地未启用的 provider
      "KERNEL_DEEP_RESEARCH_BASE_URL",         // 独立 deep-research 服务，本地不随包
      "KERNEL_DEEP_RESEARCH_POLL_INTERVAL_MS", "KERNEL_DEEP_RESEARCH_TIMEOUT_MS",
      // ⚠ 流式的两个开关、以及会话命名/追问建议/反馈结构化那三个 meta 模型，都已由
      //   config.ts 显式供给（#3749 B2.2 把它们放到小模型上），所以都不在这一档。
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
      // Board 公共 API 隔离验收通道的旁路 actor 仓库，以及回环 provider 别名：都是 CI/开发专用逃生口，
      // 本地版设了就等于给真实用户留了测试后门。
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
];

/** `名字 → 处置`，查表用。重复名字在构造时就会被 `parityDuplicates` 抓到。 */
export function parityIndex(groups: readonly ParityGroup[] = LOCAL_ENV_PARITY): ReadonlyMap<string, ParityStatus> {
  const out = new Map<string, ParityStatus>();
  for (const g of groups) for (const n of g.names) out.set(n, g.status);
  return out;
}

/** 同一个名字出现在多组里 —— 说明有人对它的处置有两种判断。 */
export function parityDuplicates(groups: readonly ParityGroup[] = LOCAL_ENV_PARITY): readonly string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const g of groups) for (const n of g.names) (seen.has(n) ? dup : seen).add(n);
  return [...dup].sort();
}

/**
 * 扫出一棵源码树里真实读到的环境变量名。
 *
 * ⚠ 匹配 `env.X` 与 `env["X"]` 两种形态，而不只是 `process.env.X`：本仓大量函数把
 *   `NodeJS.ProcessEnv` 当参数传（`emailVerificationSecret(env = process.env)`），
 *   只扫 `process.env.` 会漏掉一半——第一版就是这么漏的。
 * ⚠ `process.env[SOME_CONST]` 这种间接读取扫不出来。它换来的是零误报；被它漏掉的名字，
 *   其定义处通常也有一次直接读取。这条限制写在这里，免得后来人以为扫描是完备的。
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
  /** 源码里读到、但既没供给也没归类 —— 新增变量时的缺口，测试红。 */
  readonly unclassified: readonly string[];
  /** 清单里归了类、但 `config.ts` 其实供给了 —— 两处打架，测试红。 */
  readonly classifiedButSupplied: readonly string[];
  /** 清单里有、源码里再也读不到 —— 陈旧条目，测试红（清单必须跟着代码缩）。 */
  readonly stale: readonly string[];
  /** 同一名字多组 —— 测试红。 */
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
