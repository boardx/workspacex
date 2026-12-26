// Keep the same fence shape as the editable Fabric journey-map template.
export const journeyMapTemplate = {
  key: "journey-map",
  name: "用户旅程图 (Journey Map)",
  schemaHint: [
    "结合对话中的用户画像和场景，只输出一个可编辑的用户旅程图，不能输出地理地图或图片。",
    "按以下格式替换占位内容，保留标题、编号和中点符号：",
    "```canvas",
    "模板: journey-map",
    ...Array.from({ length: 5 }, (_, i) => `阶段${i + 1}: <阶段名称>`),
    ...["行为", "触点", "痛点", "机会"].flatMap((lane) =>
      Array.from({ length: 5 }, (_, i) => `## ${lane} · 阶段${i + 1}\n- <该阶段的${lane}>`)),
    "```",
  ].join("\n"),
};

export const journeyMapQuestion = "你想生成可编辑的用户旅程图画布，还是展示实际行程的地理路线图？";

// Reuse the guest router's template vocabulary to distinguish a conversion
// from a constraint on the requested journey map.
export function otherCanvasTemplate(target: string) {
  if (/用户画像|人物画像|\bpersona\b/i.test(target)) return "persona";
  if (/同理心地图|empathy\s*map/i.test(target)) return "empathy-map";
  if (/商业模式画布|商业画布|business\s*model\s*canvas|\bbmc\b/i.test(target)) return "bmc";
  if (/\bswot\b|优势劣势分析/i.test(target)) return "swot";
  return null;
}

// "根据用户旅程图生成用户画像" and its reverse share all the nouns.
// Keep the source as context, but match templates against the requested output.
const journeySubject = /旅程|路程图|路线图|journey[-\s]*map/i;
const action = /(?:生成|绘制|制作|创建|做成?|转[成为]|改[成为]|输出|画(?!像|布)|\b(?:create|generate|draw|into)\b)(?!的)/i;
export function localCanvasTarget(prompt: string): string {
  if (!journeySubject.test(prompt)) return prompt;
  // Only a new subject replaces the previous output. "输出中文" and "输出五个阶段"
  // are constraints. Never discard them from the original message sent to the model.
  const [request = ""] = prompt.split(/[，,。；;]\s*(?:请)?(?:不要|不用|无需|别)/, 1);
  const [source = "", ...parts] = request.split(action);
  const formatOnly = /^(?:为|成|一[张个幅份]|结构化|可编辑|可交互|的|\s)*(?:白板画布|画布|白板|便签)(?:[，。！？,.!?]|$)/;
  // In “用户旅程图，输出中文” the named object precedes the first action.
  let target = request.startsWith("输出", source.length) ? source.trim() : "";
  for (const part of parts) {
    const [clause = ""] = part.split(/[，,；;]\s*(?:请)?(?:参考|基于|根据|结合)/, 1);
    const output = clause.trim();
    if (!output) continue;
    if (formatOnly.test(output)) {
      target ||= source.trim();
    } else if (!target || journeySubject.test(output) || otherCanvasTemplate(output) || /(?:图片|插画|海报|配图|报告)(?!格式)/.test(output)) {
      target = output;
    }
  }
  target ||= source.trim() || prompt;
  return target.match(/(?:按|按照|使用)「([^」]+)」模板/)?.[1] ?? target;
}

/** Resolve speech/typing variants only with design evidence. Leave actual routes to the image skill. */
export function localJourneyIntent(prompt: string, history: readonly unknown[]): "canvas" | "clarify" | null {
  const target = localCanvasTarget(prompt);
  const geographic = /地理|自驾|驾车|公交|地铁|骑行|徒步|步行|导航|交通|景点|旅游|公里|(?:到|至)[^，。；,;]{1,20}(?<!用户|客户)(?:路程|路线)图/.test(target);
  if (geographic && /(?:路程|路线)图/.test(target)) return null;
  if (/(?:用户|客户)的?旅程|旅程图画布|journey[-\s]*map/i.test(target)) return "canvas";
  if (!/(?:路程|旅程|路线)图/.test(target) || !(action.test(prompt) || /完善|迭代|更新|优化|补充/.test(prompt))) return null;
  if (geographic) return null;
  const recent = history.slice(-4).flatMap((item) => {
    const message = item as { role?: string; content?: unknown } | null;
    return (message?.role === "user" || message?.role === "assistant") && typeof message.content === "string"
      ? [message.content.slice(0, 2000)] : [];
  });
  const hasUser = /(?:用户|客户)的?(?:路程|路线)图/.test(target);
  const hasCanvas = /画布|白板|便签/.test(target) || /(?:做成|输出)(?:为|成)?可编辑的?(?:画布|白板)/.test(prompt);
  if ((hasUser && hasCanvas) || /用户画像|设计思维|用户体验|同理心地图|用户旅程|用户研究|触点|persona|journey-map/i.test([prompt, ...recent].join("\n"))) {
    return "canvas";
  }
  return hasUser || hasCanvas || /(?:路程|旅程)图/.test(target) ? "clarify" : null;
}
