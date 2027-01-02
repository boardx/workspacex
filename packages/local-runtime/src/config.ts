/**
 * Everything the local build needs to know, derived from TWO inputs: where the repo/bundle
 * is, and where the user's data lives. Every env var handed to a child process is produced
 * here and nowhere else -- the desktop shell, the CLI and the tests all read this one file,
 * so "what does the API need to boot locally" has a single answer (AGENTS.md: never declare
 * the same fact in two places).
 *
 * The variable NAMES are the ones the services already read today (see
 * `apps/api/src/infrastructure/**`, `apps/deep-agent-service/src/**`); this file adds no
 * new configuration surface to any service. It only fills the existing one in for the
 * single-machine shape.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, platform } from "node:os";
import { join, resolve } from "node:path";

export interface LocalPorts {
  readonly postgres: number;
  readonly api: number;
  readonly web: number;
  readonly sandbox: number;
  readonly deepAgent: number;
  readonly ollama: number;
  readonly asr: number;
}

export const DEFAULT_PORTS: LocalPorts = {
  postgres: 55432,
  api: 3200,
  web: 3100,
  sandbox: 3310,
  deepAgent: 2024,
  ollama: 11434,
  asr: 3320,
};

/** sherpa-onnx streaming Zipformer, bilingual zh+en (scripts/local-bundle/fetch-asr-model.sh). */
export const DEFAULT_ASR_MODEL = "sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20";

/** Ollama tag. Carries tools / vision / thinking; ~2.5-3 GB at Q4_K_M. */
export const DEFAULT_CHAT_MODEL = "qwen3.5:4b";
/** Bigger sibling picked automatically when the machine can carry it (#3749 B2.3). */
export const UPGRADED_CHAT_MODEL = "qwen3.5:9b";
export const CHAT_MODEL_UPGRADE_MIN_MEMORY_GB = 16;
/** Meta tasks (thread title, follow-up suggestions, feedback structuring) run on this (#3749 B2.2). */
export const DEFAULT_META_MODEL = "qwen3.5:2b";
// NOTE: not bundled for Mac. On 16 GB it swaps in and out with the chat model (2 s each way,
// measured), so `preferredMetaModel` only reaches for it at ≥24 GB; a machine that wants it
// pulls it once. `fetch-models.sh MODELS=…` decides what ships.
/** Below this the 2B and the chat model cannot both stay resident: every swap costs ~2 s (16 GB Mac, 2026-09-20). */
export const META_MODEL_MIN_MEMORY_GB = 24;

/**
 * The small model only pays off when it stays loaded next to the chat model. Measured on a
 * 16 GB Mac: follow-up on the 2B 3.3 s + a 2 s swap each way, on the already-loaded 4B 3.9-4.3 s
 * with no swap -- so under 24 GB the meta tasks run on the chat model.
 */
export function preferredMetaModel(input: { readonly configured: string; readonly chatModel: string; readonly memoryGb: number; readonly present: readonly string[] }): string {
  if (input.configured === input.chatModel) return input.chatModel;
  if (input.memoryGb < META_MODEL_MIN_MEMORY_GB) return input.chatModel;
  return input.present.includes(input.configured) ? input.configured : input.chatModel;
}

/**
 * Which chat model to serve.
 *
 * Two independent preferences, applied in this order:
 *
 * 1. **Size**: the default 4B becomes the 9B when the machine has ≥16 GB and the 9B is
 *    already in the store (never downloaded on the user's behalf; `fetch-models.sh MODELS=…`
 *    decides what ships).
 * 2. **Runner**: on Apple Silicon an `-mlx` build of the chosen model, when present, replaces
 *    it. Measured 2026-09-22 on the same prompt, same machine, warm: first token 3 984 →
 *    2 106 ms, generation unchanged at ~30 tok/s. Prefill dominates every local request, so
 *    this is a real cut, and it costs nothing at generation time.
 */
