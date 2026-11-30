import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SynthesisMapCandidateInput, SynthesisMapCandidateOutput } from "../src/synthesis-map-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-synthesis-map-candidate/knowledge-synthesis-review/scripts/map.cjs";
const { buildSynthesisMap } = require(script) as { buildSynthesisMap: (input: unknown) => unknown };
const scope = { projectId: "p", topicId: "release", questionIds: ["design", "testing"] };
const base = {
  itemId: "doc", projectId: "p", topicId: "release", questionId: "design", slotId: "format", contextId: "beta",
  statement: "Use JSON", sourceText: "Proposed: Use JSON", quote: "Use JSON", offset: 10, revision: null,
  provenance: { sourceId: "doc", versionId: "v1", sha256: "a".repeat(64), anchor: "line-1", rootKey: "proposal" },
};
const forward = { ...base, itemId: "mail", provenance: { ...base.provenance, sourceId: "mail" } };
const competing = { ...base, itemId: "compare", statement: "Use CSV", sourceText: "Proposed: Use CSV", quote: "Use CSV" };
const input = { syntheticOnly: true, scope, items: [base, forward] };
const run = (changes = {}) => SynthesisMapCandidateOutput.parse(buildSynthesisMap(SynthesisMapCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-synthesis-map/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/map.cjs");
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("merges exact same-context propositions while retaining every verbatim item and the single source-root gap", () => {
  const report = run();
  expect(report).toMatchObject({
    mergedDuplicates: 1, sourceAuthorityVerified: false, humanReviewRequired: true,
    units: [{ provenance: [{ itemId: "doc", quote: "Use JSON" }, { itemId: "mail", quote: "Use JSON" }] }],
    gaps: [{ kind: "single-cluster" }, { kind: "uncovered-rq", questionId: "testing" }],
  });
  expect(run({ items: [forward, base] })).toEqual(report);
});

it("keeps conflicting statements separate and does not bridge scopes", () => {
  const report = run({ items: [base, competing, { ...competing, itemId: "production", contextId: "production" }] });
  expect(report.units).toHaveLength(3);
  expect(report.relations).toHaveLength(1);
  expect(report.relations[0]?.type).toBe("contradicts");
  const endpoints = [report.relations[0]?.from, report.relations[0]?.to];
  expect(report.units.filter(unit => endpoints.includes(unit.unitId)).map(unit => unit.contextId)).toEqual(["beta", "beta"]);
});

it("uses ordered timestamps for a declared decision and exposes unknown ordering without guessing", () => {
  const old = { ...base, revision: { decisionId: "format-choice", effectiveAt: "2026-01-01T00:00:00.000Z" } };
  const newer = { ...competing, revision: { decisionId: "format-choice", effectiveAt: "2026-02-01T00:00:00.000Z" } };
  const report = run({ items: [newer, old] });
  expect(report.relations).toMatchObject([{ type: "supersedes", rationale: "later-decision-version" }]);
  expect(report.units.find(unit => unit.statement === old.statement)?.knowledgeState).toBe("被替代");
  const undated = run({ items: [newer, { ...old, revision: { ...old.revision, effectiveAt: null } }] });
  expect(undated.relations).toMatchObject([{ type: "contradicts" }]);
  expect(undated.gaps).toContainEqual({ kind: "ordering-unknown", questionId: "design", slotId: "format", contextId: "beta" });
  expect(undated.units.every(unit => unit.knowledgeState === "待复核")).toBe(true);
});

it("accounts for each item exactly once and does not disclose out-of-topic text", () => {
  const report = run({ items: [base, { ...forward, topicId: "different", quote: "Not shown" }] });
  expect(report.units[0]?.provenance.map(item => item.itemId)).toEqual(["doc"]);
  expect(report.outOfScope).toEqual([{ itemId: "mail", reason: "outside-topic-or-question" }]);
  expect(JSON.stringify(report)).not.toContain("Not shown");
});

it.each([
  [{ items: [base, { ...forward, projectId: "outside" }] }, "S169_SOURCE_SCOPE_MISMATCH"],
  [{ items: [base, base] }, "S169_DUPLICATE_ITEM"],
  [{ items: [{ ...base, offset: 9 }] }, "S169_QUOTE_NOT_VERBATIM"],
  [{ scope: { ...scope, questionIds: ["design", "design"] } }, "S169_DUPLICATE_QUESTION"],
])("rejects inconsistent provenance (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("disallows caller confidence and authority claims as inputs and public output fields", () => {
  expect(() => run({ confidence: "high" })).toThrow();
  expect(() => run({ existingKnowledgeRefs: [] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(SynthesisMapCandidateOutput.safeParse({ ...run(), certainty: "high" }).success).toBe(false);
});
