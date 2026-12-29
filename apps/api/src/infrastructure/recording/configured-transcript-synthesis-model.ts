import type {
  LlmSynthesisCandidate,
  TranscriptSynthesisModelPort,
} from "../../application/recording/personal-transcription-synthesis";
import { readModelProviderConfig } from "../agent-run/configured-model-provider";
import { resolveDeepAgentModel } from "../agent/pg-default-agent-repository";

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return JSON.parse(candidate.slice(start, end + 1));
}

export class ConfiguredTranscriptSynthesisModel implements TranscriptSynthesisModelPort {
  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  private resolveEndpoint(): {
    readonly baseUrl: string;
    readonly apiKey: string;
    readonly modelId: string;
  } | null {
    const cfg = readModelProviderConfig(this.env);
    if (!cfg.baseUrl || cfg.provider === "loopback") return null;
    const isLocalHost = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(cfg.baseUrl);
    if (!cfg.apiKey && !isLocalHost) return null;
    const dedicatedModel = (this.env.KERNEL_TRANSCRIPT_SYNTHESIS_MODEL_ID ?? "").trim();
    const fallbackModel =
      (this.env.KERNEL_MODEL_ID ?? "").trim() || resolveDeepAgentModel(this.env).modelId;
    const modelId = dedicatedModel || fallbackModel;
    if (!modelId || modelId === "default") return null;
    return { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, modelId };
  }

  isAvailable(): boolean {
    return this.resolveEndpoint() !== null;
  }

  async synthesize(
    input: Parameters<TranscriptSynthesisModelPort["synthesize"]>[0],
  ): Promise<LlmSynthesisCandidate | null> {
    const endpoint = this.resolveEndpoint();
    if (!endpoint || input.segments.length === 0) return null;

    const segmentLines = input.segments
      .map((s) => `[${s.segmentId}] (${Math.floor(s.startMs / 1000)}s) ${s.speaker}: ${s.text}`)
      .join("\n");

    const langHint =
      input.locale === "zh-CN"
        ? "请使用简体中文输出所有文本字段。"
        : "Respond in concise English for all text fields.";

    const skillHint = input.skillName
      ? `\nAlso synthesize "skillMarkdown" applying the WorkspaceX Skill "${input.skillName}"${input.skillInstructions ? ` (${input.skillInstructions.slice(0, 600)})` : ""}, citing [MM:SS] timestamps.`
      : "";

    const systemPrompt = [
      "You are WorkspaceX's Realtime & Post-Meeting Audio Intelligence Engine.",
      langHint,
      "Return ONLY valid JSON with shape:",
      '{"oneLineDigest":"...","bullets":[{"text":"...","segmentId":"seg-1","owner":"..."}],"decisions":[...],"actionItems":[...],"risks":[...],"openQuestions":[...],"skillMarkdown":"..."}',
      "CRITICAL RULE: Every item in bullets, decisions, actionItems, risks, and openQuestions MUST cite an exact segmentId from the input (e.g. seg-1). Never invent segmentIds.",
      skillHint,
    ].join("\n");

    const userPrompt = `Title: ${input.title}\nMode: ${input.mode}\nTemplate: ${input.templateId}\n\nFinalized Transcript Segments:\n${segmentLines}`;

    const headers: Record<string, string> = { "content-type": "application/json" };
    if (endpoint.apiKey) {
      headers.authorization = `Bearer ${endpoint.apiKey}`;
    }

    const resp = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        model: endpoint.modelId,
        temperature: 0.2,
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
    return parsed as LlmSynthesisCandidate;
  }
}