export function preferredChatModel(input: {
  readonly configured: string;
  readonly memoryGb: number;
  readonly present: readonly string[];
  readonly appleSilicon?: boolean;
  readonly preferredInstalled?: string;
}): string {
  if (input.preferredInstalled && input.present.includes(input.preferredInstalled)) return input.preferredInstalled;
  let chosen = input.configured;
  if (chosen === DEFAULT_CHAT_MODEL && input.memoryGb >= CHAT_MODEL_UPGRADE_MIN_MEMORY_GB && input.present.includes(UPGRADED_CHAT_MODEL)) {
    chosen = UPGRADED_CHAT_MODEL;
  }
  const appleSilicon = input.appleSilicon ?? (platform() === "darwin" && arch() === "arm64");
  if (appleSilicon && !chosen.endsWith(MLX_SUFFIX)) {
    const mlx = `${chosen}${MLX_SUFFIX}`;
    if (input.present.includes(mlx)) return mlx;
  }
  return chosen;
}

/** Ollama tag suffix for the MLX runner build (Apple Silicon only). */
export const MLX_SUFFIX = "-mlx";
/** Ollama embedding model used by the deep-agent retrieval endpoints (`/v1/embeddings`). */
export const DEFAULT_EMBEDDING_MODEL = "qwen3-embedding:0.6b";
/** Verified output dimensions of `qwen3-embedding:0.6b` on Ollama (`<= 2000` pgvector HNSW limit). */
export const DEFAULT_EMBEDDING_DIMS = 1024;
/** Local vector recall deadline (ms) allowing cold/warm Ollama embedding + HNSW query without dropping to text-only. */
export const LOCAL_KG_VECTOR_RECALL_TIMEOUT_MS = 3000;

export const LOCAL_ADMIN_EMAIL = "me@local.workspacex";
export const LOCAL_ADMIN_NAME = "本地用户";
export const LOCAL_ORG_NAME = "我的本地工作区";

/** Database roles as the API's `pg-config.ts` names them (defaults there, repeated here on purpose only as the PGlite open-as username). */
export const DB_OWNER_ROLE = "postgres";
export const DB_APP_ROLE = "app_rw";
export const DB_NAME = "workspacex";

export interface LocalSecrets {
  readonly modelCredentialKey: string;
  readonly emailVerificationSecret: string;
  readonly deepAgentInternalKey: string;
  readonly adminPassword: string;
}

export type LocalProfile = "default" | "aidt";

export interface LocalConfig {
  /** Teaching features are opt-in; ordinary Local stays on the default profile. */
  readonly profile: LocalProfile;
  /** Monorepo root (dev) or unpacked bundle root (desktop). Must contain apps/api etc. */
  readonly repoRoot: string;
  /** Per-user writable data dir: database, objects, sessions, models, logs. */
  readonly dataDir: string;
  readonly ports: LocalPorts;
  readonly chatModel: string;
  readonly metaModel: string;
  readonly embeddingModel: string;
  readonly secrets: LocalSecrets;
}

export interface ResolveOptions {
  readonly profile?: LocalProfile;
  readonly repoRoot: string;
  readonly dataDir: string;
  readonly ports?: Partial<LocalPorts>;
  readonly chatModel?: string;
  readonly metaModel?: string;
  readonly embeddingModel?: string;
}

function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/**
 * Secrets are generated once per data dir and kept in `secrets.json` (0600). Rotating
 * `modelCredentialKey` would make every stored model credential unreadable, which is why
 * the file is read-before-write and never regenerated when present.
 */
