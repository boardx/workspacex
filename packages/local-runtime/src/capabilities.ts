/**
 * Single source of truth for **which capabilities are unavailable in Local mode, why, and what
 * the user can do about it**.
 *
 * ## Why this must be consolidated into one file
 *
 * Previously this lived in at least four places: the table in PROP §1.3, "Known deviations" in
 * `docs/deployment/LOCAL-DESKTOP.md`, several `warnings.push(...)` calls in `up()`, and several
 * `findings.push(...)` calls in `doctor` — and the latter two used **string prefixes** to decide
 * whether a finding was fatal (`findings.every(f => f.startsWith("...") || ...)`). Four copies,
 * two of which coupled program behavior to UI copy: editing a sentence changed control flow.
 * This repo has already drifted five times from declaring the same fact in two places.
 *
 * More importantly, Local mode promises to **label missing capabilities honestly rather than
 * failing silently** (PROP §5, last item). Doing so requires a machine-readable inventory of
 * what is missing — prose cannot do that, nor can ad-hoc strings in `warnings.push`.
 *
 * ## Relationship with parity.ts
 *
 * `parity.ts` explains why an env var is absent locally, and its `unavailable-locally` tier means
 * "missing this = a capability is disabled". **Every variable in that tier must be claimed by a
 * capability here**, enforced mechanically by `test/capabilities.test.ts`. Adding a new
 * vendor-shaped config var forces the author either to acknowledge it does not affect Local mode
 * or to write a user-facing explanation here — there is no third path.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { paths, type LocalConfig } from "./config";
import { BILLING_PAYMENT_ENV_KEYS, LOCAL_ENV_PARITY, WEB_SEARCH_ENV_KEYS } from "./parity";

export type CapabilityState =
  /** No implementation exists on this machine (vendor-only, or not bundled in v1). */
  | "unavailable"
  /** Implemented, but weaker than cloud; must be labeled honestly rather than pretending parity. */
  | "degraded"
  /** Missing a locally installable component (model, runtime, add-on); works once installed. */
  | "needs-install";

export interface LocalCapability {
  readonly id: string;
  readonly label: string;
  readonly state: CapabilityState;
  /** Why it is in this state. One user-facing sentence without jargon. */
  readonly because: string;
  /** What the user can do. `needs-install` must give an exact command; others state plainly e.g. "available when connected to cloud". */
  readonly remedy: string;
  /**
   * Which `unavailable-locally` env vars from `parity.ts` this capability claims.
   * Empty array = absence is not represented by a missing env var (e.g. sandbox level, native sessions).
   */
  readonly envKeys: readonly string[];
}

/**
 * Deployment-independent baseline: regardless of what is installed on this machine, Local mode
 * does not have these.
 *
 * ⚠ Order is display order: capabilities users are most likely to hit first come first.
 */
