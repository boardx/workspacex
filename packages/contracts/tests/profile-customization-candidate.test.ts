import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ProfileCustomizationCandidateInput, ProfileCustomizationCandidateOutput } from "../src/profile-customization-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-profile-customization-candidate/profile-customization/scripts/summarize.cjs";
const { draftProfilePresentation } = require(script) as { draftProfilePresentation: (input: unknown) => unknown };
const baselineRef = { profileId: "fixture-profile-2", versionId: "v3", sha256: "a".repeat(64) };
const source = { sourceId: "request", versionId: "v4", sha256: "b".repeat(64), anchor: "presentation" };
const changes = [
  { field: "response-language", proposed: "zh-CN", source },
  { field: "response-detail", proposed: "standard", source },
];
const baseline = {
  ref: baselineRef, preferences: [{ field: "response-language", current: "en-US" }, { field: "response-detail", current: "standard" }],
};
const request = { against: baselineRef, preferences: changes };
const input = {
  syntheticOnly: true,
  scope: { projectId: "p", profileId: baselineRef.profileId, intent: "review-synthetic-presentation-preferences" },
  baseline, request,
};
const run = (changes = {}) => ProfileCustomizationCandidateOutput.parse(
  draftProfilePresentation(ProfileCustomizationCandidateInput.parse({ ...input, ...changes })),
);

it("packs the exact tested diff method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-profile-customization/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/summarize.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("shows a proposed change separately from unchanged settings", () => {
  expect(run()).toMatchObject({
    state: "draft-for-review", baselineRef, humanReviewRequired: true,
    preferences: [
      { field: "response-language", current: "en-US", proposed: "zh-CN", source, status: "change-proposed" },
      { field: "response-detail", current: "standard", proposed: "standard", source, status: "unchanged" },
    ],
  });
  expect(run({ request: { ...request, preferences: [changes[1]] } })).toMatchObject({ state: "no-change" });
});

it("records an unknown prior and an absent field independently without guessing", () => {
  expect(run({ baseline: { ...baseline, preferences: [{ field: "response-language", current: null }] } })).toMatchObject({
    state: "prior-values-needed",
    preferences: [{ current: null, status: "prior-value-unknown" }, { current: null, status: "field-not-in-snapshot" }],
  });
});

it.each([
  [{ request: { ...request, against: { ...baselineRef, profileId: "fixture-profile-3" } } }, "S002_PROFILE_SCOPE_MISMATCH"],
  [{ request: { ...request, against: { ...baselineRef, versionId: "v2" } } }, "S002_STALE_PROFILE_BASELINE"],
  [{ request: { ...request, against: { ...baselineRef, sha256: "0".repeat(64) } } }, "S002_STALE_PROFILE_BASELINE"],
  [{ baseline: { ...baseline, preferences: [baseline.preferences[0], baseline.preferences[0]] } }, "S002_DUPLICATE_PREFERENCE"],
  [{ request: { ...request, preferences: [changes[0], changes[0]] } }, "S002_DUPLICATE_PREFERENCE"],
])("declines conflicting profile evidence (%j)", (changes, error) => {
  expect(() => run(changes)).toThrow(error);
});

it("declines actual profile or access mutations and values assigned to the wrong field", () => {
  expect(() => run({ apply: true })).toThrow();
  expect(() => run({ request: { ...request, preferences: [{ field: "role", proposed: "administrator", source }] } })).toThrow();
  expect(() => run({ request: { ...request, preferences: [{ field: "date-display", proposed: "en-US", source }] } })).toThrow();
  expect(() => run({ scope: { ...input.scope, profileId: "real-member" } })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(ProfileCustomizationCandidateOutput.safeParse({ ...run(), applied: true }).success).toBe(false);
});
