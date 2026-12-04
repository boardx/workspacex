/** Monochrome PDF fonts preserve the symbol and keycap enclosure. Text
 * extractors omit the optional emoji/text presentation selector. */
export function pdfPresentationText(text: string): string {
  return text.replace(/(\p{Emoji})[\uFE0E\uFE0F]/gu, '$1');
}
