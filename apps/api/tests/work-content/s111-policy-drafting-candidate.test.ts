import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { PolicyDraftingCandidateInput, PolicyDraftingCandidateOutput } from "@repo/contracts/policy-drafting-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-policy-drafting-candidate/policy-drafting/scripts/draft.cjs";
const { assemble } = require(script) as { assemble: (input: unknown) => unknown };
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const old = { sectionId: "scope", text: "Old scope.", anchor: "base-L1" };
const untouched = { sectionId: "retention", text: "Retain sample.", anchor: "base-L2" };
const replace = { intent: "replace", sectionId: old.sectionId, expectedTextSha256: hash(old.text), proposedText: "New draft scope.", anchor: "brief-L2" };
const addition = { intent: "add", sectionId: "records", proposedText: "Draft record process.", anchor: "brief-L3" };
const baseline = { source: source("baseline-v1"), policyId: "policy-a", jurisdiction: "US", sections: [old, untouched] };
const changeBrief = { source: source("brief-v1"), policyId: "policy-a", jurisdiction: "US", baselineVersionId: "baseline-v1", changes: [replace, addition] };
const fixture = { syntheticOnly: true, intent: "assemble-policy-review-draft", scope: { projectId: "synthetic-p", jurisdiction: "US", policyId: "policy-a" }, baseline, changeBrief };
const run = (changes = {}) => PolicyDraftingCandidateOutput.parse(assemble(PolicyDraftingCandidateInput.parse({ ...fixture, ...changes })));

it("matches the immutable install package's executable", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-policy-drafting/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/draft.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("applies anchored draft edits and preserves unaffected baseline text and order", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", humanDecisionRequired: true,
    evidence: { baseline: baseline.source, changeBrief: changeBrief.source },
    draftSections: [
      { sectionId: "scope", text: replace.proposedText, origin: "change-brief", anchor: replace.anchor },
      { ...untouched, origin: "baseline" },
      { sectionId: "records", text: addition.proposedText, origin: "change-brief", anchor: addition.anchor },
    ],
    findings: [
      { sectionId: "scope", status: "drafted-replacement", baselineAnchor: old.anchor, briefAnchor: replace.anchor },
      { sectionId: "records", status: "drafted-addition", baselineAnchor: null, briefAnchor: addition.anchor },
    ],
  });
});

it("retains baseline language when a replacement expected digest changed or a proposed addition already exists", () => {
  const wrong = { ...replace, expectedTextSha256: "0".repeat(64) };
  const duplicate = { ...addition, sectionId: untouched.sectionId };
  expect(run({ changeBrief: { ...changeBrief, changes: [wrong, duplicate] } })).toMatchObject({
    draftSections: [{ ...old, origin: "baseline" }, { ...untouched, origin: "baseline" }],
    findings: [{ status: "expected-text-mismatch" }, { status: "already-present" }],
    recommendedActions: ["confirm-current-section", "review-proposed-draft"],
  });
});

it("does not infer a missing section and blocks stale whole-version or mismatched jurisdiction", () => {
  const noRow = run({ changeBrief: { ...changeBrief, changes: [{ ...replace, sectionId: "absent" }] } });
  expect(noRow.findings).toMatchObject([{ status: "section-missing" }]);
  expect(run({ changeBrief: { ...changeBrief, baselineVersionId: "old" } })).toMatchObject({
    summary: "blocked-source", draftSections: [], findings: [],
  });
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", draftSections: [], findings: [],
  });
});

it("rejects ambiguous repeat proposals and baseline sections", () => {
  expect(() => run({ changeBrief: { ...changeBrief, changes: [replace, replace] } })).toThrow("S111_DUPLICATE_PROPOSAL");
  expect(() => run({ baseline: { ...baseline, sections: [old, old] } })).toThrow("S111_DUPLICATE_BASELINE_SECTION");
});
