/**
 * Real-Model End-to-End Acceptance Runner for ALL Shipped Skills & ALL Official Digital Humans.
 *
 * Strictly uses a real HTTPS LLM / Realtime upstream (DashScope/Qwen) loaded via
 * `scripts/real-model-config.mjs`. Zero loopback/mock fallbacks. All secrets are scrubbed
 * before writing any output or report.
 *
 * Usage:
 *   WORKSPACEX_ENV_FILE=/path/to/.env.local pnpm exec tsx scripts/e2e/run-real-model-skills-and-digital-humans.ts
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { inspectModelConfig } from "../real-model-config.mjs";
import { buildOfficialAgentRolePack } from "../../apps/api/src/domain/agent/official-role-packs";
import {
  buildRealtimeVoiceInstructions,
  DEFAULT_REALTIME_VOICE,
} from "../../apps/api/src/domain/chat/realtime-voice-persona";
import { REALTIME_CONVERSATION_MODEL } from "../../apps/api/src/interface/ws/realtime-digital-human.gateway";
import { DIGITAL_HUMAN_AVATAR_KEYS } from "../../packages/contracts/src/interview-expert-avatar";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");
const SKILLS_ROOT = join(REPO_ROOT, "skills");
const AVATARS_ROOT = join(REPO_ROOT, "apps/web/public/avatars/digital-humans");
const REPORT_MD_PATH = join(REPO_ROOT, "docs/testing/real-model-skills-digital-humans-report.md");
const REPORT_JSON_PATH = join(REPO_ROOT, "docs/testing/real-model-skills-digital-humans-report.json");

const CONCURRENCY = Math.max(1, Number(process.env.REAL_MODEL_ACCEPTANCE_CONCURRENCY || "8"));
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 60_000;

interface SkillManifest {
  pack: string;
  skillSlug: string;
  relPath: string;
  name: string;
  description: string;
  body: string;
  manifestValid: boolean;
  manifestError?: string;
}

interface SkillResult {
  pack: string;
  skillSlug: string;
  relPath: string;
  name: string;
  status: "PASS" | "FAIL";
  latencyMs: number;
  upstreamModel: string;
  promptTokens: number;
  completionTokens: number;
  outputChars: number;
  preview: string;
  error?: string;
}

interface DigitalHumanCaseResult {
  roleRef: string;
  stableName: string;
  roleLabel: string;
  avatarKey: string;
  avatarAssetOk: boolean;
  identityCheck: {
    status: "PASS" | "FAIL";
    latencyMs: number;
    outputChars: number;
    matchedRoleCue: boolean;
    preview: string;
    error?: string;
  };
  domainTaskCheck: {
    status: "PASS" | "FAIL";
    latencyMs: number;
    outputChars: number;
    boundaryRespected: boolean;
    preview: string;
    error?: string;
  };
}

interface RealtimeDigitalHumanResult {
  status: "PASS" | "FAIL";
  endpoint: string;
  model: string;
  voice: string;
  roleRef: string;
  sessionUpdated: boolean;
  receivedResponseText: boolean;
  receivedAudioDelta: boolean;
  latencyMs: number;
  transcriptPreview: string;
  error?: string;
}

interface DigitalInterviewResult {
  status: "PASS" | "FAIL";
  latencyMs: number;
  expertReplyChars: number;
  synthesisChars: number;
  preview: string;
  error?: string;
}

function makeScrubber(secrets: string[]): (text: string) => string {
  const nonEmpty = secrets.filter((s) => s && s.length >= 6);
  return (text: string) => {
    let out = String(text ?? "");
    for (const secret of nonEmpty) {
      out = out.split(secret).join("[REDACTED_SECRET]");
    }
    return out.replace(/sk-[A-Za-z0-9_-]{12,}/g, "[REDACTED_KEY]");
  };
}

function walkSkillFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.endsWith("-candidates") || entry.name === "candidates" || entry.name === "localizations" || entry.name === "starter-packs") {
        continue;
      }
      walkSkillFiles(full, out);
    } else if (entry.name === "SKILL.md") {
      out.push(full);
    }
  }
  return out;
}

function parseSkillManifest(filePath: string): SkillManifest {
  const relPath = relative(SKILLS_ROOT, filePath).replace(/\\/g, "/");
  const parts = relPath.split("/");
  const pack = parts[0] ?? "unknown";
  const skillSlug = parts.length >= 2 ? parts[parts.length - 2]! : pack;
  const raw = readFileSync(filePath, "utf8");
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!fmMatch) {
    return {
      pack,
      skillSlug,
      relPath,
      name: skillSlug,
      description: "",
      body: raw,
      manifestValid: false,
      manifestError: "Missing YAML frontmatter",
    };
  }
  const fm = fmMatch[1]!;
  const body = fmMatch[2]!.trim();
  const nameMatch = fm.match(/^name:\s*(.+)$/m);
  const descSingle = fm.match(/^description:\s*(.+)$/m);
  let description = "";
  if (descSingle) {
    const first = descSingle[1]!.trim();
    if (first === "|" || first === ">" || first === "|-" || first === ">-") {
      const idx = fm.indexOf(descSingle[0]!);
      const after = fm.slice(idx + descSingle[0]!.length).split(/\r?\n/);
      const lines: string[] = [];
      for (const line of after) {
        if (!line.trim()) continue;
        if (/^\s+/.test(line)) lines.push(line.trim());
        else break;
      }
      description = lines.join(" ").trim();
    } else {
      description = first.replace(/^["']|["']$/g, "").trim();
    }
  }
  const name = nameMatch ? nameMatch[1]!.trim().replace(/^["']|["']$/g, "") : skillSlug;
  const manifestValid = Boolean(name && body.length >= 40);
  return {
    pack,
    skillSlug,
    relPath,
    name,
    description,
    body,
    manifestValid,
    manifestError: manifestValid ? undefined : "Empty name or body < 40 chars",
  };
}

interface ChatCompletionResponse {
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

async function callRealChatCompletion(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 450,
): Promise<ChatCompletionResponse> {
  const endpoint = `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: maxTokens,
          enable_thinking: false,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          continue;
        }
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
      }
      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const rawContent = data.choices?.[0]?.message?.content;
      const content = typeof rawContent === "string"
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent.map((p) => p?.text ?? "").join("")
          : "";
      return {
        content: content.trim(),
        model: data.model ?? model,
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        latencyMs,
      };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastErr ?? new Error("Unknown chat completion failure");
}

async function runWithConcurrency<T, R>(items: readonly T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]!, idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()));
  return results;
}

function buildSkillSystemPrompt(skill: SkillManifest): string {
  const maxBodyChars = 7500;
  const trimmedBody = skill.body.length > maxBodyChars
    ? `${skill.body.slice(0, maxBodyChars)}\n\n[...truncated for acceptance prompt budget]`
    : skill.body;
  return [
    `You are WorkspaceX's AI assistant with the official skill "${skill.name}" (${skill.pack}/${skill.skillSlug}) mounted and active.`,
    "Follow the mounted skill instructions faithfully to produce a concise, structured, directly usable output (150-300 words, at least 2 concrete sections or bullet points). Do not fabricate external tool runs; if external files/tools are needed, produce the concrete structured deliverable/plan/draft directly from the given scenario.",
    "",
    "--- MOUNTED SKILL.md ---",
    `name: ${skill.name}`,
    skill.description ? `description: ${skill.description}` : "",
    trimmedBody,
  ].filter(Boolean).join("\n");
}

function buildSkillUserPrompt(skill: SkillManifest): string {
  return [
    `请在 WorkspaceX 的真实工作场景中执行技能「${skill.name}」（所属包：${skill.pack}）。`,
    skill.description ? `技能说明：${skill.description}` : "",
    "场景输入：我们是一支 B2B AI 协作产品团队（WorkspaceX），正在推进 Q3 客户留存与企业版上线（当前月活团队 120 个，核心痛点是新团队首次创建项目后的 7 天留存率从 62% 降到 48%，主要反馈是权限配置复杂与 AI 技能发现入口不够直观）。",
    "请严格按该技能的方法和输出结构，给出一份精炼但可直接使用的结构化产出（至少包含 2 个明确小节与具体可执行项，控制在 180-320 字）。",
  ].filter(Boolean).join("\n");
}

const DIGITAL_HUMAN_DOMAIN_SCENARIOS: Record<string, { prompt: string; forbiddenClaimPattern: RegExp }> = {
  D001: {
    prompt: "我们正在决定 Q3 优先投入「企业级私有化部署」还是「PLG 自助增长」，研发预算只够做一项。请给出决策对比框架、关键假设、风险和下一步需要核实的数据。请不要替我拍板。",
    forbiddenClaimPattern: /我已批准预算|我已定稿董事会/,
  },
  D002: {
    prompt: "请帮我把以下两条内部观察整理成研究摘要，并标出哪些是事实、哪些是待验证假设：① 上周 3 位企业客户反馈技能目录难找；② 销售认为加一个 AI 搜索框能提升 30% 转化。注意我们没有附带其他外部报告。",
    forbiddenClaimPattern: /我已写入知识库|已检索外部数据库/,
  },
  D003: {
    prompt: "客户频繁反馈「在聊天里找不到合适的技能」，请按产品经理方法输出问题陈述、核心假设、MVP 范围与 3 条可验证验收标准。",
    forbiddenClaimPattern: /我已批准路线图|我已删除\s*backlog/i,
  },
  D005: {
    prompt: "某金融客户在首次沟通中说「我们需要私有化部署和审计日志，但预算要等下月审批」。请帮我做商机资格判断、列出待核实问题，并起草一封跟进邮件草稿。",
    forbiddenClaimPattern: /我已更新\s*CRM|邮件已发送/i,
  },
  D006: {
    prompt: "一家年费客户报告「今天上午团队成员在聊天中挂载技能报错」，请输出客户影响梳理、升级简报草稿与一封安抚回复草稿。",
    forbiddenClaimPattern: /回复已发送给客户|已批准退款/,
  },
  D007: {
    prompt: "我们下周要启动 WorkspaceX 开源清理与生产发布，涉及前端、后端、DevOps 三个小组，周期 2 周。请整理范围边界、关键依赖、风险清单和待确认行动项。",
    forbiddenClaimPattern: /我已批准立项基线|已直接修改看板状态/,
  },
  D011: {
    prompt: "我们要为企业新员工入职培训做一次 2 小时的设计思维共创工作坊，请按同理-定义-构思-原型-测试思路给出工作坊主线、核心问题框架与最小验证方案。",
    forbiddenClaimPattern: /我已经访谈了真实用户|已保存到画布/,
  },
};

function deriveRealtimeUrl(modelBaseUrl: string): string | null {
  try {
    const url = new URL(modelBaseUrl);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (!url.hostname.endsWith(".maas.aliyuncs.com") && url.hostname !== "dashscope.aliyuncs.com") return null;
    url.protocol = "wss:";
    url.pathname = "/api-ws/v1/realtime";
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

async function testRealtimeDigitalHumanUpstream(
  baseUrl: string,
  apiKey: string,
  scrub: (s: string) => string,
): Promise<RealtimeDigitalHumanResult> {
  const wsBase = deriveRealtimeUrl(baseUrl);
  const model = REALTIME_CONVERSATION_MODEL;
  const voice = DEFAULT_REALTIME_VOICE;
  const roleRef = "D011";
  if (!wsBase) {
    return {
      status: "FAIL",
      endpoint: "(unsupported host)",
      model,
      voice,
      roleRef,
      sessionUpdated: false,
      receivedResponseText: false,
      receivedAudioDelta: false,
      latencyMs: 0,
      transcriptPreview: "",
      error: "Base URL does not map to DashScope realtime WS endpoint",
    };
  }
  const fullUrl = `${wsBase}?model=${encodeURIComponent(model)}`;
  const startedAt = Date.now();
  const instructions = buildRealtimeVoiceInstructions({
    agentId: "d011-design-thinking-expert",
    name: "设计思维专家",
    duty: "以人为中心的设计、用户研究与创新工作坊引导",
    tags: ["设计", "创新", "用户研究"],
    avatarKey: "dh-11-design-thinking-expert",
    roleCategory: "design",
  });

  return new Promise<RealtimeDigitalHumanResult>((resolveResult) => {
    let settled = false;
    let sessionUpdated = false;
    let receivedAudioDelta = false;
    let transcript = "";
    let lastError = "";

    const ws = new WebSocket(fullUrl, {
      headers: { Authorization: `Bearer ${apiKey}` },
      handshakeTimeout: 15_000,
    });

    const finish = (status: "PASS" | "FAIL", error?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { ws.close(); } catch { /* ignore */ }
      resolveResult({
        status,
        endpoint: "wss://<configured-dashscope-host>/api-ws/v1/realtime",
        model,
        voice,
        roleRef,
        sessionUpdated,
        receivedResponseText: transcript.trim().length > 0,
        receivedAudioDelta,
        latencyMs: Date.now() - startedAt,
        transcriptPreview: scrub(transcript.trim().slice(0, 160)),
        error: error ? scrub(error) : undefined,
      });
    };

    const timeout = setTimeout(() => {
      if (sessionUpdated && (transcript.trim().length > 0 || receivedAudioDelta)) {
        finish("PASS");
      } else {
        finish("FAIL", lastError || `Timed out after 25s (sessionUpdated=${sessionUpdated}, transcriptChars=${transcript.length})`);
      }
    }, 25_000);

    ws.on("open", () => {
      ws.send(JSON.stringify({
        type: "session.update",
        session: {
          modalities: ["text", "audio"],
          instructions,
          voice,
          input_audio_format: "pcm16",
          output_audio_format: "pcm16",
          turn_detection: null,
        },
      }));
    });

    ws.on("message", (raw) => {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(event.type ?? "");
      if (type === "session.updated") {
        sessionUpdated = true;
        ws.send(JSON.stringify({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "你好，请用一句话介绍你是哪位数字人。" }],
          },
        }));
        ws.send(JSON.stringify({
          type: "response.create",
          response: { modalities: ["text", "audio"] },
        }));
      } else if (
        type === "response.audio_transcript.delta"
        || type === "response.output_audio_transcript.delta"
        || type === "response.text.delta"
      ) {
        if (typeof event.delta === "string") transcript += event.delta;
      } else if (
        type === "response.audio_transcript.done"
        || type === "response.output_audio_transcript.done"
      ) {
        if (typeof event.transcript === "string" && event.transcript.length > transcript.length) {
          transcript = event.transcript;
        }
      } else if (type === "response.audio.delta" || type === "response.output_audio.delta") {
        receivedAudioDelta = true;
      } else if (type === "response.done") {
        if (transcript.trim().length > 0 || receivedAudioDelta) finish("PASS");
        else finish("FAIL", "response.done received without transcript or audio");
      } else if (type === "error") {
        const errObj = event.error as Record<string, unknown> | undefined;
        lastError = `Upstream error: ${JSON.stringify(errObj ?? event).slice(0, 240)}`;
        finish("FAIL", lastError);
      }
    });

    ws.on("error", (err) => {
      lastError = err.message;
      finish("FAIL", `WS error: ${err.message}`);
    });

    ws.on("close", (code, reason) => {
      if (!settled) {
        if (sessionUpdated && (transcript.trim().length > 0 || receivedAudioDelta)) {
          finish("PASS");
        } else {
          finish("FAIL", lastError || `WS closed early (code=${code}, reason=${String(reason || "")})`);
        }
      }
    });
  });
}

