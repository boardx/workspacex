// Page titles may change on archive pages. A mismatch calls for checking the
// dated passage, never for substituting the retrieval date as publication date.
export function researchYearWindow(brief: { timeRange: string; goal: string; topic: string }) {
  const explicit = brief.timeRange.trim();
  const range = /(?:^|[^0-9])((?:19|20)\d{2})\s*年?\s*(?:[-–—~～至到]|to\b)\s*((?:19|20)\d{2})(?!\d)/i;
  const match = range.exec(explicit || brief.goal) ?? (!explicit ? range.exec(brief.topic) : null);
  if (match && Number(match[1]) <= Number(match[2])) return [Number(match[1]), Number(match[2])] as const;
  if (/^(?:19|20)\d{2}年?$/.test(explicit)) {
    const year = Number(explicit.slice(0, 4));
    return [year, year] as const;
  }
  return null;
}

export function researchYearSignal(text: string, window: ReturnType<typeof researchYearWindow>, kind: "title" | "quote" = "title") {
  if (!window) return "unknown";
  // In a passage, require an explicit date cue: quantities and product codes
  // like "2026 units" or "GB 2026" do not describe the study period.
  const pattern = kind === "title"
    ? /(?:^|[^\dA-Za-z])((?:19|20)\d{2})(?=年|[\s.,，。:：\-/–—]|$)/g
    : /(?:^|[^\dA-Za-z])((?:19|20)\d{2})(?=年|[-/]\d{1,2}\b)|\b(?:in|since|from|through|during|until|for the year)\s+((?:19|20)\d{2})\b/gi;
  const years = Array.from(text.matchAll(pattern), match => Number(match[1] ?? match[2]));
  if (!years.length) return "unknown";
  return years.some(year => year >= window[0] && year <= window[1]) ? "inRange" : "checkDate";
}

export function researchReferenceIsIndex(url: string) {
  try {
    const { pathname, search } = new URL(url);
    return (pathname === "/" && !search) || /^\/(newspaper|archive|index\.(html?|php))\/?$/i.test(pathname)
      && !new URLSearchParams(search).has("id");
  } catch { return false; }
}
