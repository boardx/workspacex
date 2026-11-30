import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRenewalTrackingCandidate, prepareSyntheticRenewalTrackingTrial } from "../../src/application/skill/prepare-renewal-tracking-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic-o"), userId: "member", projectId: "synthetic-p" };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const asOf = "2028-02-29";
const terms = { agreementId: "agree", termsAnchor: "L1", automatic: true, renewalOn: "2028-03-02", noticeDays: 2 };
const agreement = source("terms", { syntheticOnly: true, kind: "renewal-agreement-terms", ...terms });
const noticeData = { syntheticOnly: true, kind: "renewal-notice-record", agreementId: "agree", sentOn: asOf, anchor: "L7" };
const notice = source("notice", noticeData);
const entry = { agreementId: "agree", termsAnchor: "L1", source: agreement.ref, recordedNotice: { source: notice.ref, anchor: "L7" } };
const registerData = { syntheticOnly: true, kind: "renewal-register", jurisdiction: "US", reviewLeadDays: 7, asOf, entries: [entry] };
const register = source("register", registerData);
const request = {
  syntheticOnly: true, intent: "track-supplied-renewal-terms", compatibility: "S116-project-renewal-register-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", asOf }, register: register.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticRenewalTrackingTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("recognizes the exact installed candidate and version", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-renewal-tracking/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "renewal-tracking", name: "Renewal Tracking", content: "", versionId: "local-s116",
    package: TrustedSkillPackage.parse({ skillId: "s116", versionId: "local-s116", files: pack.skills[0].files }),
  };
  expect(isExactRenewalTrackingCandidate(pinned)).toBe(true);
  expect(isExactRenewalTrackingCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("binds register, terms and recorded notice to one authorized scope and exact bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(notice.snapshot);
  const input = await prepare(read);
  expect(read.mock.calls).toEqual([register, agreement, notice].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(input?.register.agreements).toMatchObject([{
    ...terms, recordedNotice: { sentOn: asOf, anchor: "L7", source: { versionId: notice.ref.versionId, sha256: notice.ref.sha256 } },
  }]);
});

it("retains absent records and refuses caller facts or changed as-of", async () => {
  const noNotice = source("none", { ...registerData, entries: [{ ...entry, recordedNotice: null }] });
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { register: { ...register.ref, agreements: [terms] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(noNotice.snapshot);
  await expect(prepare(read, { register: noNotice.ref, scope: { ...request.scope, asOf: "2028-03-01" } })).resolves.toBeNull();
  read.mockResolvedValueOnce(noNotice.snapshot).mockResolvedValueOnce(agreement.snapshot);
  await expect(prepare(read, { register: noNotice.ref })).resolves.toMatchObject({
    register: { agreements: [{ recordedNotice: null }] },
  });
});

it("rejects notice evidence for another agreement or anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const changes of [{ agreementId: "other" }, { anchor: "other" }]) {
    const other = source("other-notice", { ...noticeData, ...changes });
    const changed = source("changed-register", { ...registerData,
      entries: [{ ...entry, recordedNotice: { source: other.ref, anchor: "L7" } }],
    });
    read.mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(agreement.snapshot).mockResolvedValueOnce(other.snapshot);
    await expect(prepare(read, { register: changed.ref })).resolves.toBeNull();
  }
});

it("rejects stale, denied or byte-altered notice instead of treating it as absent", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    read.mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(notice.snapshot.bytes);
  bytes[5] = (bytes[5] ?? 0) + 1;
  read.mockResolvedValueOnce(register.snapshot).mockResolvedValueOnce(agreement.snapshot)
    .mockResolvedValueOnce({ ...notice.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});