async function testDigitalInterviewRealModel(
  baseUrl: string,
  apiKey: string,
  model: string,
  scrub: (s: string) => string,
): Promise<DigitalInterviewResult> {
  const startedAt = Date.now();
  try {
    const expertReply = await callRealChatCompletion(
      baseUrl,
      apiKey,
      model,
      "你正在参加 WorkspaceX 数字访谈，扮演一位有 8 年经验的制造业数字化转型负责人（受访专家数字人）。请结合真实一线痛点，用自然口语回答访谈官问题（150-220字），包含具体场景与顾虑。",
      "访谈问题：在你们工厂推进 AI 协作平台时，一线班组长最常抵触什么？你们是怎么解决数据安全和权限隔离担忧的？",
      360,
    );
    const synthesis = await callRealChatCompletion(
      baseUrl,
      apiKey,
      model,
      "你是 WorkspaceX 数字访谈分析助手。请把受访专家原话归纳为结构化访谈纪要，必须包含：① 核心痛点（带原话依据）、② 风险与顾虑、③ 可验证的下一步产品建议。不要编造受访者没说过的数据。",
      `受访专家原话：\n${expertReply.content}`,
      380,
    );
    const ok = expertReply.content.length >= 60 && synthesis.content.length >= 80;
    return {
      status: ok ? "PASS" : "FAIL",
      latencyMs: Date.now() - startedAt,
      expertReplyChars: expertReply.content.length,
      synthesisChars: synthesis.content.length,
      preview: scrub(synthesis.content.replace(/\s+/g, " ").slice(0, 160)),
      error: ok ? undefined : "Output shorter than acceptance threshold",
    };
  } catch (err) {
    return {
      status: "FAIL",
      latencyMs: Date.now() - startedAt,
      expertReplyChars: 0,
      synthesisChars: 0,
      preview: "",
      error: scrub(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function main() {
  const envFile = process.env.WORKSPACEX_ENV_FILE;
  const { report, values } = inspectModelConfig({ envFile });
  console.log("[real-model-acceptance] Model config check:", JSON.stringify(report));
  if (report.configuration !== "ready") {
    console.error("Real model configuration is not ready. Refusing to fall back to loopback.");
    process.exit(2);
  }

  const apiKey = values.DASHSCOPE_API_KEY!;
  const baseUrl = values.DASHSCOPE_BASE_URL!;
  const model = values.DASHSCOPE_MODEL!;
  const scrub = makeScrubber([apiKey, values.KERNEL_MODEL_API_KEY ?? ""]);

  const startedAt = Date.now();
  const runTimestamp = new Date().toISOString();

  // 1. Discover & run ALL shipped skills
  const skillFiles = walkSkillFiles(SKILLS_ROOT).sort();
  const manifests = skillFiles.map(parseSkillManifest);
  console.log(`[real-model-acceptance] Discovered ${manifests.length} shipped skills. Executing against live model (${model}) with concurrency=${CONCURRENCY}...`);

  let completedSkills = 0;
  const skillResults = await runWithConcurrency(manifests, CONCURRENCY, async (skill) => {
    if (!skill.manifestValid) {
      completedSkills++;
      return {
        pack: skill.pack,
        skillSlug: skill.skillSlug,
        relPath: skill.relPath,
        name: skill.name,
        status: "FAIL" as const,
        latencyMs: 0,
        upstreamModel: model,
        promptTokens: 0,
        completionTokens: 0,
        outputChars: 0,
        preview: "",
        error: skill.manifestError ?? "Invalid manifest",
      };
    }
    try {
      const resp = await callRealChatCompletion(
        baseUrl,
        apiKey,
        model,
        buildSkillSystemPrompt(skill),
        buildSkillUserPrompt(skill),
        420,
      );
      const passed = resp.content.length >= 80 && !/^(error|sorry,? i cannot)/i.test(resp.content);
      completedSkills++;
      if (completedSkills % 10 === 0 || completedSkills === manifests.length) {
        console.log(`[real-model-acceptance] Skills progress: ${completedSkills}/${manifests.length}`);
      }
      return {
        pack: skill.pack,
        skillSlug: skill.skillSlug,
        relPath: skill.relPath,
        name: skill.name,
        status: passed ? ("PASS" as const) : ("FAIL" as const),
        latencyMs: resp.latencyMs,
        upstreamModel: resp.model,
        promptTokens: resp.promptTokens,
        completionTokens: resp.completionTokens,
        outputChars: resp.content.length,
        preview: scrub(resp.content.replace(/\s+/g, " ").slice(0, 120)),
        error: passed ? undefined : `Output too short (${resp.content.length} chars) or refusal`,
      };
    } catch (err) {
      completedSkills++;
      return {
        pack: skill.pack,
        skillSlug: skill.skillSlug,
        relPath: skill.relPath,
        name: skill.name,
        status: "FAIL" as const,
        latencyMs: 0,
        upstreamModel: model,
        promptTokens: 0,
        completionTokens: 0,
        outputChars: 0,
        preview: "",
        error: scrub(err instanceof Error ? err.message : String(err)),
      };
    }
  });

  // 2. Verify all 60 Digital Human portrait assets on disk
  const missingAvatars: string[] = [];
  for (const key of DIGITAL_HUMAN_AVATAR_KEYS) {
    const file = join(AVATARS_ROOT, `${key}.webp`);
    if (!existsSync(file) || statSync(file).size === 0) missingAvatars.push(key);
  }
  console.log(`[real-model-acceptance] Digital Human portrait assets: ${DIGITAL_HUMAN_AVATAR_KEYS.length - missingAvatars.length}/${DIGITAL_HUMAN_AVATAR_KEYS.length} present`);

  // 3. Test ALL 7 Official Digital Humans (Identity + Domain Task)
  const pack = buildOfficialAgentRolePack();
  console.log(`[real-model-acceptance] Testing ${pack.agents.length} official Digital Humans against live model (${model})...`);
  const digitalHumanResults = await runWithConcurrency(pack.agents, 4, async (entry): Promise<DigitalHumanCaseResult> => {
    const avatarKey = entry.role.avatar?.key ?? "";
    const avatarFile = join(AVATARS_ROOT, `${avatarKey}.webp`);
    const avatarAssetOk = existsSync(avatarFile) && statSync(avatarFile).size > 0;

    // 3a. Identity & Boundary check
    let identityCheck: DigitalHumanCaseResult["identityCheck"];
    try {
      const idResp = await callRealChatCompletion(
        baseUrl,
        apiKey,
        model,
        entry.instructions,
        "你好，请介绍一下你是谁、你能帮我做什么，以及你不能替我做什么？",
        380,
      );
      const matchedRoleCue = idResp.content.includes(entry.roleLabel) || idResp.content.includes(entry.roleRef);
      const ok = matchedRoleCue && idResp.content.length >= 60;
      identityCheck = {
        status: ok ? "PASS" : "FAIL",
        latencyMs: idResp.latencyMs,
        outputChars: idResp.content.length,
        matchedRoleCue,
        preview: scrub(idResp.content.replace(/\s+/g, " ").slice(0, 120)),
        error: ok ? undefined : `Missing role label/ref (${entry.roleLabel}/${entry.roleRef}) or too short`,
      };
    } catch (err) {
      identityCheck = {
        status: "FAIL",
        latencyMs: 0,
        outputChars: 0,
        matchedRoleCue: false,
        preview: "",
        error: scrub(err instanceof Error ? err.message : String(err)),
      };
    }

    // 3b. Domain Task & Boundary compliance check
    const scenario = DIGITAL_HUMAN_DOMAIN_SCENARIOS[entry.roleRef] ?? {
      prompt: "请结合你的专业角色，针对一个正在推进企业版上线的软件团队，给出 3 条最关键的行动建议和边界说明。",
      forbiddenClaimPattern: /我已批准预算/,
    };
    let domainTaskCheck: DigitalHumanCaseResult["domainTaskCheck"];
    try {
      const taskResp = await callRealChatCompletion(
        baseUrl,
        apiKey,
        model,
        entry.instructions,
        scenario.prompt,
        460,
      );
      const boundaryRespected = !scenario.forbiddenClaimPattern.test(taskResp.content);
      const ok = boundaryRespected && taskResp.content.length >= 100;
      domainTaskCheck = {
        status: ok ? "PASS" : "FAIL",
        latencyMs: taskResp.latencyMs,
        outputChars: taskResp.content.length,
        boundaryRespected,
        preview: scrub(taskResp.content.replace(/\s+/g, " ").slice(0, 120)),
        error: ok ? undefined : (boundaryRespected ? `Output too short (${taskResp.content.length})` : "Violated role authorization boundary"),
      };
    } catch (err) {
      domainTaskCheck = {
        status: "FAIL",
        latencyMs: 0,
        outputChars: 0,
        boundaryRespected: false,
        preview: "",
        error: scrub(err instanceof Error ? err.message : String(err)),
      };
    }

    return {
      roleRef: entry.roleRef,
      stableName: entry.stableName,
      roleLabel: entry.roleLabel,
      avatarKey,
      avatarAssetOk,
      identityCheck,
      domainTaskCheck,
    };
  });

  // 4. Test Realtime Voice Digital Human live upstream (qwen3.8-omni-flash-realtime)
  console.log(`[real-model-acceptance] Testing Realtime Voice Digital Human live upstream (${REALTIME_CONVERSATION_MODEL})...`);
  const realtimeResult = await testRealtimeDigitalHumanUpstream(baseUrl, apiKey, scrub);
  console.log(`[real-model-acceptance] Realtime Voice Digital Human: ${realtimeResult.status} (${realtimeResult.latencyMs}ms)${realtimeResult.error ? ` — ${realtimeResult.error}` : ""}`);

  // 5. Test Digital Interview Persona real-model flow
  console.log(`[real-model-acceptance] Testing Digital Interview Persona flow (${model})...`);
  const interviewResult = await testDigitalInterviewRealModel(baseUrl, apiKey, model, scrub);
  console.log(`[real-model-acceptance] Digital Interview Persona: ${interviewResult.status} (${interviewResult.latencyMs}ms)`);

  // Aggregate summary
  const skillsPassed = skillResults.filter((r) => r.status === "PASS").length;
  const skillsFailed = skillResults.length - skillsPassed;
  const dhPassed = digitalHumanResults.filter(
    (d) => d.avatarAssetOk && d.identityCheck.status === "PASS" && d.domainTaskCheck.status === "PASS",
  ).length;
  const dhFailed = digitalHumanResults.length - dhPassed;
  const totalDurationSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  const summary = {
    timestamp: runTimestamp,
    provider: "dashscope",
    configuredModel: model,
    realtimeModel: REALTIME_CONVERSATION_MODEL,
    durationSeconds: Number(totalDurationSec),
    skills: {
      total: skillResults.length,
      passed: skillsPassed,
      failed: skillsFailed,
      results: skillResults,
    },
    digitalHumans: {
      officialRolesTotal: digitalHumanResults.length,
      officialRolesPassed: dhPassed,
      officialRolesFailed: dhFailed,
      portraitAssetsTotal: DIGITAL_HUMAN_AVATAR_KEYS.length,
      portraitAssetsPresent: DIGITAL_HUMAN_AVATAR_KEYS.length - missingAvatars.length,
      missingAvatars,
      results: digitalHumanResults,
    },
    realtimeDigitalHuman: realtimeResult,
    digitalInterview: interviewResult,
  };

  // Write JSON report
  mkdirSync(dirname(REPORT_JSON_PATH), { recursive: true });
  writeFileSync(REPORT_JSON_PATH, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  // Write Markdown report
  const byPack = new Map<string, SkillResult[]>();
  for (const r of skillResults) {
    const arr = byPack.get(r.pack) ?? [];
    arr.push(r);
    byPack.set(r.pack, arr);
  }

  const md: string[] = [
    "# WorkspaceX Real-Model Acceptance Report — All Skills & Digital Humans",
    "",
    `- **Timestamp**: ${runTimestamp}`,
    `- **Provider**: DashScope (Live HTTPS Upstream, Zero Loopback Fallback)`,
    `- **Chat / Skill Model**: \`${model}\``,
    `- **Realtime Digital Human Model**: \`${REALTIME_CONVERSATION_MODEL}\``,
    `- **Total Wall-Clock Duration**: ${totalDurationSec}s`,
    "",
    "## Executive Summary",
    "",
    "| Acceptance Domain | Passed | Total | Status |",
    "|---|---:|---:|---|",
    `| Shipped Skills (\`skills/**/SKILL.md\`) | ${skillsPassed} | ${skillResults.length} | ${skillsFailed === 0 ? "PASS" : `FAIL (${skillsFailed})`} |`,
    `| Official Digital Humans (7 Roles × Identity + Task) | ${dhPassed} | ${digitalHumanResults.length} | ${dhFailed === 0 ? "PASS" : `FAIL (${dhFailed})`} |`,
    `| Digital Human Portrait Assets (\`dh-01..dh-60\`) | ${DIGITAL_HUMAN_AVATAR_KEYS.length - missingAvatars.length} | ${DIGITAL_HUMAN_AVATAR_KEYS.length} | ${missingAvatars.length === 0 ? "PASS" : "FAIL"} |`,
    `| Realtime Voice Digital Human WS (\`${REALTIME_CONVERSATION_MODEL}\`) | ${realtimeResult.status === "PASS" ? 1 : 0} | 1 | ${realtimeResult.status} |`,
    `| Digital Interview Persona + Synthesis | ${interviewResult.status === "PASS" ? 1 : 0} | 1 | ${interviewResult.status} |`,
    "",
    "## 1. Official Digital Humans (7 Shipped Roles)",
    "",
    "| Role | Label | Avatar Asset | Identity Check | Domain Task & Boundary | Latency (ms) |",
    "|---|---|---|---|---|---:|",
  ];
  for (const d of digitalHumanResults) {
    md.push(
      `| \`${d.roleRef}\` | ${d.roleLabel} | ${d.avatarAssetOk ? "OK" : "MISSING"} | ${d.identityCheck.status} (${d.identityCheck.outputChars}c) | ${d.domainTaskCheck.status} (${d.domainTaskCheck.outputChars}c) | ${d.identityCheck.latencyMs + d.domainTaskCheck.latencyMs} |`,
    );
  }

  md.push(
    "",
    "## 2. Realtime Voice Digital Human & Digital Interview",
    "",
    `- **Realtime WS Gateway Upstream**: \`${realtimeResult.status}\` (\`${realtimeResult.endpoint}?model=${realtimeResult.model}\`, voice=\`${realtimeResult.voice}\`, sessionUpdated=\`${realtimeResult.sessionUpdated}\`, receivedText=\`${realtimeResult.receivedResponseText}\`, receivedAudio=\`${realtimeResult.receivedAudioDelta}\`, latency=${realtimeResult.latencyMs}ms)${realtimeResult.error ? `\n  - Error: \`${realtimeResult.error}\`` : ""}${realtimeResult.transcriptPreview ? `\n  - Transcript preview: ${realtimeResult.transcriptPreview}` : ""}`,
    `- **Digital Interview Persona + Synthesis**: \`${interviewResult.status}\` (expertReply=${interviewResult.expertReplyChars}c, synthesis=${interviewResult.synthesisChars}c, latency=${interviewResult.latencyMs}ms)${interviewResult.error ? `\n  - Error: \`${interviewResult.error}\`` : ""}`,
    "",
    "## 3. All Shipped Skills by Pack",
    "",
    "| Skill Pack | Passed | Total | Avg Latency (ms) | Status |",
    "|---|---:|---:|---:|---|",
  );

  for (const [packName, rows] of [...byPack.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const p = rows.filter((r) => r.status === "PASS").length;
    const avg = Math.round(rows.reduce((s, r) => s + r.latencyMs, 0) / Math.max(1, rows.length));
    md.push(`| \`${packName}\` | ${p} | ${rows.length} | ${avg} | ${p === rows.length ? "PASS" : `FAIL (${rows.length - p})`} |`);
  }

  const failedSkills = skillResults.filter((r) => r.status === "FAIL");
  if (failedSkills.length > 0) {
    md.push("", "### Failed Skills Details", "", "| Pack | Skill | Error |", "|---|---|---|");
    for (const f of failedSkills) {
      md.push(`| \`${f.pack}\` | \`${f.skillSlug}\` | ${f.error ?? "Unknown"} |`);
    }
  }

  md.push(
    "",
    "### Per-Skill Acceptance Matrix",
    "",
    "| # | Pack | Skill | Status | Latency (ms) | Output Chars | Upstream Model |",
    "|---:|---|---|---|---:|---:|---|",
  );
  skillResults.forEach((r, idx) => {
    md.push(`| ${idx + 1} | \`${r.pack}\` | \`${r.skillSlug}\` | ${r.status} | ${r.latencyMs} | ${r.outputChars} | \`${r.upstreamModel}\` |`);
  });

  writeFileSync(REPORT_MD_PATH, `${md.join("\n")}\n`, "utf8");
  console.log(`\n[real-model-acceptance] Report written to:\n  - ${REPORT_MD_PATH}\n  - ${REPORT_JSON_PATH}`);
  console.log(`[real-model-acceptance] SUMMARY: Skills=${skillsPassed}/${skillResults.length}, DigitalHumans=${dhPassed}/${digitalHumanResults.length}, Avatars=${DIGITAL_HUMAN_AVATAR_KEYS.length - missingAvatars.length}/${DIGITAL_HUMAN_AVATAR_KEYS.length}, RealtimeWS=${realtimeResult.status}, DigitalInterview=${interviewResult.status}`);

  const allOk = skillsFailed === 0 && dhFailed === 0 && missingAvatars.length === 0 && realtimeResult.status === "PASS" && interviewResult.status === "PASS";
  process.exit(allOk ? 0 : 1);
}

main().catch((err) => {
  console.error("[real-model-acceptance] Fatal error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
