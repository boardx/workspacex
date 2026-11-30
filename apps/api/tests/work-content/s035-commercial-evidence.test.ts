import { expect, it, vi } from "vitest";
import { readS035CommercialEvidence } from "../../src/application/work-content/read-s035-commercial-evidence";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
const actor = { orgId: toOrgId("org"), userId: "member" };
const scope = { projectId: "project", accountId: "account", periodId: "period" };
const locator = { artifactId: "commercial", versionId: "v1" };
const resolver = { resolveProject: async () => scope.projectId };
const snapshot = (changes = {}) => {
  const bytes = Buffer.from(JSON.stringify({
    syntheticOnly: true, kind: "account-commercial-evidence", ...scope, anchor: "line-1",
    overdueDays: 60, contractionObserved: false, ...changes,
  }));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { ...scope, ...locator, sha256 },
    result: { bytes, metadata: { ...locator, contentHash: sha256, sizeBytes: bytes.length } } };
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();

it("checks the actual bound fields, using a strict greater-than 60-day threshold", async () => {
  for (const [days, contraction, finding] of [[61, true, "red"], [60, false, "green"], [60, true, "amber"], [null, false, "not-visible"], [null, true, "amber"], [20, null, "not-visible"]] as const) {
    const source = snapshot({ overdueDays: days, contractionObserved: contraction });
    const read = reader().mockResolvedValue(source.result);
    await expect(readS035CommercialEvidence(resolver, { readCurrentBytes: read }, actor, source.ref)).resolves.toEqual({
      accountId: scope.accountId, periodId: scope.periodId, finding, renewalEvidence: "unavailable", humanReviewRequired: true,
      complete: days !== null && contraction !== null, evidence: { ...locator, sha256: source.ref.sha256, anchor: "line-1" },
    });
    expect(read).toHaveBeenCalledWith(actor.orgId, actor.userId, scope.projectId, {
      versionId: locator.versionId, expectedSha256: source.ref.sha256,
    });
  }
});

it("rejects untrusted selection, another account/period and caller-supplied findings", async () => {
  const source = snapshot();
  const read = reader().mockResolvedValue(source.result);
  await expect(readS035CommercialEvidence(undefined, { readCurrentBytes: read }, actor, source.ref)).resolves.toBeNull();
  await expect(readS035CommercialEvidence(resolver, { readCurrentBytes: read }, actor, { ...source.ref, finding: "red" })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  await expect(readS035CommercialEvidence(resolver, { readCurrentBytes: read }, actor, { ...source.ref, accountId: "other" })).resolves.toBeNull();
  await expect(readS035CommercialEvidence(resolver, { readCurrentBytes: read }, actor, { ...source.ref, periodId: "other" })).resolves.toBeNull();
});

it("does not accept stale, denied, changed or self-declared renewal data", async () => {
  const source = snapshot();
  const read = reader().mockRejectedValueOnce(new ProjectSourceVersionStale()).mockRejectedValueOnce(new Error("denied"))
    .mockResolvedValueOnce({ ...source.result, bytes: Buffer.alloc(source.result.bytes.length) });
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(readS035CommercialEvidence(resolver, { readCurrentBytes: read }, actor, source.ref)).resolves.toBeNull();
  }
  const unauthorized = snapshot({ s033Verdict: "on-track" });
  await expect(readS035CommercialEvidence(resolver, { readCurrentBytes: reader().mockResolvedValue(unauthorized.result) }, actor, unauthorized.ref)).resolves.toBeNull();
});
