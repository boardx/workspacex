import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { InternalInvestigationCandidateInput, InternalInvestigationCandidateOutput } from "@repo/contracts/internal-investigation-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-internal-investigation-candidate/internal-investigation/scripts/organize.cjs";
const { organize } = require(script) as { organize: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const evidence = (issueId: string, relation: string, originRef: string, anchor: string, custody = "documented") =>
  ({ issueId, relation, originRef, anchor, custody, source: source(anchor) });
const a = evidence("access-log", "supports", "one-origin", "L1");
const aCopy = evidence("access-log", "supports", "one-origin", "L2");
const b = evidence("access-log", "contradicts", "another-origin", "L3");
const excluded = evidence("access-log", "supports", "unknown-origin", "L4", "unverified");
const context = evidence("approval-record", "context", "context-origin", "L5");
const plan = { source: source("plan"), investigationId: "fictional", jurisdiction: "US",
  issues: [{ issueId: "access-log", label: "Compare synthetic log records" }, { issueId: "approval-record", label: "Evidence of record" }, { issueId: "missing", label: "Missing evidence" }] };
const evidenceIndex = { source: source("index"), entries: [a, aCopy, b, excluded, context] };
const fixture = { syntheticOnly: true, intent: "organize-investigation-evidence", scope: { projectId: "synthetic", investigationId: "fictional", jurisdiction: "US" }, plan, evidenceIndex };
const run = (changes = {}) => InternalInvestigationCandidateOutput.parse(organize(InternalInvestigationCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact code from the immutable candidate pack", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-internal-investigation/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/organize.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("preserves conflicting documented evidence and avoids counting repeated origins twice", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", sourceRefs: { plan: plan.source, evidenceIndex: evidenceIndex.source },
    matrix: [
      { issueId: "access-log", status: "mixed", eligible: [a, aCopy, b], originCounts: { supporting: 1, contradicting: 1 } },
      { issueId: "approval-record", status: "context-only", eligible: [context] },
      { issueId: "missing", status: "no-eligible-evidence", eligible: [] },
    ],
    recommendedActions: ["review-missing-evidence", "verify-custody", "review-competing-evidence"],
    humanDecisionRequired: true,
  });
});

it("retains restricted provenance for uncertain custody without presenting its position as evidence", () => {
  const row = run().matrix[0]!;
  const { relation: _relation, ...redacted } = excluded;
  expect(row.excludedUnverified).toEqual([redacted]);
  expect(row.eligible).not.toContainEqual(excluded);
});

it("does not turn a one-sided observation into a final finding", () => {
  const result = run({ evidenceIndex: { ...evidenceIndex, entries: [a] } });
  expect(result).toMatchObject({ summary: "pending-human-review", humanDecisionRequired: true, matrix: [
    { status: "supporting-only", originCounts: { supporting: 1, contradicting: 0 } },
    { status: "no-eligible-evidence" }, { status: "no-eligible-evidence" },
  ] });
});

it("withholds rows under another overlay and refuses duplicate or foreign evidence coordinates", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", matrix: [], recommendedActions: ["select-matching-plan"],
  });
  expect(() => run({ evidenceIndex: { ...evidenceIndex, entries: [a, a] } })).toThrow("S118_DUPLICATE_SOURCE_ANCHOR");
  expect(() => run({ evidenceIndex: { ...evidenceIndex, entries: [{ ...a, issueId: "unlisted" }] } }))
    .toThrow("S118_UNINDEXED_EVIDENCE");
});
