import { asksToProduce, matchCanvasTemplatesInText, type CanvasTemplateRef } from "./normalize-fence-template-key";
import type { PersonaTemplateFields } from "./persona-summary";

/** A persona must be the deliverable, not just the material for a different task. */
export function requestsPersonaCanvas(input: string, published: readonly CanvasTemplateRef[]): boolean {
  // A pasted discussion may contain questions. Scope intent to its last line only
  // for an explicit generation request referring back to the material above.
  // Format restrictions, negations and competing templates still apply to the full turn.
  const trimmed = input.trimEnd();
  const lastLine = trimmed.slice(trimmed.lastIndexOf("\n") + 1).trimStart();
  const task = /^请?(?:基于|根据|结合)(?:以上|上述|上面)的?(?:讨论|内容|材料|资料|访谈)?[，, \t]*(?:请|帮我)?(?:分别)?生成[^?？]*$/.test(lastLine)
    ? lastLine : input;
  const topic = /用户画像|\b(?:user\s+)?personas?\b/i.exec(task);
  if (!topic) return false;
  const prefix = task.slice(0, topic.index);
  // "画" within "画像" would itself satisfy the shared production verb check.
  if (!asksToProduce(prefix) || /(?:根据|参考|基于|结合|利用|用)\s*(?:已有的?|这些|这份)?$/.test(prefix)) return false;
  const request = input.replace(/(?:不要|不用|无需|不需要)(?:只)?(?:用|输出|生成)?(?:纯)?(?:文字|文本|列表|表格)(?:列表)?/g, "");
  if (/如何|怎么|能否|有哪些|解释|含义|定义|是什么|区别|为什么|问题/.test(task)) return false;
  if (/不要|不用|无需|不需要|(?:(?<!分)别|勿|禁止|不)(?:生成|画)|[只仅](?:输出|返回|要|用|需)?文本/.test(request)) return false;
  if (/纯文本|文字|列表|表格|问卷|报告|文档|大纲|提示词|流程图|脑图|导图|\b(?:markdown|json|pptx?|pdf|docx?|xlsx?|csv|mermaid)\b/i.test(request)) return false;
  if (/\b(?:text|prose|lists?|tables?|tabular|bullets?|paragraphs?|documents?|reports?|slides?|questions?|diagrams?|no|not|never|without|don['’]t|avoid|instead of|rather than)\b/i.test(request)) return false;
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
    // - **姓名**：… / * **姓名：** … / 姓名: **…**
    const match = /^([^:：]{1,84})[:：](.*)$/.exec(line.trim().replace(/^[-*+]\s+/, ""));
    let label = match?.[1]?.trim();
    let value = match?.[2]?.trim();
    if (label?.startsWith("**")) {
      if (label.endsWith("**")) label = label.slice(2, -2).trim();
      else if (value?.startsWith("**")) {
        label = label.slice(2).trim();
        value = value.slice(2).trim();
      }
    }
    // Never join the tail of an incomplete persona to the next person's headers.
    if (!value || !label || !labels.has(label) || values.has(label)
        || headers.has(label) !== (values.size < headers.size)) {
      values.clear();
      continue;
    }
    if (!values.size) start = index;
    values.set(label, value.replace(/^\*\*(.+)\*\*$/, "$1"));
    if (values.size === labels.size) {
      if (/^\s+\S/.test(lines[index + 1] ?? "")) {
        values.clear();
        continue;
      }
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
