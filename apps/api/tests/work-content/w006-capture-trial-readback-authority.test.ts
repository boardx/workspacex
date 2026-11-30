import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { mayReadKnowledgeCaptureTrial } from "../../src/application/skill/prepare-knowledge-capture-trial";
import { toOrgId } from "../../src/domain/org-id";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("synthetic"), userId: "member" };
const versionId = "installed";
const file = new URL("../../../../skills/starter-packs/work-knowledge-capture/0.1.0.json", import.meta.url);
const pack = verifySkillStarterPack(JSON.parse(readFileSync(file, "utf8")), { packId: "work-knowledge-capture", packVersion: "0.1.0" });
const pinned = { versionId, name: "Knowledge Capture", stableName: "knowledge-capture", content: "",
  package: { versionId, skillId: "s016", files: pack.skills[0]!.files } };
const bytes = Buffer.from("Fact: Test evidence.");
const hash = versionContentHash([computeContentHash(bytes)]);
const time = "2026-02-01T00:00:00Z";
const metadata = { artifactId: "artifact", versionId: "source-version", sizeBytes: bytes.length, contentHash: hash };
const row = {
  status: "succeeded", versionId, artifacts: [{ name: "knowledge-capture-draft.json" }],
  sampleInput: JSON.stringify({
    compatibility: "S016-project-capture-v1", syntheticOnly: true,
    source: { versionId: metadata.versionId, sha256: hash }, locale: "en-US", maxRecords: 2,
  }),
};
function deps() {
  return {
    policy: { resolveProject: vi.fn(async () => "authorized-project") },
    readPinnedSkills: vi.fn(async () => [pinned]),
    sources: { readCurrentBytes: vi.fn(async () => ({ bytes, metadata })) },
    artifacts: { findVersion: vi.fn(async () => ({
      id: metadata.versionId, artifactId: metadata.artifactId, contentHash: hash, sizeBytes: bytes.length,
      mime: "text/plain", pinnedAt: time, versionNumber: 1, objectStorageKey: "fixture-key",
      pinnedBy: actor.userId, contextPackId: null,
    })) },
    now: () => new Date(time),
  };
}

it("revalidates precise source through existing project authority for successful private S016 results", async () => {
  const ports = deps();
  await expect(mayReadKnowledgeCaptureTrial(ports, actor, row)).resolves.toBe(true);
  expect(ports.sources?.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, "authorized-project",
    { versionId: metadata.versionId, expectedSha256: hash });
});

it("suppresses successful private S016 readback after revocation, source rollover or missing immutable Skill", async () => {
  const base = deps();
  await expect(mayReadKnowledgeCaptureTrial({ ...base, policy: { resolveProject: async () => null } }, actor, row)).resolves.toBe(false);
  await expect(mayReadKnowledgeCaptureTrial({ ...base, sources: {
    readCurrentBytes: async () => { throw Error("source revoked or stale"); },
  } }, actor, row)).resolves.toBe(false);
  await expect(mayReadKnowledgeCaptureTrial({ ...base, readPinnedSkills: async () => [] }, actor, row)).resolves.toBe(false);
});

it("preserves states and ordinary historical trial results without strict S016 source lookups", async () => {
  const ports = deps();
  for (const other of [{ ...row, status: "running" }, { ...row, status: "failed" }, { ...row, sampleInput: "legacy" },
    { ...row, artifacts: [{ name: "other.json" }] },
  ]) await expect(mayReadKnowledgeCaptureTrial(ports, actor, other)).resolves.toBe(true);
  expect(ports.readPinnedSkills).not.toHaveBeenCalled();
});
