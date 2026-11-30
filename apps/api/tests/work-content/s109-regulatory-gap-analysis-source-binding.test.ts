import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { isExactRegulatoryGapAnalysisCandidate, prepareSyntheticRegulatoryGapAnalysisTrial } from "../../src/application/skill/prepare-regulatory-gap-analysis-trial";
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
const asOf = "2026-11-30";
const checklist = source("checklist", {
  syntheticOnly: true, kind: "regulatory-gap-checklist", jurisdiction: "US",
  requirements: [{ requirementId: "requirement", controlId: "retention", effectiveFrom: "2026-11-01" }],
});
const fields = { controlId: "retention", observedOn: "2026-11-29", state: "unknown", anchor: "R4" };
const observation = source("observation", { syntheticOnly: true, kind: "control-observation", ...fields });
const registerData = {
  syntheticOnly: true, kind: "control-register", asOf, checklist: checklist.ref,
  entries: [{ source: observation.ref, controlId: "retention", anchor: "R4" }],
};
const controlRegister = source("register", registerData);
const request = {
  syntheticOnly: true, intent: "compare-controls-to-supplied-requirements", compatibility: "S109-project-control-gap-v1",
  scope: { projectId: actor.projectId, jurisdiction: "US", asOf },
  checklist: checklist.ref, controlRegister: controlRegister.ref,
};
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSyntheticRegulatoryGapAnalysisTrial({ readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("matches only the installed exact candidate package and version", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-regulatory-gap-analysis/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "regulatory-gap-analysis", name: "Regulatory Gap Analysis", content: "", versionId: "local-s109",
    package: TrustedSkillPackage.parse({ skillId: "s109", versionId: "local-s109", files: pack.skills[0].files }),
  };
  expect(isExactRegulatoryGapAnalysisCandidate(candidate)).toBe(true);
  expect(isExactRegulatoryGapAnalysisCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("reads all artifacts as the same member and preserves source-owned unknown state", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
    .mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockResolvedValueOnce(observation.snapshot);
  const result = await prepare(read);
  expect(read.mock.calls).toEqual([checklist, controlRegister, observation].map(item => [
    actor.orgId, actor.userId, actor.projectId, { versionId: item.ref.versionId, expectedSha256: item.ref.sha256 },
  ]));
  expect(result?.controlRegister.observations).toEqual([{
    ...fields, source: { versionId: observation.ref.versionId, sha256: observation.ref.sha256 },
  }]);
});

it("fails before deriving observations from a caller-selected project, date or inline facts", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepare(read, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(read, { controlRegister: { ...request.controlRegister, observations: [fields] } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot);
  await expect(prepare(read, { scope: { ...request.scope, asOf: "2026-12-01" } })).resolves.toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});

it("rejects a register bound to a different checklist, a duplicated source or an incorrect anchor", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const unbound = source("unbound", { ...registerData, checklist: { ...checklist.ref, sha256: "0".repeat(64) } });
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(unbound.snapshot);
  await expect(prepare(read, { controlRegister: unbound.ref })).resolves.toBeNull();
  for (const entries of [[registerData.entries[0], registerData.entries[0]], [{ ...registerData.entries[0], anchor: "other" }]]) {
    const changed = source("changed", { ...registerData, entries });
    read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(changed.snapshot).mockResolvedValueOnce(observation.snapshot);
    await expect(prepare(read, { controlRegister: changed.ref })).resolves.toBeNull();
  }
});

it("rejects denied, stale and altered observation bytes", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  for (const error of [new Error("denied"), new ProjectSourceVersionStale()]) {
    read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot).mockRejectedValueOnce(error);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changed = Buffer.from(observation.snapshot.bytes);
  changed[6] = (changed[6] ?? 0) + 1;
  read.mockResolvedValueOnce(checklist.snapshot).mockResolvedValueOnce(controlRegister.snapshot)
    .mockResolvedValueOnce({ ...observation.snapshot, bytes: changed });
  await expect(prepare(read)).resolves.toBeNull();
});
