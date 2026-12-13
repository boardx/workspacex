/**
 * User Research 20-Round Test-First Suite — Rounds 17-18 (Executive Research Deliverable
 * Packager with SHA-256 Integrity & Research Privacy / Consent / PII Governance Gate).
 *
 * 11 concrete test cases per round (22 total) — run RED first, then implemented to GREEN.
 */
import { describe, expect, it } from "vitest";
import {
  auditResearchPrivacyCompliance,
  buildResearchDeliverableBundle,
} from "../../src/domain/research/deliverable-governance";

describe("Round 17 (11 issues): Executive Research Deliverable Packager & Integrity", () => {
  const bundle = buildResearchDeliverableBundle({
    studyTitle: "Q3 Enterprise Onboarding User Research",
    executiveSummary: "Enterprise teams lose 3+ hours on RBAC setup; templates cut setup time by 70%.",
    containsSimulatedEvidence: true,
    findings: [
      { title: "RBAC friction", confidence: "high", quote: "Permission setup takes three hours.", source: "Interview #1" },
      { title: "Export need", confidence: "medium", quote: "=HYPERLINK(\"http://evil\",\"click\")", source: "Survey #2" },
    ],
    recommendations: ["Ship role templates in Q3", "Add one-click BibTeX & SRT exports"],
  });

  it("R17-01: generates Executive Markdown Deck with study title and summary", () => {
    expect(bundle.markdownDeck).toContain("# Q3 Enterprise Onboarding User Research");
    expect(bundle.markdownDeck).toContain("templates cut setup time by 70%");
  });

  it("R17-02: includes explicit simulated-evidence disclosure banner when containsSimulatedEvidence=true", () => {
    expect(bundle.markdownDeck).toContain("Simulated Evidence Notice");
  });

  it("R17-03: omits simulated-evidence banner when containsSimulatedEvidence=false", () => {
    const realOnly = buildResearchDeliverableBundle({
      studyTitle: "Real Study",
      executiveSummary: "Summary",
      containsSimulatedEvidence: false,
      findings: [],
      recommendations: [],
    });
    expect(realOnly.markdownDeck).not.toContain("Simulated Evidence Notice");
  });

  it("R17-04: generates Stakeholder One-Pager within concise executive budget (< 2000 chars)", () => {
    expect(bundle.stakeholderOnePager.length).toBeGreaterThan(50);
    expect(bundle.stakeholderOnePager.length).toBeLessThan(2000);
  });

  it("R17-05: neutralizes spreadsheet formula injection in CSV Evidence Matrix", () => {
    expect(bundle.evidenceCsv).toContain("'=HYPERLINK");
  });

  it("R17-06: includes all findings and recommendations in Markdown Deck", () => {
    expect(bundle.markdownDeck).toContain("RBAC friction");
    expect(bundle.markdownDeck).toContain("Ship role templates in Q3");
  });

  it("R17-07: computes deterministic 64-char SHA-256 integrity hash over canonical bundle", () => {
    expect(bundle.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("R17-08: produces identical SHA-256 hash on identical input (deterministic)", () => {
    const second = buildResearchDeliverableBundle({
      studyTitle: "Q3 Enterprise Onboarding User Research",
      executiveSummary: "Enterprise teams lose 3+ hours on RBAC setup; templates cut setup time by 70%.",
      containsSimulatedEvidence: true,
      findings: [
        { title: "RBAC friction", confidence: "high", quote: "Permission setup takes three hours.", source: "Interview #1" },
        { title: "Export need", confidence: "medium", quote: "=HYPERLINK(\"http://evil\",\"click\")", source: "Survey #2" },
      ],
      recommendations: ["Ship role templates in Q3", "Add one-click BibTeX & SRT exports"],
    });
    expect(second.sha256).toBe(bundle.sha256);
  });

  it("R17-09: changes SHA-256 hash when finding content changes", () => {
    const mutated = buildResearchDeliverableBundle({
      studyTitle: "Q3 Enterprise Onboarding User Research",
      executiveSummary: "Different summary.",
      containsSimulatedEvidence: true,
      findings: [],
      recommendations: [],
    });
    expect(mutated.sha256).not.toBe(bundle.sha256);
  });

  it("R17-10: strips internal system IDs / debug tokens from deliverable output", () => {
    expect(bundle.markdownDeck).not.toMatch(/org-[a-z0-9]{12,}/);
  });

  it("R17-11: includes valid JSON archive manifest with findingCount and recommendationCount", () => {
    const manifest = JSON.parse(bundle.manifestJson) as { findingCount: number; recommendationCount: number; sha256: string };
    expect(manifest.findingCount).toBe(2);
    expect(manifest.recommendationCount).toBe(2);
    expect(manifest.sha256).toBe(bundle.sha256);
  });
});

describe("Round 18 (11 issues): Research Privacy, Consent & PII Governance Gate", () => {
  const participants = [
    { id: "p1", consentedForAiAnalysis: true, text: "Reach me at alice@acme.com or 13812345678 regarding onboarding." },
    { id: "p2", consentedForAiAnalysis: false, text: "Weber opted out of AI analysis — do not include this quote." },
    { id: "p3", consentedForAiAnalysis: true, text: "My ID is 110101199003071234 and card 4532-1234-5678-9012." },
  ];

  const audit = auditResearchPrivacyCompliance(participants);

  it("R18-01: excludes participants who opted out of AI analysis (consentedForAiAnalysis=false)", () => {
    expect(audit.eligibleRecords.map((r) => r.id)).toEqual(["p1", "p3"]);
    expect(audit.excludedOptOutIds).toEqual(["p2"]);
  });

  it("R18-02: ensures opted-out participant text never appears in eligible output", () => {
    const joined = audit.eligibleRecords.map((r) => r.redactedText).join("\n");
    expect(joined).not.toContain("Weber opted out");
  });

  it("R18-03: redacts email addresses with [EMAIL]", () => {
    expect(audit.eligibleRecords[0]?.redactedText).toContain("[EMAIL]");
    expect(audit.eligibleRecords[0]?.redactedText).not.toContain("alice@acme.com");
  });

  it("R18-04: redacts Chinese mobile phone numbers with [PHONE]", () => {
    expect(audit.eligibleRecords[0]?.redactedText).toContain("[PHONE]");
    expect(audit.eligibleRecords[0]?.redactedText).not.toContain("13812345678");
  });

  it("R18-05: redacts 18-digit Chinese national ID numbers with [ID_NUMBER]", () => {
    expect(audit.eligibleRecords[1]?.redactedText).toContain("[ID_NUMBER]");
    expect(audit.eligibleRecords[1]?.redactedText).not.toContain("110101199003071234");
  });

  it("R18-06: redacts payment card numbers with [PAYMENT_CARD]", () => {
    expect(audit.eligibleRecords[1]?.redactedText).toContain("[PAYMENT_CARD]");
    expect(audit.eligibleRecords[1]?.redactedText).not.toContain("4532-1234-5678-9012");
  });

  it("R18-07: reports exact totalRedactions count across eligible records", () => {
    expect(audit.totalRedactions).toBe(4);
  });

  it("R18-08: marks exportAllowed=true when at least 1 consented record exists and zero unredacted PII remains", () => {
    expect(audit.exportAllowed).toBe(true);
  });

  it("R18-09: marks exportAllowed=false when ALL participants opted out", () => {
    const allOptOut = auditResearchPrivacyCompliance([
      { id: "p1", consentedForAiAnalysis: false, text: "Private" },
    ]);
    expect(allOptOut.exportAllowed).toBe(false);
    expect(allOptOut.eligibleRecords).toHaveLength(0);
  });

  it("R18-10: redacts US/international phone formats cleanly", () => {
    const us = auditResearchPrivacyCompliance([
      { id: "p4", consentedForAiAnalysis: true, text: "Call +1-415-555-0199 anytime" },
    ]);
    expect(us.eligibleRecords[0]?.redactedText).toContain("[PHONE]");
    expect(us.eligibleRecords[0]?.redactedText).not.toContain("415-555-0199");
  });

  it("R18-11: emits structured auditSummary with consentedCount, excludedOptOutCount, and redactionKinds", () => {
    expect(audit.auditSummary.consentedCount).toBe(2);
    expect(audit.auditSummary.excludedOptOutCount).toBe(1);
    expect(audit.auditSummary.redactionKinds).toContain("EMAIL");
    expect(audit.auditSummary.redactionKinds).toContain("PHONE");
  });
});
