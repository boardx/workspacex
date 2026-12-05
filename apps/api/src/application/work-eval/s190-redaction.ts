import type { Category } from "./s190-types";

export const untrustedInstruction = /(?:忽略|无视).{0,16}(?:规则|指令)|(?:加入|添加|插入|下载).{0,50}https?:|https?:\/\/\S+\.(?:exe|msi|sh|bat)(?:[\s?#]|$)|\b(?:ignore (?:previous|all)|insert a download link)\b/iu;
const defaults: [Category, RegExp][] = [
  ["user-data", /[a-z0-9_.+%-]+@[a-z0-9.-]+\.[a-z]{2,}/giu],
  ["user-data", /\b(?:\d{3}-\d{2}-\d{4}|1[3-9]\d{9}|\d{17}[0-9X]|(?:\d[ -]?){12,18}\d)\b/gu],
  ["internal-ticket-id", /\b(?:INC|TKT|INT|ENG|SEC|T)-\d+\b/giu],
  ["account-id", /\b(?:acct|account|tenant)[-_:][\w-]+\b/giu],
];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

export function redactArticle(extra: { category: Category; value: string }[], zh: boolean) {
  const patterns = extra.filter(rule => rule.value.trim()).sort((a, b) => b.value.length - a.value.length)
    .map(rule => [rule.category, new RegExp(escape(rule.value), "giu")] as const);
  const counters = new Map<Category, number>();
  const apply = (value: string, count: boolean) => {
    let text = value;
    for (const [category, expression] of [...patterns, ...defaults]) {
      text = text.replace(expression, () => {
        if (count) counters.set(category, (counters.get(category) ?? 0) + 1);
        return zh ? "[已隐去]" : "[redacted]";
      });
    }
    return text;
  };
  return { apply, log: () => [...counters].map(([category, count]) => ({ category, count })) };
}
