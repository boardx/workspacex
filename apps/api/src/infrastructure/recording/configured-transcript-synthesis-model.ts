import type {
  LlmSynthesisCandidate,
  TranscriptSynthesisModelPort,
} from "../../application/recording/personal-transcription-synthesis";
import {
  readBailianExtensionsEnabled,
  readModelProviderConfig,
} from "../agent-run/configured-model-provider";
import { resolveDeepAgentModel } from "../agent/pg-default-agent-repository";

const BAILIAN_REASONING_NONE_MODELS = new Set([
  "qwen3.8-max",
  "qwen3.8-max-0902",
  "qwen3.8-flash",
  "qwen3.8-2.4t-a95b",
  "qwen3.8-27b",
  "qwen3.8-omni-flash",
]);

const DEFAULT_BAILIAN_THINKING_DISABLE_MODELS = new Set([
  "qwen3.7-plus",
  "qwen3.8-max",
  "qwen3.8-max-0902",
  "qwen3.8-flash",
  "qwen3-max",
]);

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return JSON.parse(candidate.slice(start, end + 1));
}

export interface ResolvedTranscriptModelEndpoint {
  readonly provider: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly modelId: string;
  readonly bailianExtensionsEnabled: boolean;
}

export class ConfiguredTranscriptSynthesisModel implements TranscriptSynthesisModelPort {
  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  resolveEndpoint(): ResolvedTranscriptModelEndpoint | null {
    const cfg = readModelProviderConfig(this.env);
    const dashscopeKey = (this.env.DASHSCOPE_API_KEY ?? "").trim();
    const dashscopeBaseUrl = (
      (this.env.DASHSCOPE_BASE_URL ?? "").trim() ||
      (dashscopeKey ? "https://dashscope.aliyuncs.com/compatible-mode/v1" : "")
    ).replace(/\/+$/, "");

    const useKernel = Boolean(cfg.baseUrl && cfg.provider !== "loopback");
    const baseUrl = useKernel ? cfg.baseUrl : dashscopeBaseUrl;
    const apiKey = useKernel ? cfg.apiKey || dashscopeKey : dashscopeKey;
    const provider = useKernel
      ? cfg.provider || (dashscopeKey ? "dashscope" : "openai-compatible")
      : dashscopeKey
        ? "dashscope"
        : "";

    if (!baseUrl) return null;
    const isLocalHost = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl);
    if (!apiKey && !isLocalHost) return null;

    const bailianExtensionsEnabled = readBailianExtensionsEnabled(this.env, baseUrl);
    const dedicatedModel = (this.env.KERNEL_TRANSCRIPT_SYNTHESIS_MODEL_ID ?? "").trim();
    const dashscopeModel = (this.env.DASHSCOPE_MODEL ?? "").trim();
    const defaultAgentModel = (this.env.KERNEL_DEFAULT_AGENT_MODEL_ID ?? "").trim();
    const deepAgentModel = (this.env.KERNEL_DEEP_AGENT_MODEL_ID ?? "").trim();
    const kernelModel = (this.env.KERNEL_MODEL_ID ?? "").trim();
    const resolvedDeep = resolveDeepAgentModel(this.env).modelId;

    const candidateModel =
      dedicatedModel ||
      dashscopeModel ||
      defaultAgentModel ||
      deepAgentModel ||
      kernelModel ||
      (bailianExtensionsEnabled ? "qwen3.8-max" : resolvedDeep);

    if (!candidateModel || candidateModel === "default") return null;

