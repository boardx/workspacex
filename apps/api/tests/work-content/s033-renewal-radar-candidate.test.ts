import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RenewalRadarCandidateInput, RenewalRadarCandidateOutput } from "@repo/contracts/renewal-radar-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-renewal-radar-candidate/renewal-radar/scripts/review.cjs";
const { review } = require(script) as { review: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const scope = { projectId: "synthetic", asOf: "2026-01-01", windowDays: 120 };
const auto = { contractId: "auto", expiresOn: "2026-04-01", autoRenews: true, noticeDays: 60, signal: "health-red", anchor: "auto-L1" };
const manually = { contractId: "manual", expiresOn: "2026-03-20", autoRenews: false, noticeDays: null, signal: "recent-activity", anchor: "manual-L1" };
const snapshot = { source: source("snapshot"), contracts: [manually, auto] };
const policy = { source: source("policy"), internalLeadDays: 10, procurementLeadDays: 45 };
const run = (extra = {}) => RenewalRadarCandidateOutput.parse(review(RenewalRadarCandidateInput.parse({
  syntheticOnly: true, mode: "radar", scope, snapshot, policy, ...extra,
})));

it("runs the exact packaged method", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-renewal-radar/1.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("1.1.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/review.cjs").contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("orders by action date with different lead rules, ignoring later expirations outside the window", () => {
  const out = run({ snapshot: { ...snapshot, contracts: [...snapshot.contracts, { ...auto, contractId: "late", expiresOn: "2026-08-01" }] } });
  expect(out).toMatchObject({
    humanDecisionRequired: true, calendar: [
      { contractId: "auto", noticeDeadline: "2026-01-31", actionBy: "2026-01-21", verdict: "at-risk", anchor: "auto-L1" },
      { contractId: "manual", noticeDeadline: null, actionBy: "2026-02-03", verdict: "on-track" },
    ], riskFlags: ["auto"],
  });
});

it("does not replace missing terms with a zero notice period or assume unseen signals are favorable", () => {
  const unresolved = { ...auto, noticeDays: null, signal: "recent-activity" };
  const unseen = { ...manually, signal: null };
  expect(run({ snapshot: { ...snapshot, contracts: [unresolved, unseen] } })).toMatchObject({
    calendar: [
      { contractId: "manual", verdict: "insufficient-evidence", reason: "signals-unverified" },
      { contractId: "auto", actionBy: null, verdict: "insufficient-evidence", reason: "terms-unverified" },
    ], unknowns: ["manual", "auto"], validation: { completeWithinWindow: false },
  });
});

it("retains an adverse signal amid missing terms and rejects duplicate references or invalid dates", () => {
  expect(run({ snapshot: { ...snapshot, contracts: [{ ...auto, expiresOn: null, signal: "non-renewal-notice-received" }] } })).toMatchObject({
    calendar: [{ actionBy: null, verdict: "at-risk" }], unknowns: ["auto"], riskFlags: ["auto"],
  });
  expect(() => run({ snapshot: { ...snapshot, contracts: [auto, auto] } })).toThrow("S033_DUPLICATE_CONTRACT");
  expect(() => run({ scope: { ...scope, asOf: "2026-02-30" } })).toThrow();
});
