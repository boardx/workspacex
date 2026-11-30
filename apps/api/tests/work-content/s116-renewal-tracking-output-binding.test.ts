import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RenewalTrackingCandidateInput, RenewalTrackingCandidateOutput } from "@repo/contracts/renewal-tracking-candidate";
import { matchesRenewalTrackingDraft } from "../../src/application/skill/prepare-renewal-tracking-trial";

const require = createRequire(import.meta.url);
const { track } = require("../../../../skills/work-renewal-tracking-candidate/renewal-tracking/scripts/track.cjs") as { track: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const input = RenewalTrackingCandidateInput.parse({
  syntheticOnly: true, intent: "track-supplied-renewal-terms",
  scope: { projectId: "synthetic", jurisdiction: "US", asOf: "2028-02-29" },
  register: { source: source("register"), jurisdiction: "US", reviewLeadDays: 4, agreements: [{
    agreementId: "a", source: source("terms"), termsAnchor: "L1", automatic: true, renewalOn: "2028-03-02",
    noticeDays: 2, recordedNotice: { source: source("notice"), sentOn: "2028-03-01", anchor: "N1" },
  }] },
});
const output = RenewalTrackingCandidateOutput.parse(track(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "renewal-review-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts true exact output and rejects a changed cutoff or inferred on-time notice", () => {
  expect(matchesRenewalTrackingDraft(input, [artifact(output)])).toBe(true);
  expect(output.renewals[0]).toMatchObject({ cutoff: "2028-02-29", status: "notice-date-unverified" });
  const changed = structuredClone(output);
  changed.renewals[0]!.cutoff = "2028-03-01";
  changed.renewals[0]!.status = "recorded-on-time";
  expect(RenewalTrackingCandidateOutput.safeParse(changed).success).toBe(true);
  expect(matchesRenewalTrackingDraft(input, [artifact(changed)])).toBe(false);
});

it("rejects altered source and exact notice anchor", () => {
  const changed = structuredClone(output);
  changed.renewals[0]!.notice!.anchor = "elsewhere";
  expect(matchesRenewalTrackingDraft(input, [artifact(changed)])).toBe(false);
  expect(matchesRenewalTrackingDraft(input, [artifact({ ...output, sourceRefs: { register: source("other") } })])).toBe(false);
});

it("requires a single bounded, correctly named artifact", () => {
  const good = artifact(output);
  expect(matchesRenewalTrackingDraft(input, [{ ...good, name: "notice-sent.json" }])).toBe(false);
  expect(matchesRenewalTrackingDraft(input, [{ ...good, sizeBytes: good.sizeBytes - 1 }])).toBe(false);
  expect(matchesRenewalTrackingDraft(input, [good, good])).toBe(false);
});

it("accepts only an empty, blocked draft when jurisdiction mismatches", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesRenewalTrackingDraft(mismatch, [artifact(track(mismatch))])).toBe(true);
  expect(matchesRenewalTrackingDraft(mismatch, [artifact(output)])).toBe(false);
});