    return {
      provider: provider || "openai-compatible",
      baseUrl,
      apiKey,
      modelId: candidateModel,
      bailianExtensionsEnabled,
    };
  }

  isAvailable(): boolean {
    return this.resolveEndpoint() !== null;
  }

  getModelMetadata(): { readonly provider: string; readonly modelId: string } {
    const ep = this.resolveEndpoint();
    if (!ep) return { provider: "local-deterministic", modelId: "deterministic-v2" };
    return { provider: ep.provider, modelId: ep.modelId };
  }

  async synthesize(
    input: Parameters<TranscriptSynthesisModelPort["synthesize"]>[0],
  ): Promise<LlmSynthesisCandidate | null> {
    const endpoint = this.resolveEndpoint();
    if (!endpoint || input.segments.length === 0) return null;

    const startedAt = Date.now();
    const segmentLines = input.segments
      .map((s) => `[${s.segmentId}] (${Math.floor(s.startMs / 1000)}s) ${s.speaker}: ${s.text}`)
      .join("\n");

    const langHint =
      input.locale === "zh-CN"
        ? "请使用专业、精炼的简体中文输出所有文本字段（保留原始英文专有名词如 RPO、P99、S/4HANA、SEV-2、HMW）。"
        : "Respond in crisp executive English for all text fields.";

    const skillHint = input.skillName
      ? `\nAlso synthesize "skillMarkdown" applying WorkspaceX Skill "${input.skillName}"${input.skillInstructions ? ` (${input.skillInstructions.slice(0, 600)})` : ""}, citing [MM:SS] timestamps.`
      : "";

    const questionHint = input.question
      ? `\nAlso answer the user's specific question in "qaAnswer": {"answer":"Direct, factual answer citing [MM:SS] and exact figures","citedSegmentIds":["seg-1"]}. Question: "${input.question}"`
      : "";

    const systemPrompt = [
      "You are WorkspaceX's Flagship Meeting & Consultation Intelligence Engine (McKinsey Pyramid + Accenture RAID + IDEO HMW + Anthropic Zero-Hallucination Grounding).",
      langHint,
      "Keep every text field concise (1 crisp sentence each; at most 3 items per array). Return ONLY a valid JSON object:",
      "{",
      '  "oneLineDigest": "一句话高密度全局摘要（含量化成果/决策/待办数）",',
      '  "executiveBrief": {',
      '    "governingThought": "金字塔顶层统领结论（一句话点明核心拍板与量化业务目标）",',
      '    "situation": "背景与当前基线（1句）",',
      '    "complication": "核心冲突、痛点或根因（1句）",',
      '    "resolution": "拍板解法与关键时间窗（1句）"',
      "  },",
      '  "decisions": [{"text":"明确拍板的决策内容（含指标）","segmentId":"seg-2","owner":"拍板人","priority":"P0"}],',
      '  "actionItems": [{"text":"具体可执行交付物","segmentId":"seg-3","owner":"责任人","priority":"P0","dueWindow":"截止时间窗"}],',
      '  "risks": [{"text":"风险/阻塞/依赖/假设","segmentId":"seg-4","owner":"提出人","priority":"P1","raidCategory":"risk"}],',
      '  "openQuestions": [{"text":"待追问确认的关键问题","segmentId":"seg-2","owner":"相关人"}],',
      '  "hmwQuestions": [{"text":"我们如何能够（HMW）…（基于痛点重构的机会）","segmentId":"seg-4","owner":"相关人"}]',
      "}",
      'Allowed raidCategory: "risk"|"assumption"|"issue"|"dependency". Allowed priority: "P0"|"P1"|"P2".',
      "CONSTITUTIONAL GROUNDING RULE: Every item MUST cite an exact segmentId from the input (e.g. seg-1). NEVER invent segmentIds.",
      skillHint,
      questionHint,
    ]
      .filter(Boolean)
      .join("\n");

    const userPrompt = `Meeting Title: ${input.title}\nMode: ${input.mode}\nTemplate: ${input.templateId}\n\nFinalized Transcript Segments:\n${segmentLines}`;

    const headers: Record<string, string> = { "content-type": "application/json" };
    if (endpoint.apiKey) {
      headers.authorization = `Bearer ${endpoint.apiKey}`;
    }

    const disableThinkingIds = new Set([
      ...DEFAULT_BAILIAN_THINKING_DISABLE_MODELS,
      ...(this.env.KERNEL_MODEL_THINKING_DISABLE_IDS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ]);
    const canDisableBailianThinking =
      endpoint.bailianExtensionsEnabled &&
      (disableThinkingIds.has(endpoint.modelId) || endpoint.modelId.startsWith("qwen3"));

    const timeoutMs = input.mode === "live_pulse" ? 18_000 : 35_000;

    const resp = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: endpoint.modelId,
        stream: false,
        temperature: 0.15,
        max_tokens: input.mode === "live_pulse" ? 800 : 1_100,
        ...(canDisableBailianThinking ? { enable_thinking: false } : {}),
        ...(canDisableBailianThinking && BAILIAN_REASONING_NONE_MODELS.has(endpoint.modelId)
          ? { reasoning_effort: "none" }
          : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!resp.ok) return null;
    const payload = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return null;

    const parsed = extractJsonObject(content);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      ...(parsed as LlmSynthesisCandidate),
      modelProvider: endpoint.provider,
      modelId: endpoint.modelId,
      latencyMs: Math.max(1, Date.now() - startedAt),
    };
  }
}
