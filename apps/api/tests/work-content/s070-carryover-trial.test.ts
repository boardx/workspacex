import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { prepareBoundS070CarryoverTrial } from "../../src/application/skill/prepare-s070-carryover-trial";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";

const sample = {
  syntheticOnly: true, market: "US", startDate: "2026-11-30", endDate: "2026-12-04", ceremonyHours: 0,
  members: [{ principalId: "member", allocation: 1, ptoDates: ["2026-12-01"],
    onCallDates: ["2026-12-01"], recurringMeetingHoursPerWeek: 0 }],
  mustItems: [{ candidateId: "awaiting-new-estimate", estimateSource: "missing" }],
  carryover: [{ candidateId: "existing", tier: "must", remainingPersonDays: 3,
    estimateSource: "carryover-remaining", carryReason: "underestimated", carryCount: 2 }],
};

function setup(input: unknown = sample, packVersion = "0.2.0") {
  const entry = JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-sprint-capacity/${packVersion}.json`, import.meta.url,
  ), "utf8")).skills[0];
  const skill: PinnedSkillContent = { versionId: "installed", name: "S070", stableName: "sprint-planning", content: "",
    package: { skillId: "s070", versionId: "installed", files: entry.files } };
  const actor = { orgId: toOrgId("org"), userId: "member" };
  const resolveProject = vi.fn().mockResolvedValue("synthetic-project");
  const bytes = Buffer.from(JSON.stringify(input));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const source = { artifactId: "evidence", versionId: "evidence-v2", sha256 };
  const request = { compatibility: "S070-project-carryover-capacity-v1", source };
  const metadata = { artifactId: source.artifactId, versionId: source.versionId, contentHash: sha256, sizeBytes: bytes.length };
  const readCurrentBytes = vi.fn().mockResolvedValue({ metadata, bytes });
  const prepare = (raw: unknown = request, candidate = skill) =>
    prepareBoundS070CarryoverTrial({ resolveProject }, { readCurrentBytes }, actor, candidate, JSON.stringify(raw));
  return { prepare, request, actor, resolveProject, readCurrentBytes, metadata, bytes, skill };
}

it("binds an authorized exact synthetic file to the versioned S070 method and executes its bytes", async () => {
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
  const file = execution.files[0]!;
  const output = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
  expect(output).toMatchObject({
    carryover: { status: "carryover-alone-exceeds-limit", remainingLoad: 3 },
    capacity: { committedLoadLimit: 2.4 },
  });
  expect(result!.matchesOutput(execution.files)).toBe(true);
  for (const tampered of [
    { ...output, carryover: { ...output.carryover, remainingLoad: 1 } },
    { ...output, capacity: { ...output.capacity, committedLoadLimit: 4 } },
    { ...output, carryover: { ...output.carryover, chronicCarryover: [] } },
  ]) {
    expect(result!.matchesOutput([{ ...file, contentBase64: Buffer.from(JSON.stringify(tampered)).toString("base64") }])).toBe(false);
  }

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
