import { expect, it, vi } from "vitest";
import { readS084SubledgerControl } from "../../src/application/work-content/read-s084-subledger-control";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("org"), userId: "member" };
const scope = { projectId: "project", period: "2026-10", controlGroup: "group" };
const policy = { resolveProject: async () => scope.projectId };
const row = (accountRef: string, totalMinor: string | null, prefix = "left") => ({ accountRef, totalMinor, anchor: prefix + "-" + accountRef });
const source = (artifactId: string, kind: string, changes = {}) => {
  const bytes = Buffer.from(JSON.stringify({
    ...scope, syntheticOnly: true, kind, currency: "USD", rows: [row("account", "9007199254740993", artifactId)], ...changes,
  }));
  const versionId = artifactId + "-v1";
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, value: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const sub = (changes = {}) => source("sub", "subledger-totals", changes);
const gl = (changes = {}) => source("gl", "general-ledger-control-totals", changes);
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (left = sub(), right = gl(), read = reader().mockResolvedValueOnce(left.value).mockResolvedValueOnce(right.value)) =>
  readS084SubledgerControl(policy, { readCurrentBytes: read }, actor, { ...scope, subledger: left.ref, generalLedger: right.ref });

it("ties out independently authorized balances and preserves both account anchors", async () => {
  const left = sub();
  const right = gl();
  const read = reader().mockResolvedValueOnce(left.value).mockResolvedValueOnce(right.value);
  await expect(run(left, right, read)).resolves.toMatchObject({
    check: "subledger-tie-out", state: "evidence-ready", requiresHumanDecision: true,
    findings: [{ status: "matched", deltaMinor: "0", subledgerAnchor: "sub-account", generalLedgerAnchor: "gl-account" }],
    sourceRefs: { subledger: left.ref, generalLedger: right.ref },
  });
  expect(read.mock.calls).toEqual([left, right].map(({ ref }) => [
    actor.orgId, actor.userId, scope.projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
});

it("checks per account without cancellation and separates positive findings from missing and zero", async () => {
  const left = sub({ rows: [row("a", "9007199254740993"), row("b", "-2"), row("c", "0"), row("d", null)] });
  const right = gl({ rows: [row("a", "9007199254740992"), row("b", "-1"), row("d", "0"), row("e", "0")] });
  await expect(run(left, right)).resolves.toMatchObject({
    state: "open-exceptions", observedDifferences: 2, findings: [
      { status: "difference", deltaMinor: "1" }, { status: "difference", deltaMinor: "-1" },
      { status: "missing-general-ledger", deltaMinor: null }, { status: "unknown", deltaMinor: null },
      { status: "missing-subledger", deltaMinor: null },
    ],
  });
  await expect(run(sub({ rows: [] }), gl({ rows: [] }))).resolves.toMatchObject({ state: "unknown", findings: [] });
});

it("rejects duplicates, foreign scope, mixed currencies and aliased sources", async () => {
  for (const changes of [{ rows: [row("same", "2"), row("same", "2")] }, { period: "2026-09" },
    { projectId: "other" }, { controlGroup: "other" }, { currency: "CNY" }]) {
    await expect(run(sub(), gl(changes))).resolves.toBeNull();
  }
  const read = reader();
  await expect(run(sub(), sub(), read)).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("fails closed on stale, revoked or changed source bytes", async () => {
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    await expect(run(sub(), gl(), reader().mockResolvedValueOnce(sub().value).mockRejectedValueOnce(error))).resolves.toBeNull();
  }
  const source = gl();
  const changed = { ...source.value, bytes: Buffer.alloc(source.value.bytes.length) };
  await expect(run(sub(), source, reader().mockResolvedValueOnce(sub().value).mockResolvedValueOnce(changed))).resolves.toBeNull();
});
