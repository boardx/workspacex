/** One definition shared by the action bar and the live announcement. */
export function isBriefReply(value: string): boolean {
  const text = value.trim();
  return text.length > 0 && text.length <= 24 && !/[\r\n]/.test(text);
}

export function requestsBriefReply(prompt: string): boolean {
  return /(?:只(?:需|要|用)?(?:保留|输出|返回|给出?|回答|回复|说|写)?\s*(?:数字|结果|答案|结论|一句话)|(?:保留|输出|返回)数字即可|简(?:答|短回答|洁回答)|一句话(?:回答|概括)|不要(?:解释|展开)|\b(?:just (?:the )?(?:answer|number|result)|(?:numbers?|digits?|answer) only|no explanation|keep it brief)\b)/i.test(prompt);
}

/** Reject assistant-voiced offers and questions about the user's instructions. */
export function userFollowUps(suggestions: readonly string[]): string[] {
  return [...new Set(suggestions.map((s) => s.trim()).filter((s) => s &&
    !/^(?:你(?:想|希望|需要|要不要|是否需要|可以提供)|您(?:想|希望|需要|是否需要|可以提供)|(?:需要|要不要|是否需要)我|我(?:能|可以|来)(?:帮|为|给)你|(?:请问)?为什么(?:你|您)?(?:要求|让(?:我|助手))|(?:would you like|do you want|can i help|why did you ask)\b)/i.test(s)))];
}
