import { expect, it, vi } from "vitest";
import { readS084JournalControl } from "../../src/application/work-content/read-s084-journal-control";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
const actor = { orgId: toOrgId("org"), userId: "member" };
const scope = { projectId: "demo", period: "2026-10" };
const policy = { resolveProject: async () => scope.projectId };
const locator = { artifactId: "journal", versionId: "journal-v1" };
const row = { entryId: "entry", preparerRef: "preparer", anchor: "entry-L1",
  review: { reviewerRef: "reviewer", result: "no-issue-recorded", anchor: "review-L1" } };
const fixture = (changes = {}) => {
  const bytes = Buffer.from(JSON.stringify({
    ...scope, syntheticOnly: true, kind: "monthly-journal-review-register", coverage: "complete-synthetic-sample", rows: [row], ...changes,
  }));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { request: { ...scope, register: { ...locator, sha256 } },
    result: { bytes, metadata: { ...locator, contentHash: sha256, sizeBytes: bytes.length } } };
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (input = fixture(), readCurrentBytes = reader().mockResolvedValueOnce(input.result)) =>
  readS084JournalControl(policy, { readCurrentBytes }, actor, input.request);

it("retains exact anchors for a recorded no-issue sample while requiring human review", async () => {
  const input = fixture();
  const read = reader().mockResolvedValueOnce(input.result);
  await expect(run(input, read)).resolves.toMatchObject({
    check: "journal-review", state: "evidence-ready", observedExceptions: 0,
    findings: [{ status: "no-issue-recorded", journalAnchor: row.anchor, reviewAnchor: row.review.anchor }],
    source: input.request.register, requiresHumanDecision: true,
  });
  expect(read).toHaveBeenCalledWith(actor.orgId, actor.userId, scope.projectId, {
    versionId: locator.versionId, expectedSha256: input.request.register.sha256,
  });
});

it("reports recorded issues and same-person review separately from unknowns", async () => {
  const input = fixture({ rows: [
    { ...row, review: { ...row.review, reviewerRef: row.preparerRef } },
    { ...row, entryId: "two", review: { ...row.review, reviewerRef: null, result: "issue-open" } },
    { ...row, entryId: "three", review: null },
  ] });
  await expect(run(input)).resolves.toMatchObject({
    state: "open-exceptions", observedExceptions: 2, findings: [{ status: "same-person" }, { status: "issue-open" }, { status: "review-unverified" }],
  });
});

it("does not turn partial coverage, empty samples, pending reviews or missing identities into readiness", async () => {
  for (const changes of [{ coverage: "partial" }, { rows: [] }, { rows: [{ ...row, preparerRef: null }] },
    { rows: [{ ...row, review: { ...row.review, result: "pending" } }] }]) {
    await expect(run(fixture(changes))).resolves.toMatchObject({ state: "unknown", observedExceptions: 0 });
  }
});

it("rejects duplicate, stale, denied, altered and foreign sources", async () => {
  for (const changes of [{ rows: [row, row] }, { period: "2026-09" }, { projectId: "other" }]) {
    await expect(run(fixture(changes))).resolves.toBeNull();
  }
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    await expect(run(fixture(), reader().mockRejectedValueOnce(error))).resolves.toBeNull();
  }
  const input = fixture();
  await expect(run(input, reader().mockResolvedValueOnce({ ...input.result, bytes: Buffer.alloc(input.result.bytes.length) }))).resolves.toBeNull();
});
