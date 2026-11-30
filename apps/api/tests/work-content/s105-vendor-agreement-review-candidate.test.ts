import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { VendorAgreementReviewCandidateInput, VendorAgreementReviewCandidateOutput } from "@repo/contracts/vendor-agreement-review-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-vendor-agreement-review-candidate/vendor-agreement-review/scripts/triage.cjs";
const { triage } = require(script) as { triage: (input: unknown) => unknown };
const commitment = (serviceId: string, blockId: string, uptimeBps: number, window = "calendar-month") =>
  ({ serviceId, window, uptimeBps, anchor: { blockId, quote: `${serviceId}: ${uptimeBps} bps.` } });
const a = commitment("api", "L12", 9990);
const b = commitment("web", "L19", 9980);
const renewal = { automatic: true, noticeDays: 45, anchor: { blockId: "L40", quote: "Notice: 45 days." } };
const agreement = { source: { versionId: "agreement-1", sha256: "a".repeat(64) }, commitments: [a, b], renewal };
const checklist = {
  source: { versionId: "checklist-1", sha256: "b".repeat(64) }, jurisdiction: "US", maxNoticeDays: 30,
  services: [{ serviceId: "api", window: "calendar-month", minUptimeBps: 9990 }, { serviceId: "web", window: "calendar-month", minUptimeBps: 9995 }],
};
const fixture = { syntheticOnly: true, intent: "triage-vendor-service-commitments", scope: { projectId: "synthetic-p", jurisdiction: "US" }, agreement, checklist };
const run = (changes = {}) => VendorAgreementReviewCandidateOutput.parse(triage(VendorAgreementReviewCandidateInput.parse({ ...fixture, ...changes })));

it("the development method matches the exact install pack bytes", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-vendor-agreement-review/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/triage.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("compares like windows with exact basis-point differences and flags the notice threshold", () => {
  expect(run()).toMatchObject({
    summary: "pending-review",
    services: [{ serviceId: "api", status: "meets-floor", deltaBps: 0, anchors: [a.anchor] },
      { serviceId: "web", status: "below-floor", deltaBps: -15, anchors: [b.anchor] }],
    renewal: { status: "above-limit", noticeDays: 45, anchor: renewal.anchor },
    validation: { overlayMatches: true, servicesMeetFloor: false, renewalKnown: true },
    riskFlags: ["service-deviation", "renewal-deviation"],
    humanDecisionRequired: true,
  });
});

it("keeps missing, differently measured and conflicting commitments out of numeric comparisons", () => {
  const quarter = commitment("api", "L40Q", 9999, "calendar-quarter");
  expect(run({ agreement: { ...agreement, commitments: [quarter] } })).toMatchObject({
    services: [{ status: "window-mismatch", deltaBps: null, anchors: [quarter.anchor] }, { status: "missing", deltaBps: null, anchors: [] }],
    unknownServiceIds: ["api", "web"],
  });
  const conflicting = commitment("api", "L41", 9999);
  expect(run({ agreement: { ...agreement, commitments: [a, conflicting, b] } }).services[0])
    .toMatchObject({ status: "conflicting", deltaBps: null, anchors: [a.anchor, conflicting.anchor] });
});

it("keeps unclear renewal distinct from an explicit no-renewal or zero notice", () => {
  expect(run({ agreement: { ...agreement, renewal: { ...renewal, noticeDays: null } } }).renewal)
    .toMatchObject({ status: "unknown", noticeDays: null });
  expect(run({ agreement: { ...agreement, renewal: { ...renewal, automatic: false, noticeDays: null } } }).renewal)
    .toMatchObject({ status: "not-automatic", noticeDays: null });
  expect(run({ agreement: { ...agreement, renewal: { ...renewal, noticeDays: 0 } } }).renewal)
    .toMatchObject({ status: "within-limit", noticeDays: 0 });
});

it("blocks a mismatched overlay without quotations and rejects duplicated review rows", () => {
  const blocked = run({ scope: { ...fixture.scope, jurisdiction: "CN" } });
  expect(blocked).toMatchObject({ summary: "blocked-overlay", renewal: { status: "overlay-mismatch", noticeDays: null, anchor: null } });
  expect(blocked.services.every(item => item.anchors.length === 0 && item.status === "overlay-mismatch")).toBe(true);
  expect(() => run({ checklist: { ...checklist, services: [checklist.services[0]!, checklist.services[0]!] } }))
    .toThrow("S105_DUPLICATE_SERVICE_REQUIREMENT");
});
