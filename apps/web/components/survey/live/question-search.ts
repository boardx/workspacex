import type { SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";

export function canonical(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function terms(value: string) {
  return canonical(value).split(" ").filter(Boolean);
}

export function outlineSearch(search: string) {
  const tokens = terms(search);
  return (item: Question, chapter: string): string | undefined => {
    if (!tokens.length) return "";
    const fields = [
      item.title, chapter, String(item.order), item.config?.description, ...item.options,
      ...[...(item.config?.rows ?? []), ...(item.config?.fields ?? [])].map(row => row.label),
      ...(item.config?.cascadePaths ?? []).map(path => path.join(" ")),
    ];
    const normalized = fields.map(field => field && canonical(field));
    let hint = "";
    for (const token of tokens) {
      const range = /^[q#](\d+)(?:[-–—~][q#]?(\d+))?$/.exec(token);
      if (range) {
        if (item.order < Number(range[1]) || item.order > Number(range[2] ?? range[1])) return;
      } else {
        const at = normalized.findIndex(part => part?.includes(token));
        if (at < 0) return;
        if (at > 2 && !hint) hint = fields[at] ?? "";
      }
    }
    return hint;
  };
}

export function duplicateTitles(questions: Question[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { title } of questions) {
    const key = canonical(title);
    if (key && seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}
