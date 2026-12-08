export type BodyUnit = "cjk-chars" | "words";
export function bodyLength(text: string, unit: BodyUnit): number;
export function splitSentences(text: string): string[];
export function briefSections(draft: unknown): Record<string, string[]>;
export function measureBrief(draft: unknown, unit: BodyUnit): {
  bodyLength: number;
  bodyUnit: BodyUnit;
  blufChars: number;
  countsBySection: Record<string, number>;
};
