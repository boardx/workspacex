import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareBoundS076HandoffScopeTrial } from "../../src/application/skill/prepare-s076-handoff-scope-trial";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";

const sample = {
  syntheticOnly: true, prototypeVersionId: "design-fixture-v2", requirementIds: ["R1", "R2"],
  requirementPriorities: [{ requirementId: "R2", priority: "must" }],
  screens: [{ screenIndex: 0, nodes: [{ nodeId: "n1", requirementIds: ["R1"] }] }],
  criteria: [{ criterionId: "c1", requirementId: "R1", screenIndex: 0, nodeIds: ["n1"] }],
  draftSlices: [{ draftId: "d1", kind: "vertical-slice", title: "Intake", criterionIds: ["c1"] }],
};

function setup(input: unknown = sample, packVersion = "0.2.0") {
  const entry = JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-design-traceability/${packVersion}.json`, import.meta.url,
  ), "utf8")).skills[0];
  const skill: PinnedSkillContent = { versionId: "installed", name: "S076", stableName: "design-handoff", content: "",
    package: { skillId: "s076", versionId: "installed", files: entry.files } };
  const actor = { orgId: toOrgId("org"), userId: "member" };
  const resolveProject = vi.fn().mockResolvedValue("synthetic-project");
  const bytes = Buffer.from(JSON.stringify(input));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const source = { artifactId: "evidence", versionId: "evidence-v2", sha256 };
  const request = { compatibility: "S076-project-handoff-scope-v1", source };
  const metadata = { artifactId: source.artifactId, versionId: source.versionId, contentHash: sha256, sizeBytes: bytes.length };
  const readCurrentBytes = vi.fn().mockResolvedValue({ metadata, bytes });
  const prepare = (raw: unknown = request, candidate = skill) =>
    prepareBoundS076HandoffScopeTrial({ resolveProject }, { readCurrentBytes }, actor, candidate, JSON.stringify(raw));
  return { prepare, request, actor, resolveProject, readCurrentBytes, metadata, bytes, skill };
}

it("binds an authorized exact synthetic file to the versioned S076 method and executes its bytes", async () => {
  const test = setup();
  const result = await test.prepare();
  expect(test.resolveProject).toHaveBeenCalledWith(test.actor);
  expect(test.readCurrentBytes).toHaveBeenCalledWith(test.actor.orgId, test.actor.userId, "synthetic-project",
    { versionId: test.request.source.versionId, expectedSha256: test.request.source.sha256 });
  expect(result).toMatchObject({ versionId: "installed", origin: {
    ...test.request.source, projectId: "synthetic-project", inputAuthority: "fixture-declared-project-file",
  } });
  const execution = await executeScript({
    inputFiles: test.skill.package!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: result!.script.split("\n").slice(1, -1).join("\n"), timeoutMs: 5_000,
  });
  expect(execution.exitCode, execution.stderr).toBe(0);
  expect(JSON.parse(Buffer.from(execution.files[0]!.contentBase64, "base64").toString("utf8"))).toMatchObject({
    scopeState: "blocked", uncoveredMust: ["R2"], gapsAcceptedBy: null,
  });
});

it("refuses inline authority, historical package and host project denial before reading", async () => {
  const test = setup();
  await expect(test.prepare({ ...test.request, projectId: "caller-project" })).resolves.toBeNull();
  const old = setup(sample, "0.1.0");
  await expect(old.prepare()).resolves.toBeNull();
  expect(old.readCurrentBytes).not.toHaveBeenCalled();
  test.resolveProject.mockResolvedValue(null);
  await expect(test.prepare()).resolves.toBeNull();
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
});

it("refuses stale or mismatched hashes and files without a valid synthetic scope fixture", async () => {
  const test = setup();
  test.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  await expect(test.prepare()).resolves.toBeNull();
  test.readCurrentBytes.mockResolvedValueOnce({ metadata: { ...test.metadata, artifactId: "other" }, bytes: test.bytes });
  await expect(test.prepare()).resolves.toBeNull();
  const changed = Buffer.from(test.bytes);
  changed[1] = 65;
  test.readCurrentBytes.mockResolvedValueOnce({ metadata: test.metadata, bytes: changed });
  await expect(test.prepare()).resolves.toBeNull();
  const noAuthority = setup({ ...sample, syntheticOnly: false });
  await expect(noAuthority.prepare()).resolves.toBeNull();
});
