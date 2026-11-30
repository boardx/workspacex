import { expect, it, vi } from "vitest";
import { readS084BankControl } from "../../src/application/work-content/read-s084-bank-control";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("org"), userId: "member" };
const scope = { projectId: "project", accountId: "account", period: "2026-10" };
const policy = { resolveProject: async () => scope.projectId };
const source = (artifactId: string, kind: string, changes = {}) => {
  const bytes = Buffer.from(JSON.stringify({
    ...scope, syntheticOnly: true, kind, currency: "USD", adjustedBalanceMinor: "9007199254740993",
    unresolvedCount: 0, anchor: `${artifactId}-row`, ...changes,
  }));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, value: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const bank = (changes = {}) => source("bank", "bank-closing-summary", changes);
const ledger = (changes = {}) => source("ledger", "ledger-cash-summary", changes);
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (left = bank(), right = ledger(), read = reader().mockResolvedValueOnce(left.value).mockResolvedValueOnce(right.value)) =>
  readS084BankControl(policy, { readCurrentBytes: read }, actor, { ...scope, bank: left.ref, ledger: right.ref });

it("reconciles exact independent balances and carries both anchors while preserving human review", async () => {
  const a = bank();
  const b = ledger();
  const read = reader().mockResolvedValueOnce(a.value).mockResolvedValueOnce(b.value);
  await expect(run(a, b, read)).resolves.toMatchObject({
    check: "bank-reconciliation", period: scope.period, state: "evidence-ready", deltaMinor: "0", requiresHumanDecision: true,
    sourceRefs: { bank: { ...a.ref, anchor: "bank-row" }, ledger: { ...b.ref, anchor: "ledger-row" } },
  });
  expect(read.mock.calls).toEqual([a, b].map(({ ref }) => [
    actor.orgId, actor.userId, scope.projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
});

it("distinguishes minor-unit discrepancies and known exceptions from unknown evidence", async () => {
  await expect(run(bank(), ledger({ adjustedBalanceMinor: "9007199254740992" }))).resolves.toMatchObject({ state: "open-exceptions", deltaMinor: "1" });
  await expect(run(bank({ unresolvedCount: 1 }), ledger({ adjustedBalanceMinor: null }))).resolves.toMatchObject({ state: "open-exceptions", deltaMinor: null });
  await expect(run(bank(), ledger({ unresolvedCount: null }))).resolves.toMatchObject({ state: "unknown", deltaMinor: "0" });
});

it("refuses foreign-period, foreign-account, mixed-currency, and non-independent sources", async () => {
  for (const changes of [{ period: "2026-09" }, { accountId: "other" }, { currency: "CNY" }, { projectId: "other" }]) {
    await expect(run(bank(), ledger(changes))).resolves.toBeNull();
  }
  const read = reader();
  await expect(run(bank(), bank(), read)).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("refuses stale, denied, or changed source bytes", async () => {
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    await expect(run(bank(), ledger(), reader().mockResolvedValueOnce(bank().value).mockRejectedValueOnce(error))).resolves.toBeNull();
  }
  const b = ledger();
  const changed = { ...b.value, bytes: Buffer.alloc(b.value.bytes.length) };
  await expect(run(bank(), b, reader().mockResolvedValueOnce(bank().value).mockResolvedValueOnce(changed))).resolves.toBeNull();
});
