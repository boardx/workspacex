import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LifecycleEmailCandidateInput, LifecycleEmailCandidateOutput } from "../src/lifecycle-email-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-lifecycle-email-candidate/lifecycle-email/scripts/review.cjs";
const { reviewLifecycleSequence } = require(script) as { reviewLifecycleSequence: (input: unknown) => unknown };
const source = (sourceId: string, ch = "a") => ({ sourceId, versionId: "v1", sha256: ch.repeat(64), anchor: "record" });
const stages = [{ stage: "entry-review", content: source("entry-template") }, { stage: "progress-review", content: source("progress-template", "b") }];
const event = (kind: string, ordinal: number) => ({ kind, ordinal, eventId: `event-${ordinal}`, source: source(`source-${ordinal}`) });
const entry = event("entry", 1);
const progress = event("progress", 2);
const fixture = { caseId: "fixture-1", eligibility: "declared-in-fixture", coverage: "complete-fixture", events: [entry] };
const input = { syntheticOnly: true, scope: { projectId: "p", sequenceRef: "draft", intent: "review-synthetic-lifecycle-sequence" }, stages, fixtures: [fixture] };
const run = (changes = {}) => LifecycleEmailCandidateOutput.parse(reviewLifecycleSequence(LifecycleEmailCandidateInput.parse({ ...input, ...changes })));

it("packages the exact tested draft inspection method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-lifecycle-email/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/review.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("moves the editorial stage only after the declared ordered progress event", () => {
  expect(run().decisions).toMatchObject([{
    status: "draft-stage-for-review", proposedStage: stages[0], evaluatedEvents: [entry],
  }]);
  expect(run({ fixtures: [{ ...fixture, events: [progress, entry] }] })).toMatchObject({
    decisions: [{ status: "draft-stage-for-review", proposedStage: stages[1], evaluatedEvents: [entry, progress] }],
    humanReviewRequired: true,
  });
});

it.each([
  [{ events: [entry, progress, event("withdrawal", 3)] }, "withdrawal-recorded"],
  [{ eligibility: "declined" }, "eligibility-declined"],
  [{ events: [entry, event("completion", 2)] }, "completion-recorded"],
])("suppresses the fixture and withholds any stage reference (%j)", (changes, reason) => {
  expect(run({ fixtures: [{ ...fixture, ...changes }] }).decisions).toMatchObject([
    { status: "suppressed-in-fixture", reason, proposedStage: null },
  ]);
});

it.each([
  [{ eligibility: "unknown" }, "eligibility-unknown"],
  [{ coverage: "partial-fixture" }, "partial-fixture-coverage"],
  [{ events: [progress] }, "missing-entry"],
  [{ events: [event("progress", 1), event("entry", 2)] }, "conflicting-event-sequence"],
])("retains a stage hold on incomplete or contradictory metadata (%j)", (changes, reason) => {
  expect(run({ fixtures: [{ ...fixture, ...changes }] }).decisions).toMatchObject([
    { status: "held-for-review", reason, proposedStage: null },
  ]);
});

it.each([
  [{ fixtures: [fixture, fixture] }, "S055_DUPLICATE_FIXTURE"],
  [{ fixtures: [{ ...fixture, events: [entry, { ...entry, eventId: "other" }] }] }, "S055_DUPLICATE_EVENT"],
  [{ stages: [stages[0], stages[0]] }, "S055_AMBIGUOUS_STAGE_DEFINITION"],
  [{ stages: [stages[0], { ...stages[1], content: source("alias") }] }, "S055_AMBIGUOUS_STAGE_DEFINITION"],
])("refuses duplicate or ambiguous fixture identities (%j)", (changes, error) => {
  expect(() => run(changes)).toThrow(error);
});

it("rejects actual recipients, message bodies, dispatch authorization and scheduling", () => {
  expect(() => run({ fixtures: [{ ...fixture, recipient: "test" }] })).toThrow();
  expect(() => run({ fixtures: [{ ...fixture, caseId: "real-person" }] })).toThrow();
  expect(() => run({ stages: [{ ...stages[0], body: "fixture" }, stages[1]] })).toThrow();
  expect(() => run({ scheduleNow: true })).toThrow();
  expect(LifecycleEmailCandidateOutput.safeParse({ ...run(), mailingAuthorized: true }).success).toBe(false);
});
