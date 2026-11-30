import { expect, it, vi } from "vitest";
import { readS084CutoffControl } from "../../src/application/work-content/read-s084-cutoff-control";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("org"), userId: "member" };
const scope = { projectId: "project", period: "2026-10" };
const policy = { resolveProject: async () => scope.projectId };
const locator = { artifactId: "cutoff", versionId: "cutoff-v1" };
const row = (entryId: string, serviceDate: string | null, postingPeriod: string | null) =>
  ({ entryId, serviceDate, postingPeriod, anchor: `${entryId}-row` });
const match = row("aligned", "2026-10-31", "2026-10");
const build = (rows = [match], changes = {}) => {
  const bytes = Buffer.from(JSON.stringify({
    ...scope, kind: "monthly-cutoff-observations", syntheticOnly: true, coverage: "complete-synthetic-sample", rows, ...changes,
  }));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { request: { ...scope, snapshot: { ...locator, sha256 } },
    stored: { bytes, metadata: { ...locator, contentHash: sha256, sizeBytes: bytes.length } } };
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (fixture = build(), read = reader().mockResolvedValueOnce(fixture.stored)) =>
  readS084CutoffControl(policy, { readCurrentBytes: read }, actor, fixture.request);

it("flags late and early postings touching the period and preserves exact anchors", async () => {
  const fixture = build([match, row("late", "2026-10-31", "2026-11"),
    row("early", "2026-11-01", "2026-10"), row("unrelated", "2026-08-01", "2026-09")]);
  const read = reader().mockResolvedValueOnce(fixture.stored);
  await expect(run(fixture, read)).resolves.toMatchObject({
    state: "open-exceptions", observedExceptionCount: 2, requiresHumanDecision: true, source: fixture.request.snapshot,
    findings: [{ status: "aligned" }, { status: "cutoff-difference", anchor: "late-row" },
      { status: "cutoff-difference", anchor: "early-row" }, { status: "outside-period" }],
  });
  expect(read).toHaveBeenCalledWith(actor.orgId, actor.userId, scope.projectId, {
    versionId: locator.versionId, expectedSha256: fixture.request.snapshot.sha256,
  });
});

it("requires pertinent complete evidence and never treats absent dates or partial scope as ready", async () => {
  await expect(run()).resolves.toMatchObject({ state: "evidence-ready", observedExceptionCount: 0 });
  for (const fixture of [build([]), build([row("other", "2026-09-30", "2026-09")]),
    build([match, row("unknown", null, "2026-10")]), build([match], { coverage: "partial" })]) {
    await expect(run(fixture)).resolves.toMatchObject({ state: "unknown", observedExceptionCount: 0 });
  }
});

it("rejects malformed or unrelated stored data", async () => {
  for (const fixture of [build([match, match]), build([row("impossible", "2026-02-30", "2026-10")]),
    build([match], { period: "2026-11" }), build([match], { projectId: "other" })]) {
    await expect(run(fixture)).resolves.toBeNull();
  }
});

it("withholds stale, denied, altered or untrusted evidence", async () => {
  for (const failure of [new ProjectSourceVersionStale(), new Error("denied")]) {
    await expect(run(build(), reader().mockRejectedValue(failure))).resolves.toBeNull();
  }
  const fixture = build();
  await expect(run(fixture, reader().mockResolvedValue({ ...fixture.stored, bytes: Buffer.alloc(fixture.stored.bytes.length) }))).resolves.toBeNull();
  const read = reader();
  await expect(readS084CutoffControl(undefined, { readCurrentBytes: read }, actor, fixture.request)).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});
