import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { SopCompileOutput } from "@repo/contracts/sop-authoring-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactSopAuthoringCandidate, prepareSopAuthoringTrial } from "../../src/application/skill/prepare-sop-authoring-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { sample } from "./support/sop-source-fixture";

const actor = { orgId: toOrgId("s019-source"), userId: "member" };
const projectId = "synthetic-sop-project";

function sampleSource() {
  const input = sample();
  const { ref: _ref, ...material } = input.materials[0]!;
  return {
    audience: input.audience,
    snapshot: {
      kind: "synthetic-sop-structured-source-v1",
      process: {
        ...material,
        steps: material.steps.map(({ evidence: _evidence, changeOrigin: _changeOrigin, ...step }) => step),
        exceptions: material.exceptions.map(({ evidence: _evidence, ...exception }) => exception),
      },
    },
  };
}

function fixture(snapshot: unknown = sampleSource().snapshot) {
  const bytes = Buffer.from(JSON.stringify(snapshot));
  const versionId = "source-v2";
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const artifactId = "source-doc";
  const request = {
    compatibility: "S019-project-structured-sop-v1", audience: sampleSource().audience, source: { versionId, sha256 },
  };
  const resolved = { bytes, metadata: { versionId, artifactId, contentHash: sha256, sizeBytes: bytes.length } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(resolved);
  const prepare = (input: unknown = request) => prepareSopAuthoringTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, artifactId, resolved, resolveProject, readCurrentBytes, prepare };
}

it("compiles the exactly bound S019 package with evidence derived from the current upload", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-sop/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-sop", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S019 package");
  const pinned = {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "skill-v1",
    package: { skillId: "s019", versionId: "skill-v1", files: [...skill.files] },
  };
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(isExactSopAuthoringCandidate(pinned)).toBe(true);
  expect(isExactSopAuthoringCandidate({ ...pinned, versionId: "wrong-v1" })).toBe(false);

  const { artifactId, request, readCurrentBytes, prepare } = fixture();
  const prepared = await prepare();
  if (!prepared) throw new Error("authorized source not prepared");
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
    versionId: request.source.versionId, expectedSha256: request.source.sha256,
  });
  const ref = { kind: "artifact", id: artifactId, version: request.source.versionId };
  expect(prepared.source).toMatchObject({ ...ref, sha256: request.source.sha256 });
  expect(prepared.input.sources).toEqual([ref]);

  const payload = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
  const execution = await executeScript({
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { compile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compile.cjs'));",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'draft.json'), JSON.stringify(compile(input)));",
    ].join("\n"),
    timeoutMs: 5_000,
  });
  expect(execution.exitCode, execution.stderr).toBe(0);
  const stored = execution.files.find(file => file.name === "draft.json");
  if (!stored) throw new Error("missing draft");
  const draft = SopCompileOutput.parse(JSON.parse(Buffer.from(stored.contentBase64, "base64").toString("utf8")));
  expect(draft.status).toBe("draft");
  expect(draft.provenance).toEqual([ref]);
  for (const step of draft.steps) expect(step.evidence).toEqual([ref]);
  for (const exception of draft.exceptions) expect(exception.evidence).toEqual([ref]);
  expect(Object.values(draft.approvalBlock).every(slot => slot.signedBy === null && slot.signedAt === null)).toBe(true);
});

it("refuses caller-supplied bodies, missing scope, stale bytes and authority claims in the upload", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, projectId: "other", materials: [] })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();

  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({
    ...scoped.resolved, bytes: Buffer.alloc(scoped.resolved.bytes.length, 0x41),
  });
  expect(await scoped.prepare()).toBeNull();

  const source = sampleSource().snapshot;
  const augmented = fixture({ ...source, process: { ...source.process, steps: [
    { ...source.process.steps[0], evidence: [{ kind: "artifact", id: "foreign", version: "foreign-v1" }] },
  ] } });
  expect(await augmented.prepare()).toBeNull();
});
