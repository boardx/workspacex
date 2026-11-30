import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { PostMergerIntegrationCandidateInput, PostMergerIntegrationCandidateOutput } from "../src/post-merger-integration-candidate";

const script = new URL("../../../skills/work-post-merger-integration-candidate/post-merger-integration/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-post-merger-integration/0.1.0.json", import.meta.url);
type Input = z.input<typeof PostMergerIntegrationCandidateInput>;
const { planIntegrationReview } = createRequire(import.meta.url)(script.pathname) as {
  planIntegrationReview: (input: Input) => unknown;
};

const evidence = { sourceId: "fixture-record", versionId: "v1", sha256: "a".repeat(64), anchor: "section-2" };
const projectId = "fixture-project";
const records: Input["tasks"][number] = {
  taskId: "records", stream: "records", ownerRole: "records-reviewer", prerequisites: [], expectedEvidence: evidence,
};
const operations: Input["tasks"][number] = {
  ...records, taskId: "operations", stream: "operations", prerequisites: ["records"],
};

function fixture(): Input {
  return {
    syntheticOnly: true, projectId, planSource: evidence, tasks: [operations, records],
    receipts: [records, operations].map(({ taskId }) => ({ projectId, taskId, evidence })),
  };
}

function run(input: Input) {
  return PostMergerIntegrationCandidateOutput.parse(planIntegrationReview(PostMergerIntegrationCandidateInput.parse(input)));
}

it("includes the exact reviewed script in the immutable pack", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  const entry = skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs"));
  expect(entry.contentBase64).toBe(readFileSync(script).toString("base64"));
});

it("visits prerequisites before dependents and requires human review", () => {
  const result = run(fixture());
  expect(result.tasks.map(({ taskId, status }) => [taskId, status])).toEqual([
    ["records", "ready-for-review"], ["operations", "ready-for-review"],
  ]);
  expect(result.humanReviewRequired).toBe(true);
});

it("retains stale evidence and holds dependent work transitively", () => {
  const input = fixture();
  input.receipts[0] = { projectId, taskId: "records", evidence: { ...evidence, versionId: "v2" } };
  input.tasks.push({ ...operations, taskId: "reporting", stream: "reporting", prerequisites: ["operations"] });
  expect(run(input).tasks).toMatchObject([
    { status: "evidence-mismatch", observedEvidence: { versionId: "v2" } },
    { status: "prerequisites-held", blockedBy: ["records"] },
    { status: "prerequisites-held", blockedBy: ["operations"] },
  ]);
});

it("distinguishes a missing role and missing evidence", () => {
  const input = fixture();
  input.tasks = [{ ...records, ownerRole: null }, { ...operations, prerequisites: [] }];
  input.receipts = [{ projectId, taskId: "records", evidence }];
  expect(run(input).tasks.map(task => task.status)).toEqual(["owner-role-unknown", "evidence-missing"]);
});

it("fails closed on cycles, unknown prerequisites and duplicate receipts", () => {
  const input = fixture();
  expect(() => run({ ...input, tasks: [{ ...records, prerequisites: ["operations"] }, operations] })).toThrow("S123_DEPENDENCY_CYCLE");
  expect(() => run({ ...input, tasks: [{ ...operations, prerequisites: ["unknown"] }] })).toThrow("S123_INVALID_PLAN");
  const receipt = { projectId, taskId: "records", evidence };
  expect(() => run({ ...input, receipts: [receipt, receipt] })).toThrow("S123_INVALID_PLAN");
});

it("rejects cross-project evidence and non-synthetic requests", () => {
  const input = fixture();
  expect(() => run({ ...input, receipts: [{ projectId: "another", taskId: "records", evidence }] })).toThrow("S123_SCOPE_OR_PLAN_MISMATCH");
  expect(PostMergerIntegrationCandidateInput.safeParse({ ...input, syntheticOnly: false }).success).toBe(false);
});
