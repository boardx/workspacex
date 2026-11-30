import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DemandIntakeCandidateInput, DemandIntakeCandidateOutput } from "../src/demand-intake-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-demand-intake-candidate/demand-intake/scripts/review.cjs";
const { reviewDemandPacket } = require(script) as { reviewDemandPacket: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v1", sha256: "a".repeat(64), anchor: "record" });
const scope = { projectId: "p", packetId: "fixture-packet", intent: "check-synthetic-demand-packet" };
const policy = { projectId: "p", kind: "demand-letter", region: "US", requiredSlots: ["request-copy", "receipt-record"], source: ref("policy") };
const request = {
  kind: "demand-letter", declaredRegion: "US", receivedOn: "2026-02-03",
  declaredReplyBy: { date: "2026-03-01", source: ref("date-record") }, stewardRef: "review-team",
};
const copy = { itemId: "copy", projectId: "p", packetId: scope.packetId, slot: "request-copy", source: ref("copy"), status: "readable-in-fixture" };
const receipt = { ...copy, itemId: "receipt", slot: "receipt-record", source: ref("receipt") };
const input = { syntheticOnly: true, scope, request, policy, materials: [copy, receipt] };
const run = (changes = {}) => DemandIntakeCandidateOutput.parse(reviewDemandPacket(DemandIntakeCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested administrative method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-demand-intake/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/review.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("checks exact packet requirements while preserving the supplied date and human review", () => {
  expect(run()).toMatchObject({
    state: "ready-for-administrative-review", dates: { receivedOn: request.receivedOn, declaredReplyBy: request.declaredReplyBy },
    checklist: [{ slot: "request-copy", status: "declared-readable" }, { slot: "receipt-record", status: "declared-readable" }],
    issues: [], policySource: policy.source, humanReviewRequired: true,
  });
  expect(run({ request: { ...request, declaredReplyBy: null } })).toMatchObject({
    state: "ready-for-administrative-review", issues: ["reply-date-unstated"], dates: { declaredReplyBy: null },
  });
});

it("keeps materially missing, conflicting and pending evidence distinct", () => {
  const changed = { ...copy, itemId: "other-copy", source: ref("other") };
  const extra = { ...copy, itemId: "extra", slot: "supporting-index" };
  expect(run({ materials: [copy, changed, extra] })).toMatchObject({
    state: "held-for-review", extraItemIds: ["extra"],
    checklist: [{ status: "conflicting", evidence: [{ itemId: "copy" }, { itemId: "other-copy" }] }, { status: "missing" }],
  });
  expect(run({ materials: [{ ...copy, status: "needs-review" }, receipt] })).toMatchObject({
    state: "held-for-review", checklist: [{ status: "pending-review" }, {}],
  });
});

it("holds unknown region, mismatched policy, unknown receipt and conflicting declared dates", () => {
  expect(run({ request: { ...request, declaredRegion: "unknown", receivedOn: null, stewardRef: null } })).toMatchObject({
    state: "held-for-review", issues: ["region-unknown", "received-date-unknown", "steward-unknown"],
  });
  expect(run({ request: { ...request, declaredRegion: "CN", declaredReplyBy: { ...request.declaredReplyBy, date: "2026-01-01" } } }))
    .toMatchObject({ state: "held-for-review", issues: ["policy-region-mismatch", "declared-date-order-conflict"] });
});

it.each([
  [{ policy: { ...policy, projectId: "other" } }, "S120_PACKET_SCOPE_MISMATCH"],
  [{ materials: [{ ...copy, packetId: "other" }] }, "S120_PACKET_SCOPE_MISMATCH"],
  [{ materials: [copy, copy] }, "S120_INVALID_REQUIREMENT_OR_MATERIAL"],
  [{ policy: { ...policy, requiredSlots: ["receipt-record"] } }, "S120_INVALID_REQUIREMENT_OR_MATERIAL"],
  [{ request: { ...request, receivedOn: "2026-02-30" } }, "S120_INVALID_DAY"],
])("rejects inconsistent scope, identities and date values (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines party details, externally directed actions and statutory conclusions", () => {
  expect(() => run({ request: { ...request, contact: "person" } })).toThrow();
  expect(() => run({ fileMatterNow: true })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(DemandIntakeCandidateOutput.safeParse({ ...run(), statutoryDeadline: "2026-03-01" }).success).toBe(false);
});
