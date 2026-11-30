import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactEscalationRoutingCandidate, prepareSyntheticEscalationRoutingTrial } from "../../src/application/skill/prepare-escalation-routing-trial";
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
const scope = { projectId: actor.projectId, jurisdiction: "US", matterId: "matter-a" };
const metadata = { syntheticOnly: true, jurisdiction: scope.jurisdiction };
const classificationData = { ...metadata, kind: "matter-classification", matterId: scope.matterId,
  lane: "contract-review", severity: "elevated", anchor: "classification-L1" };
const classification = source("classification", classificationData);
const rules = [{ ruleId: "r1", lane: "contract-review", severity: "elevated", queueRef: "synthetic-queue", anchor: "rule-L1", enabled: true }];
const tableData = { ...metadata, kind: "matter-route-table", rules };
const routeTable = source("table", tableData);
const request = {
  syntheticOnly: true, intent: "draft-matter-escalation-route", compatibility: "S117-project-routing-draft-v1",
  scope, classification: classification.ref, routeTable: routeTable.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], updates = {}) =>
  prepareSyntheticEscalationRoutingTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...updates }));

const pinnedCandidate = () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-escalation-routing/0.1.0.json", import.meta.url), "utf8"));
  const pinned: PinnedSkillContent = {
    stableName: "escalation-routing", name: "Escalation Routing", content: "", versionId: "local-s117",
    package: TrustedSkillPackage.parse({ skillId: "s117", versionId: "local-s117", files: pack.skills[0].files }),
  };
  return pinned;
};

it("matches the exact candidate content and owning version", () => {
  const pinned = pinnedCandidate();
  expect(isExactEscalationRoutingCandidate(pinned)).toBe(true);
  expect(isExactEscalationRoutingCandidate({ ...pinned, versionId: "other" })).toBe(false);
});

it("loads exact current classification and route table under one authorized member", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(classification.snapshot).mockResolvedValueOnce(routeTable.snapshot);
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([classification, routeTable].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(prepared).toMatchObject({
    scope, classification: { matterId: scope.matterId, lane: "contract-review", severity: "elevated", anchor: "classification-L1",
      source: { versionId: classification.ref.versionId, sha256: classification.ref.sha256 } },
    routeTable: { rules, source: { versionId: routeTable.ref.versionId, sha256: routeTable.ref.sha256 } },
  });
});

it("blocks cross-project, repeated artifacts, and caller-selected severity or routes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { routeTable: classification.ref })).resolves.toBeNull();
  await expect(prepare(read, { classification: { ...classification.ref, severity: "urgent" } })).resolves.toBeNull();
  await expect(prepare(read, { routeTable: { ...routeTable.ref, rules } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("binds matter and jurisdiction to the source and retains wrong-table overlay for the candidate hold", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const mismatchedScope of [{ ...scope, matterId: "other" }, { ...scope, jurisdiction: "CN" }]) {
    read.mockResolvedValueOnce(classification.snapshot).mockResolvedValueOnce(routeTable.snapshot);
    await expect(prepare(read, { scope: mismatchedScope })).resolves.toBeNull();
  }
  const other = source("other-table", { ...tableData, jurisdiction: "CN" });
  read.mockResolvedValueOnce(classification.snapshot).mockResolvedValueOnce(other.snapshot);
  await expect(prepare(read, { routeTable: other.ref })).resolves.toMatchObject({
    scope, routeTable: { jurisdiction: "CN" },
  });
});

it("refuses stale, denied and altered route table bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(classification.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(routeTable.snapshot.bytes);
  bytes[6] = (bytes[6] ?? 0) + 1;
  read.mockResolvedValueOnce(classification.snapshot).mockResolvedValueOnce({ ...routeTable.snapshot, bytes });
  await expect(prepare(read)).resolves.toBeNull();
});
