import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ProblemFramingCandidateInput, ProblemFramingCandidateOutput } from "../src/problem-framing-candidate";

const require = createRequire(import.meta.url);
const method = "../../../skills/work-problem-framing-candidate/problem-framing/scripts/frame.cjs";
const { frame } = require(method) as { frame: (input: unknown) => unknown };
const fixture = {
  syntheticOnly: true,
  frameId: "synthetic-approval",
  locale: "en-US",
  rawFeatureRequest: "Add the reminder button to approvals",
  featureTerms: ["reminder button"],
  impliedProblems: ["Requesters cannot tell where approval stopped"],
  actor: { role: "department requesters", situation: "the monthly expense cycle" },
  observedStruggles: ["Repeated requests for approval status"],
  inScope: ["Submitted expense requests"],
  outOfScope: [
    { text: "Purchases", reason: "They use a different process" },
    { text: "Rejected requests", reason: "Their status is already explained" },
  ],
  outcomeSignals: ["fewer-status-requests"],
  falsifiers: ["If requesters can identify a pending reviewer without help, the problem is absent"],
  alternativeFrames: [{ text: "Reviewers miss their requests", discriminatingQuestion: "Did the reviewers see the pending requests?" }],
};

const run = (changes = {}) => ProblemFramingCandidateOutput.parse(frame(ProblemFramingCandidateInput.parse({ ...fixture, ...changes })));

it("runs the same candidate script included in the immutable install pack", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-problem-framing/0.1.0.json", import.meta.url), "utf8"));
  expect(pack.skills[0].semanticVersion).toBe("1.2.0");
  const file = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/frame.cjs");
  const bytes = readFileSync(require.resolve(method));
  expect(Buffer.from(file.contentBase64, "base64")).toEqual(bytes);
  expect(file.digest).toBe(createHash("sha256").update(bytes).digest("hex"));
});

it("makes an explicit provisional frame and carries assumptions and unknowns to follow-up", () => {
  const result = run();
  expect(result).toMatchObject({
    status: "draft",
    outcomeSignals: ["Fewer requests for status"],
    struggle: [{ text: fixture.observedStruggles[0], grounding: { kind: "assumption" } }],
    costOfInaction: { user: "unknown", business: "unknown", trust: "unknown" },
    handoff: {},
  });
  expect(result.statement).toMatch(/^Hypothesis:/);
  expect(result.statement).not.toContain("reminder button");
  expect(result.openQuestions).toContainEqual({ text: fixture.alternativeFrames[0]!.discriminatingQuestion, suggestTo: "S009" });
});

it("does not resolve multiple competing problems or hand them downstream", () => {
  const impliedProblems = [...fixture.impliedProblems, "Reviewers cannot find pending work"];
  expect(run({ impliedProblems })).toMatchObject({
    status: "needs-choice", statement: "", strippedSolution: { impliedProblems }, handoff: {},
  });
});

it.each([
  { actor: { role: "all users", situation: "any cycle" } },
  { falsifiers: [] },
  { alternativeFrames: [] },
  { outOfScope: [fixture.outOfScope[0], { ...fixture.outOfScope[0], text: " purchases " }] },
])("marks a frame too broad when a required boundary is missing (%j)", changes => {
  expect(run(changes)).toMatchObject({ status: "too-broad", handoff: {} });
});

it("rejects a declared feature carried into the problem statement", () => {
  expect(run({ impliedProblems: ["Requesters cannot find the ＲＥＭＩＮＤＥＲ BUTTON"] }))
    .toMatchObject({ status: "solution-in-disguise", statement: "", handoff: {} });
});

it("rejects arbitrary numerical goals and caller-supplied evidence assertions at input and output", () => {
  expect(() => run({ outcomeSignals: ["Reduce wait by 25%"] })).toThrow();
  expect(() => run({ findingIds: ["caller-selected"] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(ProblemFramingCandidateOutput.safeParse({ ...run(), kpiTarget: "25%" }).success).toBe(false);
  expect(ProblemFramingCandidateOutput.safeParse({ ...run(), status: "accepted" }).success).toBe(false);
});
