/**
 * Backlog E2 -- pure pattern-based PII scanner for built-in sample documents.
 *
 * Used by `tests/project/sample-project-pii-gate.test.ts` to scan `SAMPLE_DOCUMENTS`.
 * Shape-based (prefers false positives over false negatives) since sample content is seeded
 * verbatim into every new organization.
 */
export type PiiKind = "cn-mobile" | "cn-landline" | "email" | "cn-id-card" | "bank-card";

export interface SamplePiiHit {
  readonly kind: PiiKind;
  readonly match: string;
}

// Use (?<!\d) / (?!\d) for digit boundaries instead of \b, which is unreliable next to CJK characters in JS.
const PATTERNS: readonly (readonly [PiiKind, RegExp])[] = [
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ["cn-id-card", /(?<!\d)\d{17}[\dXx](?!\d)/g],
  ["bank-card", /(?<!\d)\d{16,19}(?!\d)/g],
  // CN mobile number: allows optional spaces or hyphens (138 1234 5678 / 138-1234-5678).
  ["cn-mobile", /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g],
  ["cn-landline", /(?<!\d)0\d{2,3}[\s-]?\d{7,8}(?!\d)/g],
];

export function scanForPii(text: string): readonly SamplePiiHit[] {
  const findings: SamplePiiHit[] = [];
  for (const [kind, re] of PATTERNS) {
    for (const m of text.matchAll(re)) findings.push({ kind, match: m[0] });
  }
  return findings;
}
