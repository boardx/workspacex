import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { RunbookAuthoringCandidateInput, RunbookAuthoringCandidateOutput } from "../src/runbook-authoring-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-runbook-authoring-candidate/runbook-authoring/scripts/author.cjs";
const { authorRunbook } = require(script) as { authorRunbook: (input: unknown) => unknown };
const ref = { sourceId: "fixture", versionId: "v2", sha256: "a".repeat(64), anchor: "handoff" };
const find = { stepId: "file", kind: "locate-prepared-file", ownerRef: "author", dependsOn: [], source: ref };
const fields = { stepId: "fields", kind: "verify-required-fields", ownerRef: "author", dependsOn: ["file"], source: ref };
const reviewer = { stepId: "owner", kind: "confirm-reviewer", ownerRef: "reviewer", dependsOn: [], source: ref };
const final = { stepId: "final", kind: "final-review", ownerRef: "reviewer", dependsOn: ["fields", "owner"], source: ref };
const checks = [final, fields, reviewer, find];
const input = {
  syntheticOnly: true, scope: { projectId: "p", procedureId: "handoff", intent: "author-internal-document-handoff-runbook" },
  title: "Handoff a synthetic work summary", entryCondition: "Draft and index are available.",
  prerequisites: [{ prerequisiteId: "artifact", label: "Prepared draft", source: ref }], checks,
};
const run = (changes = {}) => RunbookAuthoringCandidateOutput.parse(authorRunbook(RunbookAuthoringCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested drafting method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-runbook-authoring/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/author.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("orders checks by declared prerequisites and requires final human review", () => {
  expect(run()).toMatchObject({
    state: "draft-ready-for-review", humanReviewRequired: true, prerequisites: input.prerequisites,
    orderedChecks: [
      { stepId: "file", verification: "file-version-matches" },
      { stepId: "fields", verification: "required-fields-present" },
      { stepId: "owner", verification: "named-reviewer-confirmed" },
      { stepId: "final", verification: "human-review-recorded" },
    ],
  });
  expect(run({ checks: checks.slice().reverse() })).toEqual(run());
});

it("keeps the draft open for absent entry conditions, ownership and evidence", () => {
  expect(run({
    entryCondition: null,
    prerequisites: [{ ...input.prerequisites[0], source: null }],
    checks: [final, fields, reviewer, { ...find, ownerRef: null, source: null }],
  })).toMatchObject({
    state: "draft-needs-author-input", gaps: [
      { kind: "entry-condition-unknown" },
      { kind: "prerequisite-source-unknown", prerequisiteId: "artifact" },
      { kind: "check-owner-unknown", stepId: "file" }, { kind: "check-source-unknown", stepId: "file" },
    ],
  });
});

it.each([
  [{ checks: [...checks, find] }, "S149_DUPLICATE_ID"],
  [{ checks: [...checks, { ...final, stepId: "another" }] }, "S149_FINAL_REVIEW_REQUIRED"],
  [{ checks: checks.slice(1) }, "S149_FINAL_REVIEW_REQUIRED"],
  [{ checks: [{ ...final, dependsOn: ["owner"] }, ...checks.slice(1)] }, "S149_UNREVIEWED_CHECK"],
  [{ checks: [{ ...final, dependsOn: ["absent"] }, ...checks.slice(1)] }, "S149_INVALID_DEPENDENCY"],
  [{ checks: [final, fields, reviewer, { ...find, dependsOn: ["final"] }] }, "S149_CYCLIC_DEPENDENCY"],
])("rejects malformed or unreachable review checks (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines executable operations and asserts no approved state", () => {
  expect(() => run({ checks: [final, fields, reviewer, { ...find, command: "operation" }] })).toThrow();
  expect(() => run({ schedule: "today" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(RunbookAuthoringCandidateOutput.safeParse({ ...run(), approved: true }).success).toBe(false);
});
