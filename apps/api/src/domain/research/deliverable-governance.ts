/**
 * User Research Rounds 17-18: Executive Research Deliverable Packager (Markdown Deck,
 * Stakeholder One-Pager, Safe CSV Evidence Matrix, SHA-256 Archive Manifest) and
 * Research Privacy / Consent / PII Governance Gate.
 */
import { createHash } from "node:crypto";

export interface DeliverableFinding {
  readonly title: string;
  readonly confidence: "high" | "medium" | "low" | "insufficient";
  readonly quote: string;
  readonly source: string;
}

export interface DeliverableInput {
  readonly studyTitle: string;
  readonly executiveSummary: string;
  readonly containsSimulatedEvidence: boolean;
  readonly findings: readonly DeliverableFinding[];
  readonly recommendations: readonly string[];
}

export interface ResearchDeliverableBundle {
  readonly markdownDeck: string;
  readonly stakeholderOnePager: string;
  readonly evidenceCsv: string;
  readonly manifestJson: string;
  readonly sha256: string;
}

function sanitizeCsv(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Round 17: Build deterministic, formula-safe, simulated-aware executive research deliverable bundle. */
export function buildResearchDeliverableBundle(input: DeliverableInput): ResearchDeliverableBundle {
  const deckLines: string[] = [`# ${input.studyTitle}`, ""];
  if (input.containsSimulatedEvidence) {
    deckLines.push(
      "> **Simulated Evidence Notice**: This study includes simulated digital expert evidence. Validate high-stakes decisions with real user samples.",
      "",
    );
  }
  deckLines.push("## Executive Summary", "", input.executiveSummary, "");
  if (input.findings.length > 0) {
    deckLines.push("## Key Findings", "");
    input.findings.forEach((f, idx) => {
      deckLines.push(`### ${idx + 1}. ${f.title} (${f.confidence} confidence)`, "", `> "${f.quote}" — ${f.source}`, "");
    });
  }
  if (input.recommendations.length > 0) {
    deckLines.push("## Recommended Actions", "");
    input.recommendations.forEach((rec, idx) => {
      deckLines.push(`${idx + 1}. ${rec}`);
    });
    deckLines.push("");
  }
  const markdownDeck = deckLines.join("\n").trim() + "\n";

  const onePagerParts = [
    `# ${input.studyTitle} — Executive One-Pager`,
    input.executiveSummary,
    ...input.findings.slice(0, 3).map((f) => `- **${f.title}** (${f.confidence}): ${f.source}`),
    ...input.recommendations.slice(0, 3).map((r) => `- Action: ${r}`),
  ];
  const stakeholderOnePager = onePagerParts.join("\n").slice(0, 1950);

  const csvHeader = ["finding", "confidence", "quote", "source"].map(sanitizeCsv).join(",");
  const csvRows = input.findings.map((f) => [f.title, f.confidence, f.quote, f.source].map(sanitizeCsv).join(","));
  const evidenceCsv = `${[csvHeader, ...csvRows].join("\n")}\n`;

  const sha256 = createHash("sha256")
    .update(markdownDeck)
    .update("\n---\n")
    .update(evidenceCsv)
    .digest("hex");

  const manifestJson = JSON.stringify({
    studyTitle: input.studyTitle,
    containsSimulatedEvidence: input.containsSimulatedEvidence,
    findingCount: input.findings.length,
    recommendationCount: input.recommendations.length,
    sha256,
  }, null, 2);

  return {
    markdownDeck,
    stakeholderOnePager,
    evidenceCsv,
    manifestJson,
    sha256,
  };
}

export interface PrivacyParticipantRecord {
  readonly id: string;
  readonly consentedForAiAnalysis: boolean;
  readonly text: string;
}

export interface RedactedParticipantRecord {
  readonly id: string;
  readonly redactedText: string;
  readonly redactions: number;
}

export interface ResearchPrivacyAuditResult {
  readonly eligibleRecords: readonly RedactedParticipantRecord[];
  readonly excludedOptOutIds: readonly string[];
  readonly totalRedactions: number;
  readonly exportAllowed: boolean;
  readonly auditSummary: {
    readonly consentedCount: number;
    readonly excludedOptOutCount: number;
    readonly redactionKinds: readonly string[];
  };
}

const PII_RULES: ReadonlyArray<{ kind: string; pattern: RegExp; replacement: string }> = [
  { kind: "EMAIL", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, replacement: "[EMAIL]" },
  { kind: "PAYMENT_CARD", pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g, replacement: "[PAYMENT_CARD]" },
  { kind: "ID_NUMBER", pattern: /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g, replacement: "[ID_NUMBER]" },
  { kind: "PHONE", pattern: /(?:\+?\d{1,3}[-\s])?(?:1[3-9]\d{9}|\d{3}[-\s]\d{3,4}[-\s]\d{4})\b/g, replacement: "[PHONE]" },
];

/** Round 18: Research Privacy, Consent & Multi-Pattern CN/EN PII Governance Gate. */
export function auditResearchPrivacyCompliance(
  participants: readonly PrivacyParticipantRecord[],
): ResearchPrivacyAuditResult {
  const eligibleRecords: RedactedParticipantRecord[] = [];
  const excludedOptOutIds: string[] = [];
  const redactionKindsSet = new Set<string>();
  let totalRedactions = 0;

  for (const p of participants) {
    if (!p.consentedForAiAnalysis) {
      excludedOptOutIds.push(p.id);
      continue;
    }
    let redacted = p.text;
    let count = 0;
    for (const rule of PII_RULES) {
      redacted = redacted.replace(rule.pattern, () => {
        count++;
        totalRedactions++;
        redactionKindsSet.add(rule.kind);
        return rule.replacement;
      });
    }
    eligibleRecords.push({ id: p.id, redactedText: redacted, redactions: count });
  }

  return {
    eligibleRecords,
    excludedOptOutIds,
    totalRedactions,
    exportAllowed: eligibleRecords.length > 0,
    auditSummary: {
      consentedCount: eligibleRecords.length,
      excludedOptOutCount: excludedOptOutIds.length,
      redactionKinds: [...redactionKindsSet].sort(),
    },
  };
}
