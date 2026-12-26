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

/** Resolve speech/typing variants only with design evidence. Leave actual routes to the image skill. */
export function localJourneyIntent(prompt: string, history: readonly unknown[]): "canvas" | "clarify" | null {
  if (/(?:用户|客户)旅程|旅程图画布|journey\s*map/i.test(prompt)) return "canvas";
  if (!/(?:路程|旅程|路线)图/.test(prompt) || !/(?:生成|画|绘制|制作|创建|做|转成|改成|输出)/.test(prompt)) return null;
  if (/地理|自驾|驾车|公交|骑行|徒步|步行|导航|交通|景点|旅游|公里|从.{1,20}到.{1,20}的(?:路程|路线)图/.test(prompt)) return null;
  const recent = history.slice(-4).flatMap((item) => {
    const message = item as { role?: string; content?: unknown } | null;
    return (message?.role === "user" || message?.role === "assistant") && typeof message.content === "string"
      ? [message.content.slice(0, 2000)] : [];
  });
  const hasUser = /(?:用户|客户)的?(?:路程|路线)图/.test(prompt);
  const hasCanvas = /画布|白板|便签/.test(prompt);
  if ((hasUser && hasCanvas) || /用户画像|设计思维|用户体验|同理心地图|用户旅程|用户研究|触点|persona|journey-map/i.test([prompt, ...recent].join("\n"))) {
    return "canvas";
  }
  return hasUser || hasCanvas || /(?:路程|旅程)图/.test(prompt) ? "clarify" : null;
}
