import { describe, expect, it } from "vitest";
import { digest } from "../../src/application/work-eval/s061-planning";
import type { Test } from "../../src/application/work-eval/s061-types";

const test: Test = {
  testId: "test-A1",
  assumptionId: "A1",
  method: "interview-past-behavior",
  targetRung: "did-past",
  pass: { metric: "experienceParticipants", op: ">=", numerator: 4, denominator: 8, label: "Four of eight" },
  fail: { metric: "experienceParticipants", op: "<=", numerator: 1, denominator: 8, label: "At most one of eight" },
  minSample: { unit: "participants", n: 5 },
  evidenceOwner: "S062",
  complianceNotes: [],
};

describe("S061 frozen test digest", () => {
  it("is canonical across label changes and object key order", () => {
    const equivalent: Test = {
      ...test,
      pass: { denominator: 8, numerator: 4, op: ">=", label: "至少 4/8", metric: "experienceParticipants" },
      minSample: { n: 5, unit: "participants" },
    };
    expect(digest([equivalent])).toBe(digest([test]));
  });

  it("changes when a decision input changes", () => {
    const changed: Test[] = [
      { ...test, pass: { ...test.pass, numerator: 3 } },
      { ...test, fail: { ...test.fail, op: "<" } },
      { ...test, minSample: { ...test.minSample, n: 6 } },
      { ...test, targetRung: "did-now" },
      { ...test, assumptionId: "A2" },
    ];
    for (const candidate of changed) expect(digest([candidate])).not.toBe(digest([test]));
  });
});
