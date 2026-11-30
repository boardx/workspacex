import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RenewalTrackingCandidateInput, RenewalTrackingCandidateOutput } from "@repo/contracts/renewal-tracking-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-renewal-tracking-candidate/renewal-tracking/scripts/track.cjs";
const { track } = require(script) as { track: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const agreement = (agreementId: string, changes = {}) => ({
  agreementId, source: source(agreementId), termsAnchor: "terms", automatic: true,
  renewalOn: "2028-03-02", noticeDays: 2, recordedNotice: null, ...changes,
});
const notice = (sentOn: string) => ({ sentOn, source: source("notice"), anchor: "notice-row" });
const register = { source: source("register"), jurisdiction: "US", reviewLeadDays: 7, agreements: [agreement("a")] };
const fixture = { syntheticOnly: true, intent: "track-supplied-renewal-terms", scope: { projectId: "synthetic", jurisdiction: "US", asOf: "2028-02-29" }, register };
const run = (changes = {}) => RenewalTrackingCandidateOutput.parse(track(RenewalTrackingCandidateInput.parse({ ...fixture, ...changes })));

it("runs the exact method from the immutable package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-renewal-tracking/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/track.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("computes leap-day cutoff using supplied dates and literal calendar days", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", sourceRefs: { register: register.source },
    renewals: [{ cutoff: "2028-02-29", daysUntilCutoff: 0, status: "due-today", terms: { noticeDays: 2 } }],
    recommendedActions: ["review-upcoming-cutoff"], humanDecisionRequired: true,
  });
  expect(run({ register: { ...register, agreements: [agreement("zero", { noticeDays: 0 })] } }).renewals[0])
    .toMatchObject({ cutoff: "2028-03-02", daysUntilCutoff: 2, status: "within-review-window" });
});

it("distinguishes explicit notice records from late or absent notices", () => {
  const onTime = notice("2028-02-29");
  const late = notice("2028-03-01");
  expect(run({ scope: { ...fixture.scope, asOf: "2028-03-01" }, register: { ...register,
    agreements: [agreement("on-time", { recordedNotice: onTime }), agreement("late", { recordedNotice: late }), agreement("missing")],
  } }).renewals).toMatchObject([
    { status: "recorded-on-time", notice: onTime },
    { status: "recorded-after-cutoff", notice: late },
    { status: "cutoff-passed-without-record", notice: null },
  ]);
});

it("keeps unknown terms, future notice and no automatic renewal distinct", () => {
  expect(run({ register: { ...register, agreements: [
    agreement("unknown", { automatic: null }),
    agreement("future", { recordedNotice: notice("2028-03-01") }),
    agreement("explicit-no", { automatic: false, noticeDays: null, renewalOn: null }),
  ] } })).toMatchObject({
    renewals: [{ status: "terms-unknown", cutoff: null }, { status: "notice-date-unverified" }, { status: "not-automatic", cutoff: null }],
    validation: { termsComplete: false }, recommendedActions: ["confirm-missing-terms-or-notice"],
  });
});

it("suppresses renewal evidence on mismatched overlay and rejects duplicate agreements", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", renewals: [], recommendedActions: ["select-matching-register"],
  });
  expect(() => run({ register: { ...register, agreements: [agreement("a"), agreement("a")] } }))
    .toThrow("S116_DUPLICATE_AGREEMENT_ID");
});
