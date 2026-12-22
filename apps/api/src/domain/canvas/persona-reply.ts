import { asksToProduce, matchCanvasTemplatesInText, type CanvasTemplateRef } from "./normalize-fence-template-key";
import type { PersonaTemplateFields } from "./persona-summary";

/** A persona must be the deliverable, not just the material for a different task. */
export function requestsPersonaCanvas(input: string, published: readonly CanvasTemplateRef[]): boolean {
  const topic = /用户画像|\b(?:user\s+)?personas?\b/i.exec(input);
  if (!topic || !asksToProduce(input) || !asksToProduce(input.slice(0, topic.index))) return false;
  if (/如何|怎么|能否|分析方法|有哪些|的区别|是什么/.test(input)) return false;
  if (/不要|不用|无需|不需要|别生成|纯文本|文字|纯文|列表|表格|问卷|报告|文档|大纲|提示词|\b(?:markdown|json|pptx?|pdf|docx?|xlsx?|csv)\b/i.test(input)) return false;
  const named = matchCanvasTemplatesInText(input, published);
  return named.length === 1 && named[0] === "persona";
}

/**
 * Some providers reply with a Markdown list per persona even with a canvas example.
 * Only wrap complete, unambiguous records from this turn's published schema. Preserve
 * surrounding headings, provenance, qualifiers and any unrelated text verbatim.
 */
export function recoverPersonaCanvases(text: string, template: PersonaTemplateFields): string {
  if (text.includes("```") || text.includes("~~~") || !template.fields.length || !template.sections.length) return text;
  const labels = new Set([...template.fields, ...template.sections]);
  if (labels.size !== template.fields.length + template.sections.length) return text;
  const lines = text.split("\n");
  const out: string[] = [];
  const values = new Map<string, string>();
  let copied = 0;
  let start = 0;
  const headers = new Set(template.fields);
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    // - **姓名**：… / * **姓名：** … / 姓名: …
    const match = /^(?:[-*+]\s+)?(?:\*\*)?([^:：*]{1,80}?)(?:\*\*)?\s*[:：]\s*(?:\*\*)?(.+)$/.exec(line.trim());
    const label = match?.[1]?.trim();
    // Never join the tail of an incomplete persona to the next person's headers.
    if (!match || !label || !labels.has(label) || values.has(label)
        || headers.has(label) !== (values.size < headers.size)) {
      values.clear();
      continue;
    }
    if (!values.size) start = index;
    values.set(label, match[2]!.trim());
    if (values.size === labels.size) {
      if (copied < start) out.push(lines.slice(copied, start).join("\n"));
      out.push("```canvas", "模板: persona");
      for (const field of template.fields) out.push(field + ": " + values.get(field));
      for (const section of template.sections) out.push("## " + section, "- " + values.get(section));
      out.push("```");
      copied = index + 1;
      values.clear();
    }
  }
  return copied ? [...out, ...lines.slice(copied)].join("\n") : text;
}
