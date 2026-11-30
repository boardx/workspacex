import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { OnboardingCandidateInput, OnboardingCandidateOutput } from "../src/onboarding-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-onboarding-candidate/onboarding/scripts/review.cjs";
const { prepareOrientationMaterials } = require(script) as { prepareOrientationMaterials: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v2", sha256: "4".repeat(64), anchor: "guides" });
const policy = ref("policy");
const guide = { materialId: "guide", slot: "orientation-guide", source: ref("guide"), policy, status: "available-in-fixture" };
const training = { materialId: "training", slot: "training-outline", source: ref("training"), policy, status: "available-in-fixture" };
const feedback = { materialId: "feedback", slot: "feedback-guide", source: ref("feedback"), policy, status: "pending-review" };
const requirements = [
  { slot: "training-outline", phase: "orientation", required: true, stewardRef: "editor" },
  { slot: "orientation-guide", phase: "before-orientation", required: true, stewardRef: "ops" },
  { slot: "feedback-guide", phase: "follow-up", required: false, stewardRef: "team" },
];
const input = {
  syntheticOnly: true, scope: { projectId: "p", programId: "demo", intent: "review-synthetic-orientation-materials" },
  policy, requirements, materials: [guide, training, feedback],
};
const run = (changes = {}) => OnboardingCandidateOutput.parse(prepareOrientationMaterials(OnboardingCandidateInput.parse({ ...input, ...changes })));

it("packages the exact tested orientation materials method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-onboarding/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/review.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("orders phases and exposes optional pending material without implying individual onboarding", () => {
  expect(run()).toMatchObject({
    policy, humanReviewRequired: true, phases: [
      { phase: "before-orientation", state: "materials-ready-for-review", checks: [{ matched: [guide], result: "available-for-review" }] },
      { phase: "orientation", state: "materials-ready-for-review", checks: [{ matched: [training], result: "available-for-review" }] },
      { phase: "follow-up", state: "materials-ready-for-review", checks: [{ matched: [feedback], result: "pending-review" }] },
    ],
  });
});

it("holds a stale earlier required material and keeps later coverage visible but blocked", () => {
  expect(run({ materials: [{ ...guide, policy: { ...policy, versionId: "older" } }, training] })).toMatchObject({
    phases: [{ state: "materials-held", checks: [{ result: "missing-current-material", staleMaterialIds: ["guide"] }] },
      { state: "prior-phase-held", checks: [{ result: "available-for-review" }] }, { state: "prior-phase-held" }],
  });
});

it("keeps conflicting current materials, absent stewards and unused slots visible", () => {
  const extra = { ...guide, materialId: "second", source: ref("second") };
  const unused = { ...guide, materialId: "unused", slot: "support-directory" };
  expect(run({ requirements: [{ ...requirements[0], stewardRef: null }, ...requirements.slice(1)],
    materials: [guide, extra, training, unused],
  })).toMatchObject({
    unusedMaterialIds: ["unused"],
    phases: [{ checks: [{ result: "conflicting-materials", matched: [guide, extra] }] },
      { checks: [{ result: "steward-unknown" }] }, {}],
  });
});

it.each([
  [{ materials: [guide, guide] }, "S133_DUPLICATE_SLOT_OR_MATERIAL"],
  [{ requirements: [requirements[0], requirements[0]] }, "S133_DUPLICATE_SLOT_OR_MATERIAL"],
])("rejects duplicate slot or material identities (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines personnel records, account provision, scheduling and approval assertions", () => {
  expect(() => run({ person: "employee" })).toThrow();
  expect(() => run({ provisionAccount: true })).toThrow();
  expect(() => run({ scheduleSession: true })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(OnboardingCandidateOutput.safeParse({ ...run(), employeeCleared: true }).success).toBe(false);
});
