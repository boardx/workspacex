import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DesignTraceabilityCandidateInput, DesignTraceabilityCandidateOutput } from "../src/design-traceability-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-design-traceability-candidate/design-handoff/scripts/trace.cjs";
const { trace } = require(script) as { trace: (input: unknown) => unknown };
const criteria = [
  { criterionId: "AC-1", requirementId: "R-1", screenIndex: 0, nodeIds: ["confirm"] },
  { criterionId: "AC-2", requirementId: "R-2", screenIndex: 1, nodeIds: ["summary-status"] },
  { criterionId: "AC-3", requirementId: "R-1", screenIndex: 0, nodeIds: ["confirm"] },
];
const slice = { draftId: "submit", kind: "vertical-slice", title: "Review before submitting", criterionIds: ["AC-1", "AC-3"] };
const summary = { draftId: "summary", kind: "shared-component", title: "Show a status badge", criterionIds: ["AC-2"] };
const input = {
  syntheticOnly: true, prototypeVersionId: "prototype-v2", requirementIds: ["R-1", "R-2", "R-3"],
  screens: [
    { screenIndex: 0, nodes: [{ nodeId: "confirm", requirementIds: ["R-1"] }, { nodeId: "unrequested", requirementIds: [] }] },
    { screenIndex: 1, nodes: [{ nodeId: "summary-status", requirementIds: ["R-2"] }] },
  ],
  criteria,
  draftSlices: [slice, summary],
};
const run = (changes = {}) => DesignTraceabilityCandidateOutput.parse(trace(DesignTraceabilityCandidateInput.parse({ ...input, ...changes })));

it("checks exact script bytes from the packed release candidate", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-design-traceability/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/trace.cjs");
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("derives draft lineage and exposes uncovered requirements and untraced nodes", () => {
  expect(run()).toEqual({
    mode: "synthetic-draft-traceability", prototypeVersionId: "prototype-v2", gapsAcceptedBy: null,
    workItemDrafts: [
      { ...slice, requirementIds: ["R-1"], screenIndexes: [0], nodeIds: ["confirm"] },
      { ...summary, requirementIds: ["R-2"], screenIndexes: [1], nodeIds: ["summary-status"] },
    ],
    uncoveredRequirements: ["R-3"],
    untracedElements: [{ screenIndex: 0, nodeId: "unrequested" }],
  });
});

it.each([
  { draftSlices: [slice] },
  { draftSlices: [slice, { ...summary, criterionIds: ["AC-fabricated"] }] },
  { draftSlices: [{ ...slice, criterionIds: ["AC-1"] }, { ...summary, kind: "vertical-slice", criterionIds: ["AC-2", "AC-3"] }] },
  { criteria: [...criteria.slice(0, 2), { ...criteria[2], nodeIds: ["unrequested"] }] },
  { criteria: [...criteria.slice(0, 2), { ...criteria[2], nodeIds: ["summary-status"] }] },
  { criteria: [...criteria.slice(0, 2), { ...criteria[2], requirementId: "R-not-supplied" }] },
])("withholds drafts when lineage cannot be proven (%j)", changes => {
  expect(() => run(changes)).toThrow("OUTPUT_INVARIANT_VIOLATION");
});

it("rejects caller-supplied authority, readiness and task ownership", () => {
  expect(() => run({ actorUserId: "other" })).toThrow();
  expect(() => run({ draftSlices: [{ ...slice, owner: "somebody" }, summary] })).toThrow();
  expect(DesignTraceabilityCandidateOutput.safeParse({ ...run(), gapsAcceptedBy: "reviewer" }).success).toBe(false);
});
