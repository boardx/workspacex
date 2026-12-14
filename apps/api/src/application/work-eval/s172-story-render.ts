export const storyStrengths = ["hypothesis", "preliminary", "probable", "definitive"] as const;
export type StoryStrength = typeof storyStrengths[number];
export type StoryLine = { text: string; ref: string; strength: StoryStrength };

export function renderStoryLines(lines: readonly StoryLine[], format: string) {
  const rendered = lines.map(({ text }, index) => {
    const line = text.replace(/[\r\n\u2028\u2029]+/gu, " ").trim();
    return format === "slide-outline" && index > 0 ? `- ${line}` : line;
  }).join("\n");
  const claimsLedger = lines.map(({ ref, strength }, sentenceIndex) => ({ sentenceIndex, anchorRef: ref, strength }));
  return { rendered, claimsLedger };
}
