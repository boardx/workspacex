import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { ContractReviewCandidateInput, ContractReviewCandidateOutput } from "@repo/contracts/contract-review-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-contract-review-candidate/contract-review/scripts/compare.cjs";
const { compare } = require(script) as { compare: (input: unknown) => unknown };
const contract = { source: { versionId: "contract-1", sha256: "a".repeat(64) }, clauses: [
  { topic: "notice", blockId: "line-4", text: "Notice goes to the named contact." },
  { topic: "renewal", blockId: "line-12", text: "Renewal term is twelve months." },
  { topic: "renewal", blockId: "line-27", text: "Renewal term is six months." },
  { topic: "payment", blockId: "line-18", text: "Payment interval is 45 days." },
] };
const playbook = { source: { versionId: "playbook-1", sha256: "b".repeat(64) }, jurisdiction: "US", criteria: [
  { criterionId: "notice", topic: "notice", expectedExactText: "Notice goes to the named contact.", priority: "required" },
  { criterionId: "renewal", topic: "renewal", expectedExactText: "Renewal term is twelve months.", priority: "required" },
  { criterionId: "payment", topic: "payment", expectedExactText: "Payment interval is 30 days.", priority: "required" },
  { criterionId: "notice-period", topic: "notice-period", expectedExactText: "Notice period is 15 days.", priority: "optional" },
] };
const input = { syntheticOnly: true, intent: "compare-contract-playbook", scope: { projectId: "synthetic-p", jurisdiction: "US" }, contract, playbook };
const run = (changes = {}) => ContractReviewCandidateOutput.parse(compare(ContractReviewCandidateInput.parse({ ...input, ...changes })));

it("matches the exact executable in the immutable starter package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-contract-review/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const file = skill.files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(Buffer.from(file.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("cites matching, conflicting, deviating and missing terms separately in the review matrix", () => {
  const result = run();
  expect(result).toMatchObject({
    summary: "pending-review",
    issueMatrix: [
      { criterionId: "notice", status: "exact-match", anchors: [expect.objectContaining({ blockId: "line-4" })] },
      { criterionId: "renewal", status: "conflicting", anchors: [expect.objectContaining({ blockId: "line-12" }), expect.objectContaining({ blockId: "line-27" })] },
      { criterionId: "payment", status: "deviation", anchors: [{ blockId: "line-18", text: "Payment interval is 45 days." }] },
      { criterionId: "notice-period", status: "missing", anchors: [] },
    ],
    evidence: { contract: contract.source, playbook: playbook.source },
    unknowns: ["renewal", "notice-period"],
    recommendedActions: ["provide-missing-clauses", "review-deviations", "resolve-conflicting-clauses"],
    validation: { overlayMatches: true, allRequiredExact: false },
    humanDecisionRequired: true,
  });
});

it("still waits for review when required criteria match and optional text is missing", () => {
  const result = run({ playbook: { ...playbook, criteria: [playbook.criteria[0]!, playbook.criteria[3]!] } });
  expect(result).toMatchObject({ summary: "pending-review", validation: { allRequiredExact: true }, humanDecisionRequired: true, unknowns: ["notice-period"] });
});

it("holds a mismatched jurisdiction overlay without exposing source quotations", () => {
  const result = run({ scope: { ...input.scope, jurisdiction: "CN" } });
  expect(result).toMatchObject({
    summary: "blocked-overlay",
    riskFlags: ["overlay-mismatch"],
    recommendedActions: ["select-matching-playbook"],
    validation: { overlayMatches: false, allRequiredExact: false },
  });
  expect(result.issueMatrix.every(item => item.status === "overlay-mismatch" && item.anchors.length === 0)).toBe(true);
});

it("rejects duplicate source anchors, duplicate criteria and absent overlay", () => {
  expect(() => run({ contract: { ...contract, clauses: [contract.clauses[0]!, contract.clauses[0]!] } })).toThrow("S103_DUPLICATE_SOURCE_ANCHOR");
  expect(() => run({ playbook: { ...playbook, criteria: [playbook.criteria[0]!, playbook.criteria[0]!] } })).toThrow("S103_DUPLICATE_CRITERION");
  expect(ContractReviewCandidateInput.safeParse({ ...input, scope: { projectId: "synthetic" } }).success).toBe(false);
});
