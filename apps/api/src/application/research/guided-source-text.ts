/** PostgreSQL JSONB rejects NUL and lone surrogates. Unicode mode treats
 * each valid surrogate pair as one code point outside the matched range. */
export function normalizeSourceText(text: string): string {
  return text.replace(/[\u0000\uD800-\uDFFF]/gu, "\uFFFD");
}

/** Keep the UTF-16 offsets used by source evidence without cutting a pair. */
export function safeTextEnd(text: string, end: number): number {
  if (end >= text.length) return text.length;
  if (end <= 0) return 0;
  const left = text.charCodeAt(end - 1), right = text.charCodeAt(end);
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff ? end - 1 : end;
}

export function clipSourceText(text: string, limit: number): string {
  return text.slice(0, safeTextEnd(text, limit));
}

/** Keep nominal chunk IDs stable. Both neighbours must use the same actual
 * boundary so the whole code point belongs to exactly one chunk. */
export function sourceChunkBounds(text: string, offset: number, size: number) {
  return { start: safeTextEnd(text, offset), end: safeTextEnd(text, offset + size) };
}