export const LOCAL_CAPABILITY_BASELINE: readonly LocalCapability[] = [
  {
    id: "online-billing", label: "在线充值和订阅", state: "unavailable",
    because: "本地版不连接外部支付服务，本地模型使用无需在线充值。",
    remedy: "如需购买云端额度或订阅，请连接 WorkspaceX 云。",
    envKeys: BILLING_PAYMENT_ENV_KEYS,
  },
  {
    id: "web-search",
    label: "联网检索（web_search）",
    state: "unavailable",
    because: "检索要走公网服务，本地版承诺零出网。",
    remedy: "连接 WorkspaceX 云后可用。",
    envKeys: WEB_SEARCH_ENV_KEYS,
  },
  {
    id: "image-generation",
    label: "图片生成",
    state: "unavailable",
    because: "随包的本地模型不会画图；图片生成是供应商侧能力。",
    remedy: "连接 WorkspaceX 云后可用。",
    envKeys: [
      "KERNEL_IMAGE_PROVIDER",
      "KERNEL_BAILIAN_IMAGE_BASE_URL", "KERNEL_BAILIAN_IMAGE_MODEL_ID",
      "KERNEL_BAILIAN_IMAGE_POLL_INTERVAL_MS", "KERNEL_BAILIAN_IMAGE_TIMEOUT_MS",
      "KERNEL_OPENAI_API_KEY", "KERNEL_OPENAI_ORGANIZATION", "KERNEL_OPENAI_PROJECT",
      "KERNEL_OPENAI_IMAGE_BASE_URL", "KERNEL_OPENAI_IMAGE_MODEL_ID",
      "KERNEL_OPENAI_IMAGE_TIMEOUT_MS", "OPENAI_API_KEY",
      "KERNEL_IMAGE_MAX_BILLABLE_TOKENS",
    ],
  },
  {
    id: "browser-tools",
    label: "浏览器工具",
    state: "unavailable",
    because: "浏览器运行时是一个独立容器，本地版不随包。",
    remedy: "连接 WorkspaceX 云后可用。",
    envKeys: ["WORKSPACEX_BROWSER_MCP_ENDPOINT"],
  },
  {
    id: "remote-mcp",
    label: "远程 MCP 调用",
    state: "unavailable",
    because: "远程 MCP 既要出网，也要一个独立的凭据执行数据库角色。",
    remedy: "连接 WorkspaceX 云后可用。",
    envKeys: ["MCP_EXECUTOR_DB_USER", "MCP_EXECUTOR_DB_PASSWORD"],
  },
  {
    id: "vendor-vision-extract",
    label: "文档/图片的供应商视觉抽取",
    state: "unavailable",
    because: "这条通路调的是 DashScope 的原生接口，不是通用的 OpenAI 兼容端点。",
    remedy: "聊天里的看图能力仍然走本地模型；批量视觉抽取连接云端后可用。",
    envKeys: [
      "KERNEL_VISION_BASE_URL", "KERNEL_VISION_MODEL_ID",
      "KERNEL_VISION_TIMEOUT_MS", "KERNEL_VISION_MAX_IMAGE_BYTES",
      "KERNEL_VISION_MAX_INPUT_TOKENS",
    ],
  },
  {
    id: "deep-research-service",
    label: "深度研究（独立服务）",
    state: "unavailable",
    because: "它是一个独立部署的服务，本地版第一版不随包。",
    remedy: "连接 WorkspaceX 云后可用。",
    envKeys: [
      "KERNEL_DEEP_RESEARCH_BASE_URL",
      "KERNEL_DEEP_RESEARCH_POLL_INTERVAL_MS", "KERNEL_DEEP_RESEARCH_TIMEOUT_MS",
    ],
  },
  {
    id: "skill-sandbox-isolation",
    label: "Skill 沙箱隔离等级",
    state: "degraded",
    because: "本地沙箱是子进程（L0），不是云端那种 network=none 的只读容器。",
    remedy: "如实标注即可；不要在本地版运行不信任来源的 skill。",
    envKeys: [],
  },
  {
    id: "native-sessions",
    label: "原生会话运行时",
    state: "unavailable",
    because: "原生会话依赖 bubblewrap，只在 Linux 容器里成立。",
    remedy: "本地版走 legacy profile + TCP 沙箱，功能等价、隔离更弱。",
    envKeys: [],
  },
];

/** Actual state of a capability on **this machine, for this launch**. */
export interface CapabilityStatus extends LocalCapability {
  /** Whether this capability is actually available in the current launch. */
  readonly available: boolean;
}

export interface CapabilityProbe {
  /**
   * Whether the chat model is usable.
   *
   * ⚠ Both evidence strengths share this single field intentionally: after starting the stack,
   *   `up()` can report "the model actually replied" (a real call in `model-preflight.ts`),
   *   whereas `doctor` without a running stack can only report "the Ollama binary was found".
   *   Callers supply the strongest evidence they have; splitting into two fields would only force
   *   every reader to re-decide which one to trust.
   */
  readonly chatModel: boolean;
  /**
   * Whether tool calling / skill execution is available. Defaults to checking `.venv`;
   * bundled-Python deployments (desktop) pass the result of `resolveDeepAgentLaunch()` —
   * either runtime counts as available.
   */
  readonly toolsAndSkills?: boolean;
  /** Whether the live transcription model is present. Defaults to checking the data dir; bundled asr-models deployments pass their probe result. */
  readonly liveTranscription?: boolean;
}

