export const aidtFeedbackQuadrants = { "有效的地方": "positive", "不顺的地方": "negative", "疑问": "question", "新点子": "idea" } as const;
export function parseAidtFeedbackQuadrants(feedback: string) {
  const result = { positive: "", negative: "", question: "", idea: "", uncategorized: "" };
  let current: keyof typeof result = "uncategorized";
  for (const line of feedback.split(/\r?\n/u)) {
    const match = /^\s*[-+−＋？?✦]?\s*(有效的地方|不顺的地方|疑问|新点子)[：:]\s*(.*)$/u.exec(line);
    if (match) current = aidtFeedbackQuadrants[match[1] as keyof typeof aidtFeedbackQuadrants];
    const text = (match ? match[2] : line)?.trim();
    if (text) result[current] += (result[current] ? "\n" : "") + text;
  }
  return result;
}
