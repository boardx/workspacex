import { describe, expect, it } from "vitest";
import { assemblePrdArtifact, prdStageOutputsFrom, selectPrdStage } from "../../src/domain/work-content/prd-artifact";
const draft = { title: "Draft only", requirements: [{ id: "R1", text: "Draft requirement" }] };
const revise = { title: "Revised after metrics", requirements: [{ id: "R1", text: "Revised requirement" }] };
const sources = { frame: { problemStatement: "Unchanged S064 problem", evidenceRefs: ["synthetic:source-1"], confidence: "low" },
  prioritize: { ranking: [{ id: "R1", priority: "must" }] }, kpi: { kpis: [{ name: "S162 metric", definition: "Declared numerator / denominator" }] }, draft };
describe("W029 explicit PRD stage selection", () => {
  it("uses distinguishable revise bytes while preserving S064, S068 and S162 attribution", () => {
    const outputs = { ...sources, revise };
    expect(selectPrdStage(outputs)).toEqual({ prd: revise, sourceStage: "revise", draftFallback: false });
    const prd = assemblePrdArtifact(prdStageOutputsFrom(outputs));
    expect(prd.title).toBe(revise.title);
    expect(prd.requirements).toEqual([{ ...revise.requirements[0], priority: "must" }]);
    expect(prd.problem.text).toBe(sources.frame.problemStatement);
    expect(prd.problem.evidenceRefs).toEqual(sources.frame.evidenceRefs);
    expect(prd.metrics).toEqual(sources.kpi.kpis);
    expect(prd.digest).not.toBe(assemblePrdArtifact(prdStageOutputsFrom(sources)).digest);
  });
  it("explicitly identifies the existing contract's draft fallback without claiming revision", () => {
    for (const outputs of [sources, { ...sources, revise: null }]) {
      expect(selectPrdStage(outputs)).toEqual({ prd: draft, sourceStage: "draft", draftFallback: true });
    }
  });
  it("rejects missing bodies and malformed revisions even when a valid draft exists", () => {
    expect(() => selectPrdStage({})).toThrow("draft");
    for (const revise of [{}, { title: "invalid" }, false, "untrusted text"]) {
      expect(() => selectPrdStage({ ...sources, revise })).toThrow("revise");
    }
  });
});
