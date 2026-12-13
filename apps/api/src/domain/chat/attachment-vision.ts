/**
 * #1560 · P1 -- pure domain logic for image attachment vision understanding: VLM prompt
 * protocol, reply parser, and markdown composer.
 *
 * Kept in `domain/` rather than `infrastructure/` so prompt structure, parsing, and output
 * formatting are deterministic and unit-testable without HTTP/provider details. The Bailian
 * adapter only sends `VISION_PROMPT` and returns raw text (`infrastructure/chat/bailian-vision-extractor.ts`).
 *
 * ⚠ Honesty boundary (never fabricate model output):
 *   - If markers are missing, do not guess a transcript — put the full reply under description
 *     and state that the model did not follow the expected structure.
 *   - Output markdown explicitly states the generating model ID and that the text is model
 *     transcription/description rather than deterministic OCR.
 */

/** Two structural markers shared by prompt and parser (single source of truth). */
export const VISION_TRANSCRIPT_MARKER = "【图中文字】";
export const VISION_DESCRIPTION_MARKER = "【视觉描述】";

/**
 * Prompt sent to the VLM. Requests a two-section structured reply and explicitly instructs
 * the model to mark illegible text rather than guessing (hallucinated text in context is worse
 * than an empty transcript).
 */
export const VISION_PROMPT = [
  "请阅读这张图片，并严格按以下两段格式作答，不要添加其它标题或解释：",
  `${VISION_TRANSCRIPT_MARKER}`,
  "逐字转录图中出现的所有文字（保持原语言、原顺序，可用换行区分行/块）。图中没有文字就写「（无文字）」。",
  "看不清或不确定的字，写「（不清）」占位，不要猜测补全。",
  `${VISION_DESCRIPTION_MARKER}`,
  "描述图片的视觉内容：这是什么类型的图（截图/照片/图表/示意图…）、画面里有什么、结构与关键信息。",
  "只描述你真的看到的内容，不要推测图片的来源或用途。",
].join("\n");

export interface VisionReply {
  /** Model-provided text transcript section, or `null` if markers were absent (never guessed). */
  readonly transcript: string | null;
  /** Visual description section, or the full raw reply when markers were absent. */
  readonly description: string;
}

/** Splits raw VLM reply into `{ transcript, description }`; falls back cleanly if markers are missing. */
export function parseVisionReply(raw: string): VisionReply {
  const text = raw.trim();
  const tIdx = text.indexOf(VISION_TRANSCRIPT_MARKER);
  const dIdx = text.indexOf(VISION_DESCRIPTION_MARKER);
  if (tIdx === -1 || dIdx === -1 || dIdx < tIdx) {
    return { transcript: null, description: text };
  }
  const transcript = text.slice(tIdx + VISION_TRANSCRIPT_MARKER.length, dIdx).trim();
  const description = text.slice(dIdx + VISION_DESCRIPTION_MARKER.length).trim();
  return { transcript, description };
}

export interface VisionMarkdownInput {
  /** Real model ID (including version, e.g. `qwen-vl-max`) recorded verbatim in the output. */
  readonly modelId: string;
  readonly reply: VisionReply;
}

/**
 * Composes persisted markdown with a fixed structure: provenance note + text transcript +
 * visual description. Empty sections explicitly state the model gave no output.
 */
export function composeVisionMarkdown(input: VisionMarkdownInput): string {
  const { modelId, reply } = input;
  const transcript = reply.transcript === null
    ? "（模型未按约定结构回复，转录与描述未分离，全文见下节）"
    : (reply.transcript.trim() === "" ? "（模型未给出）" : reply.transcript.trim());
  const description = reply.description.trim() === "" ? "（模型未给出）" : reply.description.trim();
  return [
    "# 图片视觉理解",
    "",
    `> 由视觉模型 \`${modelId}\` 生成：以下是**模型的转录与描述**，不是确定性文本抽取，可能有误。`,
    "",
    "## 图中文字转录",
    "",
    transcript,
    "",
    "## 视觉内容描述",
    "",
    description,
    "",
  ].join("\n");
}
