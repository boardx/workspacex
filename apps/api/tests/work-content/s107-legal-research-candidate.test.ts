import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { LegalResearchCandidateInput, LegalResearchCandidateOutput } from "@repo/contracts/legal-research-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-legal-research-candidate/legal-research/scripts/check.cjs";
const { checkCoverage } = require(script) as { checkCoverage: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const record = (issueId: string, blockId: string, overrides = {}) => ({
  issueId, source: source(blockId), jurisdiction: "US", kind: "rule-record", position: "supports",
  anchor: { blockId, quote: `Synthetic record ${blockId}.` }, effectiveFrom: "2026-01-01", effectiveUntil: null,
  ...overrides,
});
const a = record("notice", "L1", { effectiveFrom: "2026-11-30", effectiveUntil: "2026-11-30" });
const b = record("notice", "L2", { kind: "decision-record", position: "opposes" });
const foreign = record("term", "foreign", { jurisdiction: "CN" });
const future = record("term", "future", { effectiveFrom: "2026-12-01" });
const expired = record("term", "expired", { effectiveUntil: "2026-11-29" });
const researchPlan = { source: source("plan"), jurisdiction: "US", issues: [
  { issueId: "notice", requiredKinds: ["rule-record", "decision-record"] },
  { issueId: "term", requiredKinds: ["rule-record"] },
] };
const corpus = { source: source("corpus"), records: [a, b, foreign, future, expired] };
const fixture = { syntheticOnly: true, intent: "check-closed-corpus-research-evidence", scope: { projectId: "synthetic-p", jurisdiction: "US", asOf: "2026-11-30" }, researchPlan, corpus };
const run = (changes = {}) => LegalResearchCandidateOutput.parse(checkCoverage(LegalResearchCandidateInput.parse({ ...fixture, ...changes })));

it("matches the exact packaged implementation", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-legal-research/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/check.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("includes the declared effective boundary and shows conflicting positions without picking a winner", () => {
  const result = run();
  expect(result).toMatchObject({
    summary: "pending-human-review",
    evidence: { researchPlan: researchPlan.source, corpus: corpus.source },
    issueMatrix: [
      { issueId: "notice", status: "conflicting-positions", missingKinds: [], citations: [
        { position: "supports", anchor: a.anchor }, { position: "opposes", anchor: b.anchor },
      ] },
      { issueId: "term", status: "coverage-gap" },
    ],
    unknownIssueIds: ["notice", "term"], humanDecisionRequired: true,
    riskFlags: ["corpus-gap", "conflicting-positions"],
  });
});

it("does not count or quote foreign, future, or expired material", () => {
  const row = run().issueMatrix[1];
  expect(row).toMatchObject({
    status: "coverage-gap", missingKinds: ["rule-record"], citations: [],
    excluded: [
      { source: foreign.source, blockId: "foreign", reason: "other-jurisdiction" },
      { source: future.source, blockId: "future", reason: "outside-as-of-window" },
      { source: expired.source, blockId: "expired", reason: "outside-as-of-window" },
    ],
  });
  expect(row?.excluded.every(item => !("quote" in item))).toBe(true);
});

it("keeps full synthetic coverage pending human research review", () => {
  const compatible = { ...b, position: "context" };
  const result = run({ researchPlan: { ...researchPlan, issues: [researchPlan.issues[0]!] }, corpus: { ...corpus, records: [a, compatible] } });
  expect(result).toMatchObject({
    summary: "pending-human-review", issueMatrix: [{ status: "coverage-complete" }],
    validation: { allIssueChecklistsCovered: true }, humanDecisionRequired: true,
  });
});

it("blocks a wrong overlay and rejects duplicate or backwards-dated evidence", () => {
  const blocked = run({ scope: { ...fixture.scope, jurisdiction: "CN" } });
  expect(blocked).toMatchObject({ summary: "blocked-overlay", recommendedActions: ["select-matching-research-plan"] });
  expect(blocked.issueMatrix.every(row => row.citations.length === 0 && row.excluded.length === 0)).toBe(true);
  expect(() => run({ corpus: { ...corpus, records: [a, a] } })).toThrow("S107_DUPLICATE_EVIDENCE_ANCHOR");
  expect(() => run({ corpus: { ...corpus, records: [{ ...a, effectiveUntil: "2026-11-29" }] } }))
    .toThrow("S107_INVALID_EVIDENCE_WINDOW");
});