export function loadOrCreateSecrets(dataDir: string): LocalSecrets {
  const path = join(dataDir, "secrets.json");
  if (existsSync(path)) {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<LocalSecrets>;
    const missing = (["modelCredentialKey", "emailVerificationSecret", "deepAgentInternalKey", "adminPassword"] as const)
      .filter((k) => typeof parsed[k] !== "string" || parsed[k] === "");
    if (missing.length > 0) throw new Error(`secrets.json at ${path} is missing ${missing.join(", ")}`);
    return parsed as LocalSecrets;
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const secrets: LocalSecrets = {
    modelCredentialKey: randomSecret(),
    emailVerificationSecret: randomSecret(48),
    deepAgentInternalKey: randomSecret(),
    // Human-typeable: the user logs in with this once, then the desktop shell remembers the session.
    adminPassword: randomSecret(12),
  };
  writeFileSync(path, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  return secrets;
}

export function resolveLocalConfig(opts: ResolveOptions): LocalConfig {
  const profile = opts.profile ?? "default";
  if (profile !== "default" && profile !== "aidt") throw new Error("unknown Local profile");
  for (const rel of ["apps/api/package.json", "apps/web/package.json", "apps/skill-sandbox/package.json"]) {
    if (!existsSync(join(opts.repoRoot, rel))) throw new Error(`repoRoot ${opts.repoRoot} lacks ${rel}`);
  }
  return {
    profile,
    repoRoot: opts.repoRoot,
    dataDir: opts.dataDir,
    ports: { ...DEFAULT_PORTS, ...(opts.ports ?? {}) },
    chatModel: opts.chatModel ?? DEFAULT_CHAT_MODEL,
    metaModel: opts.metaModel ?? DEFAULT_META_MODEL,
    embeddingModel: opts.embeddingModel ?? DEFAULT_EMBEDDING_MODEL,
    secrets: loadOrCreateSecrets(opts.dataDir),
  };
}

type Env = Record<string, string>;

/** Both sides come from the same explicit profile. Zeroes also override inherited
 * ENABLE_* host values, so an ordinary Local launch cannot silently install AIDT. */
function aidtModuleEnv(c: Pick<LocalConfig, "profile">): { api: Env; web: Env } {
  const enabled = c.profile === "aidt" ? "1" : "0";
  return {
    api: { ENABLE_AIDT_MODULE: enabled, ENABLE_PROJECT_MEMBER_CHAT: enabled },
    web: { NEXT_PUBLIC_ENABLE_AIDT: enabled, NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT: enabled },
  };
}

type PathsOf = Pick<LocalConfig, "repoRoot" | "dataDir">;

export const paths = {
  pgData: (c: PathsOf) => join(c.dataDir, "pgdata"),
  objects: (c: PathsOf) => join(c.dataDir, "objects"),
  sessions: (c: PathsOf) => join(c.dataDir, "sessions.json"),
  models: (c: PathsOf) => join(c.dataDir, "models"),
  logs: (c: PathsOf) => join(c.dataDir, "logs"),
  creditReceipts: (c: PathsOf) => resolve(c.dataDir, "credit-receipts"),
  usageSpool: (c: PathsOf) => resolve(c.dataDir, "usage-spool"),
  sandboxIn: (c: PathsOf) => join(c.dataDir, "sandbox", "in"),
  sandboxOut: (c: PathsOf) => join(c.dataDir, "sandbox", "out"),
  seedState: (c: PathsOf) => join(c.dataDir, "seed-state.json"),
  deepAgentVenv: (c: PathsOf) => join(c.repoRoot, "apps", "deep-agent-service", ".venv"),
  asrModelDir: (c: PathsOf) => join(c.dataDir, "asr-models", DEFAULT_ASR_MODEL),
  /** The signed skill starter packs shipped in the repo/bundle (`skills/starter-packs/<pack>/<version>.json`). */
  skillStarterPacks: (c: PathsOf) => join(c.repoRoot, "skills", "starter-packs"),
};

/** Only handed to the API when the model is on disk; otherwise ASR stays "not configured". */
export function asrEnv(c: LocalConfig): Env {
  return {
    KERNEL_ASR_PROVIDER: "local-gateway",
    KERNEL_ASR_BASE_URL: `ws://127.0.0.1:${c.ports.asr}`,
    KERNEL_ASR_API_KEY: "local",
    KERNEL_ASR_MODEL: DEFAULT_ASR_MODEL,
  };
}

/**
 * Where the streaming ASR model lives: the data dir (fetch-asr-model.sh) wins, else the copy
 * shipped in the bundle (scripts/local-bundle/bundle-asr-model.sh, human decision 2026-09-17:
 * the ASR model goes into the DMG too). The gateway only reads it, so the bundle copy is used
 * in place -- nothing to import.
 */
export function resolveAsrModelDir(c: LocalConfig, bundleAsrModelsDir?: string): string | null {
  const candidates = [paths.asrModelDir(c), ...(bundleAsrModelsDir ? [join(bundleAsrModelsDir, DEFAULT_ASR_MODEL)] : [])];
  for (const dir of candidates) if (existsSync(join(dir, "tokens.txt"))) return dir;
  return null;
}

export function asrGatewayEnv(c: LocalConfig, modelDir: string = paths.asrModelDir(c)): Env {
  return {
    LOCAL_ASR_HOST: "127.0.0.1",
    LOCAL_ASR_PORT: String(c.ports.asr),
    LOCAL_ASR_ENGINE: "sherpa",
    LOCAL_ASR_MODEL_DIR: modelDir,
  };
}

/** Shared by every Node-side process that touches the database (API + seed scripts). */
export function databaseEnv(c: LocalConfig): Env {
  return {
    PGHOST: "127.0.0.1",
    PGPORT: String(c.ports.postgres),
    PGDATABASE: DB_NAME,
    // pglite-socket ignores login user/password (see PROP §3.2 spike notes); these only
    // need to satisfy `pg-config.ts`'s non-empty checks and keep the defaults honest.
    APP_DB_USER: DB_APP_ROLE,
    APP_DB_PASSWORD: "local",
    MIGRATION_DB_USER: DB_OWNER_ROLE,
    MIGRATION_DB_PASSWORD: "local",
    DIAG_DB_USER: DB_APP_ROLE,
    DIAG_DB_PASSWORD: "local",
    PGSSLMODE: "disable",
  };
}

export function modelEnv(c: LocalConfig): Env {
  const base = `http://127.0.0.1:${c.ports.ollama}`;
  return {
    KERNEL_MODEL_PROVIDER: "ollama",
    KERNEL_MODEL_BASE_URL: `${base}/v1`,
    KERNEL_MODEL_API_KEY: "ollama-local",
    KERNEL_MODEL_ID: c.chatModel,
    KERNEL_DEEP_AGENT_MODEL_ID: c.chatModel,
    // The local 8K context leaves room for prompts and tools while bounding each model request.
    KERNEL_MODEL_MAX_OUTPUT_TOKENS: "1536",
    KERNEL_DEFAULT_AGENT_MODEL_ID: c.chatModel,
    KERNEL_MODEL_VISION_IDS: c.chatModel,
    // A 4B model with thinking on is several times slower; the API already knows how to
    // send `enable_thinking:false` for ids in this list.
    KERNEL_MODEL_THINKING_DISABLE_IDS: `${c.chatModel},${c.metaModel}`,
    // Ollama >= 0.34: `reasoning_effort: "none"` on /v1 switches Qwen3.5 thinking off
    // (the bailian `enable_thinking` field is not sent to Ollama). Measured: one-liner 12 s -> 1.2 s.
    KERNEL_MODEL_REASONING_EFFORT: "none",
    // Stream tokens from the provider (#3749 B1.6): first characters reach the UI while the
    // model is still writing; total time is unchanged.
    KERNEL_MODEL_STREAM_ENABLED: "1",
    KERNEL_DEEP_AGENT_STREAM_ENABLED: "1",
    // Only the canvas templates the message names go into the system prompt (#3749 B1.2).
    KERNEL_CANVAS_GUIDANCE_MODE: "matched",
    // single-session PGlite: a connect legitimately queues behind a long COMMIT (12 s measured in the
    // eval lane); the cloud default 5 s turned that into HTTP 500 on a status poll (#3749)
    PGCONNECT_TIMEOUT_MS: "30000",
    // JSON sites (follow-up suggestions / feedback structuring / research outline) decode against a schema (#3749 B1.4).
    KERNEL_MODEL_JSON_SCHEMA: "1",
    // meta tasks on the small model (#3749 B2.2); thinking off applies to it too
    KERNEL_THREAD_TITLE_MODEL_ENABLED: "1",
    KERNEL_THREAD_TITLE_MODEL_ID: c.metaModel,
    KERNEL_FOLLOWUP_SUGGESTIONS_MODEL_ID: c.metaModel,
    KERNEL_FEEDBACK_STRUCTURE_MODEL_ID: c.metaModel,
    // skill catalog: only the skills relevant to the message (#3749 B3)
    KERNEL_SKILL_CATALOG_MODE: "matched",
    KERNEL_SKILL_CATALOG_MAX: "8",
    // rerank with the embedding model instead of a chat-model call per retrieval (#3749 B2.1)
    KERNEL_RERANK_MODE: "embedding",
    // Guided Research directions/outline call the contract-pinned cloud id otherwise (#3749 B1.5).
    KERNEL_GUIDED_RESEARCH_MODEL_ID: c.chatModel,
    KERNEL_MODEL_BAILIAN_EXTENSIONS: "0",
    KERNEL_EMBEDDING_MODEL_ID: c.embeddingModel,
    KERNEL_EMBEDDING_MODEL_VERSION: "local-1",
    KERNEL_EMBEDDING_DIMS: String(DEFAULT_EMBEDDING_DIMS),
    KG_VECTOR_RECALL_TIMEOUT_MS: String(LOCAL_KG_VECTOR_RECALL_TIMEOUT_MS),
    KERNEL_RERANK_MODEL_ID: c.chatModel,
    KERNEL_RERANK_MODEL_VERSION: "local-1",
    // personal-local organizations (F16) probe this native Ollama endpoint; must be loopback.
    LOCAL_RUNTIME_ENDPOINT: base,
    LOCAL_RUNTIME_MODEL_ID: c.chatModel,
  };
}

export function apiEnv(c: LocalConfig, opts?: { readonly deepAgentAvailable?: boolean }): Env {
  return {
    ...aidtModuleEnv(c).api,
    ...databaseEnv(c),
    ...modelEnv(c),
    PORT: String(c.ports.api),
    KERNEL_LISTEN_HOST: "127.0.0.1",
    /**
     * 2026-09-22 — Edition marker. The **sole** declaration lives in `@repo/contracts/deployment`
     * (`DEPLOYMENT_EDITION_ENV` / `parseDeploymentEdition`); here we simply tell the backend that
     * this deployment is running locally. The backend uses it to select failure discipline and
     * capability differences, and the frontend uses it to switch the full-screen appearance.
     * Deployments without this variable default to `cloud` with byte-identical behavior.
     *
     * ⚠ Written as a **literal** instead of importing the contract constant: this package
     * deliberately avoids depending on `@repo/contracts` (it must run standalone inside the
     * desktop bundle to orchestrate startup; see this package's `package.json`). Parity between
     * this literal and the contract is enforced mechanically by `test/deployment-edition-env.test.ts`
     * rather than relying on humans to update two places.
     */
    WORKSPACEX_EDITION: "local",
    WORKSPACEX_CREDIT_RECEIPT_DIR: paths.creditReceipts(c),
    // the platform catalog is seeded in the owner phase (seeds.ts); the API-side self-heal
    // would only hit RLS as app_rw and print 42501/23503 stacks on every boot
    KERNEL_PLATFORM_SKILL_SELFHEAL: "off",
    NODE_ENV: "development",
    // A local 4B model with skill calls needs well over the cloud default of 5 min per run
    // (three-lenses canvas hit the 300 s deadline on a Mac, 2026-09-17).
    KERNEL_DEEP_AGENT_TIMEOUT_MS: "900000",
    // The API loads <repo>/.env.local in development; a developer's cloud settings there
    // (native-session socket, Bailian keys) would silently override the local shape.
    KERNEL_SKIP_LOCAL_ENV_FILE: "1",
    // Native (bubblewrap) sessions are Linux-only; local runs use the legacy profile with
    // the TCP sandbox. Pinned to empty so nothing inherited can re-enable them.
    NATIVE_SESSION_SOCKET: "",
    NATIVE_SESSION_BINDING_KEY: "",
    KERNEL_NATIVE_RUNTIME: "0",
    KERNEL_QUIET: "0",
    // ⚠ Both flags default to **off** in the API because new model-calling behaviors are opted in
    //   per deployment (rollout discipline; see `completeStream is OFF by default` in
    //   configured-model-provider.ts). That makes sense for cloud, but not for Local mode: on a
    //   5–10 tok/s 4B model, disabling streaming makes the user stare at a blank screen for a
    //   minute before seeing the first character. The cost of the same default differs by an order
    //   of magnitude across deployment shapes, so Local mode explicitly enables both — which is
    //   exactly what "explicitly enable per deployment" means.
    KERNEL_MODEL_STREAM_ENABLED: "1",
    KERNEL_DEEP_AGENT_STREAM_ENABLED: "1",
    APP_PUBLIC_URL: `http://127.0.0.1:${c.ports.web}`,
    KERNEL_CORS_ORIGINS: webOrigins(c).join(","),
    // no Redis on this machine (issue #3716)
    KERNEL_SESSION_STORE: "file",
    KERNEL_SESSION_STORE_FILE: paths.sessions(c),
    // object store: local filesystem is the API's default backend; only the root is set
    WORKSPACEX_OBJECT_STORE: "fs",
    WORKSPACEX_OBJECT_ROOT: paths.objects(c),
    MODEL_CREDENTIAL_KEY: c.secrets.modelCredentialKey,
    EMAIL_VERIFICATION_SECRET: c.secrets.emailVerificationSecret,
    PLATFORM_SUPERUSER_EMAILS: LOCAL_ADMIN_EMAIL,
    // skill sandbox: TCP loopback child process (L0 isolation, see PROP §3.5)
    // Without a root the pack source returns NOT_FOUND for every pack and never falls back
    // (`FileSkillStarterPackSource`, domain I-10), so an unset root does not degrade the
    // import surface -- it removes it. The cloud deployer sets this; the local build is its
    // own deployer, and the packs ship inside the very bundle this points into.
    SKILL_STARTER_PACK_ROOT: paths.skillStarterPacks(c),
    // The isolated download origin is a security boundary, not a deployment detail
    // (`isolated-download-url-builder.ts`): uploaded HTML/SVG must not execute on the origin
    // that owns the session. `*.localhost` resolves to 127.0.0.1 in every current browser, so
    // a distinct HOST on the API's own port keeps that property with nothing to install. It is
    // set rather than left to the default because the default hard-codes port 3200 and would
    // point at nothing as soon as `--ports api=` moves the API.
    WORKSPACEX_DOWNLOAD_ORIGIN: `http://downloads.localhost:${c.ports.api}`,
    KERNEL_SKILL_SANDBOX_BASE_URL: `http://127.0.0.1:${c.ports.sandbox}`,
    SKILL_SANDBOX_INPUT_DIR: paths.sandboxIn(c),
    SKILL_SANDBOX_OUT_DIR: paths.sandboxOut(c),
    // deep agent (tool loop lives there); empty when Python runtime is absent so API routes
    // ordinary local chat directly to Ollama instead of failing against a closed port.
    KERNEL_DEEP_AGENT_BASE_URL: opts?.deepAgentAvailable === false ? "" : `http://127.0.0.1:${c.ports.deepAgent}`,
    KERNEL_SUBTASK_CALLBACK_BASE_URL: `http://127.0.0.1:${c.ports.api}`,
    DEEP_AGENT_SERVICE_INTERNAL_KEY: c.secrets.deepAgentInternalKey,
    // capabilities that are vendor-shaped and unavailable offline stay UNSET on purpose:
    // KERNEL_IMAGE_PROVIDER, KERNEL_GUIDED_SEARCH_URL, WORKSPACEX_BROWSER_MCP_ENDPOINT.
    // ASR is the exception: `asrEnv()` is merged in by `up` when the local model is present.
  };
}

/** Flat, real module tree for skill scripts (scripts/local-bundle/prepare-sandbox-modules.sh); null when not prepared. */
export function sandboxModulesDir(c: LocalConfig): string | null {
  const dir = join(c.repoRoot, "apps", "skill-sandbox", "preinstalled", "node_modules");
  return existsSync(join(dir, "pptxgenjs")) ? dir : null;
}

export function sandboxEnv(c: LocalConfig): Env {
  const modules = sandboxModulesDir(c);
  return {
    SKILL_SANDBOX_HOST: "127.0.0.1",
    SKILL_SANDBOX_PORT: String(c.ports.sandbox),
    SKILL_SANDBOX_INPUT_DIR: paths.sandboxIn(c),
    SKILL_SANDBOX_OUT_DIR: paths.sandboxOut(c),
    // Without this every require('pptxgenjs') inside a skill script is MODULE_NOT_FOUND
    // (the sandbox runs scripts in a tmp dir, not in the workspace). See the header of
    // scripts/local-bundle/prepare-sandbox-modules.sh.
    ...(modules ? { SKILL_SANDBOX_MODULES_DIR: modules } : {}),
  };
}

export function deepAgentEnv(c: LocalConfig): Env {
  const uri = `postgresql://${DB_APP_ROLE}:local@127.0.0.1:${c.ports.postgres}/${DB_NAME}`;
  return {
    ...modelEnv(c),
    DATABASE_URI: uri,
    DEEP_AGENT_CHECKPOINT_DB: uri,
    // single-session backend: a connect can legitimately queue behind a busy neighbour
    DEEP_AGENT_PG_CONNECT_TIMEOUT_SECONDS: "30",
    DEEP_AGENT_PG_CONNECT_RETRIES: "2",
    // single-user desktop + 4B model: no confirm/params/option interrupts, produce directly
    DEEP_AGENT_HITL_CLARIFICATION: "off",
    /**
     * #3749 R1: Tool schemas are the single largest part of the local prompt. Measured on one
     * canvas request: 17,347 of 25,519 chars were 15 tool schemas (recorded via proxy,
     * 2026-09-22), and prefill alone for the 4,098-token prompt took 14.6 s. These six tools are
     * rarely invoked in single-user desktop usage: grep / glob / delete / edit_file target
     * deepagents' virtual filesystem, `task` subagent spawning is too heavy for 4B, and
     * `spawn_async_task` is for long background jobs. Keep ls / read_file / write_file (used by
     * document-understanding skills to read uploads), write_todos (required by planning
     * middleware), call_skill, list_org_skills, fetch_url, and web_search.
     */
    DEEP_AGENT_EXCLUDED_TOOLS: "grep,glob,delete,edit_file,task,spawn_async_task",
    // #3749 R5: Cap web page text fed to the model at 6,000 chars (~2,400 tokens). The contract
    // allows 60,000, which is 3x the local 8,192-token context — a single fetch would evict the
    // conversation it was meant to serve.
    DEEP_AGENT_WEB_TEXT_CHARS: "6000",
    // Evict tool results from history once they exceed this token count (library default 8,000 ≈ entire local context)
    KERNEL_DEEP_AGENT_TOOL_EVICT_TOKENS: "2500",
    DEEP_AGENT_SERVICE_INTERNAL_KEY: c.secrets.deepAgentInternalKey,
    DEEP_AGENT_OTEL_DISABLED: "1",
    DEEP_AGENT_USAGE_SPOOL_DIR: paths.usageSpool(c),
    PYTHONPATH: join(c.repoRoot, "apps", "deep-agent-service", "src"),
  };
}

/** How the deep-agent process is launched: the relocatable bundled Python, or the dev venv. */
export interface DeepAgentLaunch {
  readonly source: "bundled-python" | "venv";
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Env;
}

const UVICORN_ARGS = (c: LocalConfig): string[] =>
  ["deep_agent_service.http_app:app", "--host", "127.0.0.1", "--port", String(c.ports.deepAgent), "--workers", "1"];

/**
 * Bundled runtime first (scripts/local-bundle/bundle-python.sh: `cpython/` + `site/`, no venv,
 * no absolute paths -- the only shape that works on a Mac other than the build machine,
 * #3716), the developer's `.venv` second, `null` when neither exists (chat still works, tools
 * and skills do not). `exists` is injectable so the choice is unit-testable without a disk.
 */
export function resolveDeepAgentLaunch(
  c: LocalConfig,
  bundlePythonDir: string | undefined,
  exists: (p: string) => boolean = existsSync,
): DeepAgentLaunch | null {
  const win = platform() === "win32";
  if (bundlePythonDir) {
    const python = join(bundlePythonDir, "cpython", win ? "python.exe" : join("bin", "python3"));
    if (exists(python)) {
      const site = join(bundlePythonDir, "site");
      const base = deepAgentEnv(c);
      return {
        source: "bundled-python",
        command: python,
        args: ["-m", "uvicorn", ...UVICORN_ARGS(c)],
        env: {
          ...base,
          PYTHONPATH: [site, base.PYTHONPATH].join(win ? ";" : ":"),
          // never pick up ~/.local/lib/python*/site-packages of whoever runs the app
          PYTHONNOUSERSITE: "1",
        },
      };
    }
  }
  const uvicorn = join(paths.deepAgentVenv(c), win ? "Scripts" : "bin", win ? "uvicorn.exe" : "uvicorn");
  if (exists(uvicorn)) return { source: "venv", command: uvicorn, args: UVICORN_ARGS(c), env: deepAgentEnv(c) };
  return null;
}

/**
 * The browser calls the API directly on its own port. The API has no CORS layer in
 * production (Caddy makes it same-origin there); for the local build the API enables CORS
 * for exactly the origins the web app is served on (`KERNEL_CORS_ORIGINS`, see apiEnv), so
 * both `localhost` and `127.0.0.1` tabs work. Bearer tokens, no cookies.
 */
export function webEnv(c: LocalConfig, env: NodeJS.ProcessEnv = process.env): Env {
  const api = `http://127.0.0.1:${c.ports.api}`;
  /*
   * 2026-09-22 — "Switch to online production system" needs a target URL to work. This repo has
   * **no** hard-coded production domain, so we only **pass through** `WORKSPACEX_CLOUD_URL` if set
   * in the host environment; if unset, we omit it and the UI honestly reports that this installer
   * has none configured (`components/shell/edition-switch.tsx`). Inventing a domain would give
   * users a button that sends them to the wrong place.
   */
  const cloudUrl = (env.WORKSPACEX_CLOUD_URL ?? "").trim();
  return {
    ...aidtModuleEnv(c).web,
    // AIDT dev must not overwrite an existing ordinary Local/production .next cache.
    ...(c.profile === "aidt" ? { NEXT_DIST_DIR: ".next-aidt-local" } : {}),
    PORT: String(c.ports.web),
    NEXT_PUBLIC_API_URL: api,
    NEXT_PUBLIC_API_WS_URL: api,
    NEXT_TELEMETRY_DISABLED: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
    WORKSPACEX_STRICT_OFFLINE: "1",
    WORKSPACEX_EDITION: "local",
    ...(cloudUrl === "" ? {} : { WORKSPACEX_CLOUD_URL: cloudUrl }),
  };
}

/** Origins the web app may be opened on; the API's CORS allowlist is exactly this. */
export function webOrigins(c: LocalConfig): string[] {
  return [`http://127.0.0.1:${c.ports.web}`, `http://localhost:${c.ports.web}`];
}

/** Context window handed to the Ollama server we start ourselves (#3749 B1.1). */
export const OLLAMA_CONTEXT_LENGTH = 8192;

/** See the long note on the same field in `ollamaEnv`: an empirically backed trade-off, not an arbitrary default. */
export const OLLAMA_KEEP_ALIVE = "30m";

export function ollamaEnv(c: LocalConfig): Env {
  return {
    OLLAMA_HOST: `127.0.0.1:${c.ports.ollama}`,
    OLLAMA_MODELS: paths.models(c),
    OLLAMA_NO_CLOUD: "1",
    // Ollama's default slot is 4096 tokens and it truncates SILENTLY: a persona canvas measured
    // 2050 prompt + 1837 output = 3887 (measured on Mac, 2026-09-18). 8k costs ~0.5 GB more KV cache on a 4B.
    OLLAMA_CONTEXT_LENGTH: String(OLLAMA_CONTEXT_LENGTH),
    /**
     * How long to keep the model loaded when idle. **Changing 24h to 30m is an empirically backed
     * re-trade-off (#3872 R1).**
     *
     * 24h was originally chosen to minimize time-to-first-token. The cost was only measured on
     * 2026-09-23: the model runner **grows by ~70 MB per request and never releases it** (6
     * consecutive requests on the same machine/model pushed `phys_footprint` monotonically from
     * 3.95 GB to 4.36 GB), so 24h keep-alive held that footprint all day. On a continuously used
     * 16 GB machine, the process reached **9,729 MB — 61% of total RAM**.
     *
     * Cost of shortening, measured the same day: first response when unloaded is **2.1–2.4 s** vs
     * **0.6 s** when resident — waiting ~1.8 s after stepping away buys back several gigabytes.
     * That penalty is far lower than typical apps (Ollama's default 5m unload stalls 3–11 s on
     * return) thanks to the MLX build + local SSD.
     *
     * Why 30m instead of 5m: active work sessions should not repeatedly pay cold-load latency,
     * while paying 2 s once after a lunch break is well worth it.
     *
     * ⚠ Keep-alive does not fix the growth itself, only bounds it. In-session growth must be
     *   handled separately.
     */
    OLLAMA_KEEP_ALIVE: OLLAMA_KEEP_ALIVE,
    OLLAMA_NUM_PARALLEL: "1",
  };
}

export function provisionAdminEnv(c: LocalConfig): Env {
  return {
    PROVISION_ADMIN_EMAIL: LOCAL_ADMIN_EMAIL,
    PROVISION_ADMIN_PASSWORD: c.secrets.adminPassword,
    PROVISION_ADMIN_NAME: LOCAL_ADMIN_NAME,
    PROVISION_ORG_NAME: LOCAL_ORG_NAME,
  };
}
