import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { verifyS003ProjectLedger } from "../../src/application/research/verify-s003-project-ledger";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic-org"), userId: "member", threadId: "thread", projectId: "project" };
const content = "Queue entries moved to review after intake.";
const sourceVersion = "artifact-v1@sha256:" + createHash("sha256").update(content).digest("hex");
const observed = "2026-11-30T09:00:00.000Z";
const result = {
  sourceId: "segment:seg", sourceVersion, content, contentKind: "indexed-segment",
  citationAnchor: { kind: "indexed-segment", projectId: "project", segmentId: "seg", artifactId: "artifact",
    artifactVersionId: "artifact-v1", anchor: { kind: "page", locator: "2" } },
  accessibleAt: observed, truncated: false,
};
const hit = {
  hitId: "hit", sourceId: result.sourceId, versionId: sourceVersion, citationAnchor: "page:2",
  accessibleAt: "2026-11-30T08:00:00.000Z", relation: "supports", excerpt: "moved to review",
};
const item = { itemId: "question", claimToVerify: "Queue changed", queriesRun: [], status: "answered", hits: [hit] };
const ledger = {
  question: "What changed?", queryType: "status", queryTypeInferred: false,
  scopeDeclared: { scopes: ["organization-index"], projectIds: ["project"], declaredAt: observed },
  items: [item], coverageGaps: [], injectionFlags: [],
};

it("rebinds the exact excerpt to the current authorized read, leaving claimed support out", async () => {
  const read = vi.fn().mockResolvedValue(result);
  const verified = await verifyS003ProjectLedger({ read }, actor, ledger);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(actor, {
    projectId: actor.projectId, sourceId: hit.sourceId, versionId: hit.versionId,
  });
  expect(verified).toEqual({ verified: [{
    itemId: item.itemId, hitId: hit.hitId, sourceId: hit.sourceId, versionId: sourceVersion,
    citationAnchor: result.citationAnchor, accessibleAt: observed, excerpt: hit.excerpt,
  }], unavailableHitIds: [] });
});

it.each([
  { name: "version changed", value: { ...result, sourceVersion: "other" } },
  { name: "different project", value: { ...result, citationAnchor: { ...result.citationAnchor, projectId: "other" } } },
  { name: "different anchor", value: { ...result, citationAnchor: { ...result.citationAnchor, anchor: { kind: "page", locator: "3" } } } },
  { name: "different content", value: { ...result, content: content + " Different." } },
  { name: "truncated content", value: { ...result, truncated: true } },
])("withholds the hit when $name", async ({ value }) => {
  const read = vi.fn().mockResolvedValue(value);
  expect(await verifyS003ProjectLedger({ read }, actor, ledger)).toEqual({ verified: [], unavailableHitIds: [hit.hitId] });
});

it("does not expose failed reads or treat unversioned metadata as evidence", async () => {
  const read = vi.fn().mockRejectedValue(new Error("private test data"));
  const metadataHit = { ...hit, hitId: "project-overview", sourceId: "project:project" };
  const draft = { ...ledger, items: [{ ...item, hits: [hit, metadataHit] }] };
  expect(await verifyS003ProjectLedger({ read }, actor, draft)).toEqual({
    verified: [], unavailableHitIds: [hit.hitId, metadataHit.hitId],
  });
  expect(read).toHaveBeenCalledTimes(1);
  read.mockClear();
  expect(await verifyS003ProjectLedger({ read }, actor,
    { ...ledger, scopeDeclared: { ...ledger.scopeDeclared, projectIds: ["other"] } })).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