/**
 * Baseline plus the three locally installable components (model / Python runtime / ASR model).
 *
 * ⚠ Those three installable items are **not** part of the baseline: baseline means "Local mode
 *   never has this", while these three mean "not yet installed on this machine". Mixing them in
 *   one table was why `doctor` previously needed string prefixes to tell fatal from non-fatal.
 */
export function localCapabilities(
  /**
   * Only needs two paths, so it deliberately **does not accept** `LocalConfig`.
   * ⚠ This is not pedantry: `resolveLocalConfig` creates `secrets.json` as a side effect, while
   *   `doctor` must be read-only — a self-check should not leave files in the user's data dir.
   */
  where: Pick<LocalConfig, "repoRoot" | "dataDir">,
  probe: CapabilityProbe,
): readonly CapabilityStatus[] {
  const installable: readonly CapabilityStatus[] = [
    {
      id: "chat-model",
      label: "聊天（本地模型）",
      state: "needs-install",
      because: "本机还没有能回话的模型（没装 Ollama，或模型没下全/装不进内存）。",
      remedy: "安装 Ollama 并确保模型下载完整，然后重启本应用；启动日志里有那次验证调用的原话。",
      envKeys: [],
      available: probe.chatModel,
    },
    {
      id: "tools-and-skills",
      label: "工具调用 / Skill 执行",
      state: "needs-install",
      because: "工具循环在 deep-agent-service 里，它需要 Python 运行时。",
      remedy: "运行 ./scripts/local-bundle/prepare-python.sh 后重启。",
      envKeys: [],
      available: probe.toolsAndSkills ?? existsSync(paths.deepAgentVenv(where)),
    },
    {
      id: "live-transcription",
      label: "实时转写（录音 / 访谈）",
      state: "needs-install",
      because: "本地转写模型还没下载。",
      remedy: "运行 ./scripts/local-bundle/fetch-asr-model.sh 后重启（约 300 MB，纯 CPU）。",
      envKeys: [],
      available: probe.liveTranscription ?? existsSync(join(paths.asrModelDir(where), "tokens.txt")),
    },
  ];
  return [
    ...installable,
    ...LOCAL_CAPABILITY_BASELINE.map((cap) => ({ ...cap, available: false })),
  ];
}

/**
 * Lines shown to the user: only lists **unavailable** capabilities, ordering actionable installs
 * ahead of capabilities that Local mode simply does not have.
 *
 * ⚠ Intentionally not merged into one sentence. The user's actions are completely different:
 *   install something, connect to cloud, or avoid running untrusted skills locally. Blending them
 *   into one paragraph causes users to act on none of them.
 */
export function capabilityNotices(statuses: readonly CapabilityStatus[]): readonly string[] {
  return statuses
    .filter((s) => !s.available)
    .map((s) => `${s.label}：${s.because} ${s.remedy}`);
}

/** Env vars in `parity.ts`'s `unavailable-locally` tier not claimed by any capability — fails tests. */
export function unclaimedUnavailableEnv(
  capabilities: readonly LocalCapability[] = LOCAL_CAPABILITY_BASELINE,
): readonly string[] {
  const claimed = new Set(capabilities.flatMap((c) => c.envKeys));
  const declared = LOCAL_ENV_PARITY
    .filter((g) => g.status === "unavailable-locally")
    .flatMap((g) => g.names);
  return declared.filter((n) => !claimed.has(n)).sort();
}

/** Env vars claimed here that `parity.ts` does not classify as `unavailable-locally` — also a mismatch. */
export function overclaimedEnv(
  capabilities: readonly LocalCapability[] = LOCAL_CAPABILITY_BASELINE,
): readonly string[] {
  const declared = new Set(
    LOCAL_ENV_PARITY.filter((g) => g.status === "unavailable-locally").flatMap((g) => g.names),
  );
  return capabilities.flatMap((c) => c.envKeys).filter((n) => !declared.has(n)).sort();
}
