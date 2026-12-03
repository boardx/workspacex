export function interviewQuestionColumns(adopted: string, source: "outline" | "reply" = "outline") {
  const primary: string[] = [];
  const followups: string[] = [];
  let current = primary;
  for (const raw of adopted.split(/\r?\n/u)) {
    const line = raw.trim().replace(/^(?:[-*•]\s+|\d+[.、)）]\s*)/u, "");
    if (!line) continue;
    const heading = line.replace(/^#{1,6}\s+/u, "").replace(/^(?:\*\*|__)(.*)(?:\*\*|__)$/u, "$1");
    const match = /^(?:【|\[)?(主要问题|扩展问题|次要问题|可选追问|追问)(?:】|\])?(?:[：:]\s*(.*))?$/u.exec(heading);
    if (source === "reply" && !match && (line === raw.trim() || !/[？?]$/u.test(line))) continue;
    if (match) current = match[1] === "主要问题" ? primary : followups;
    const question = (match ? match[2] ?? "" : line).replace(/^\d+[.、)）]\s*/u, "");
    if (question) current.push(question);
  }
  return [{ label: "主要问题", items: primary }, { label: "扩展问题", items: followups }];
}

/** Recognize only an explicit equal-size request. Compound editing instructions stay with the interpreter. */
export function requestedInterviewGroupSize(message: string) {
  const match = /^(?:请)?(?:把|将)?主要问题(?:和|与|、)扩展问题(?:都要有?|都需有?|各要有?|各有?|分别要有?)([1-5一二三四五])(?:条|个|道|题)(?:问题)?(?:[,，。]?(?:每组)?(?:序号|编号)?(?:都|均)?(?:是)?(?:分别)?从[1一]开始(?:编号|排列)?)?[。！!]?$/u.exec(message.replace(/\s+/gu, ""));
  if (!match) return;
  return Number(match[1]) || "一二三四五".indexOf(match[1]!) + 1;
}

/** A request for a starter outline, without additional editing instructions. */
export function requestsInterviewOutline(value: string) {
  return /^(?:请)?(?:帮我|帮我们|你帮我|你帮我们|请你)?(?:根据(?:访谈)?(?:主题|目标))?(?:拟|拟定|推理|生成|想)(?:几个|一些|一份)?(?:访谈)?(?:问题|提纲)?[。！!]?$/u.test(value.trim());
}
