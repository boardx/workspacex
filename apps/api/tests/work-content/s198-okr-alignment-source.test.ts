import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { OkrAlignmentCandidateOutput } from "@repo/contracts/okr-alignment-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactOkrAlignmentCandidate, prepareOkrAlignmentTrial } from "../../src/application/skill/prepare-okr-alignment-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s198-testing"), userId: "member" };
const projectId = "synthetic-okr";
const body = {
  compatibility: "S198-synthetic-cycle-v1",
  cycle: { name: "Synthetic Q1", start: "2027-01-01", end: "2027-03-31" },
  objectives: [
    { objectiveId: "company", level: "company", text: "Improve availability" },
    { objectiveId: "orphan", level: "team", text: "Improve availability" },
    { objectiveId: "explicit-team", level: "team", text: "Reduce failures", alignsTo: ["company"] },
  ],
  keyResults: [
    { krId: "output", objectiveId: "explicit-team", type: "output", target: 100, ownerRef: "team", metricRef: "ship-count" },
    { krId: "missing-refs", objectiveId: "unknown-objective", type: "outcome", baseline: 0 },
  ],
  config: { outputShareThreshold: 0.4 },
};

function fixture(data: unknown = body) {
  const bytes = Buffer.from(JSON.stringify(data));
  const metadata = { artifactId: "okr-index", versionId: "okr-index-v1", sizeBytes: bytes.byteLength,
    contentHash: versionContentHash([computeContentHash(bytes)]) };
  const request = { compatibility: "S198-project-okr-setup-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const prepare = (input: unknown = request) => prepareOkrAlignmentTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input),
  );
  return { request, bytes, metadata, resolveProject, readCurrentBytes, prepare };
}

it("checks exact S198 worksheet structure and never invents a link from similar text", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-okr-alignment/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-okr-alignment", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S198 package");
  expect(skill.semanticVersion).toBe("1.0.1");
  const pinned = {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "s198-candidate",
    package: { skillId: "s198", versionId: "s198-candidate", files: [...skill.files] },
  };
  expect(isExactOkrAlignmentCandidate(pinned)).toBe(true);
  expect(isExactOkrAlignmentCandidate({ ...pinned, versionId: "different" })).toBe(false);

  const cases = [
    { id: "explicit-edges-only", data: body },
    { id: "same-level-edge", data: { ...body, objectives: [...body.objectives.slice(0, 2),
      { ...body.objectives[2], alignsTo: ["orphan"] }] }, error: "OKR_ALIGNS_TO_LOWER_LEVEL" },
    { id: "backwards-cycle", data: { ...body, cycle: { ...body.cycle, end: "2026-12-31" } }, error: "OKR_CYCLE_MISMATCH" },
    { id: "empty-key-results", data: { ...body, keyResults: [] } },
  ];
  const records = [];
  for (const item of cases) {
    const scoped = fixture(item.data);
    const prepared = await scoped.prepare();
    if (!prepared) throw new Error("authorized fixture not prepared");
    expect(scoped.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: scoped.metadata.versionId, expectedSha256: scoped.metadata.contentHash,
    });
    const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(check(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const file = execution.files.find(item => item.name === "result.json");
    if (!file) throw new Error("missing S198 output");
    const output = OkrAlignmentCandidateOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
    if (item.error) {
      expect(output).toEqual({ ok: false, error: item.error });
    } else {
      expect(output).toMatchObject({
        ok: true, mode: "cycle-setup-check", source: prepared.source,
        alignment: { orphans: ["orphan"], edges: [{ from: "explicit-team", to: "company" }],
          levelsCoverage: { company: 1, division: 0, team: 2 } },
      });
      expect(output).not.toHaveProperty("midCycle");
      if (item.id === "empty-key-results") {
        expect(output).toMatchObject({ coverage: { outputShare: null, outputShareAboveThreshold: null } });
      } else {
        expect(output).toMatchObject({
          krQuality: [
            { krId: "output", flags: ["no-baseline", "output-type"] },
            { krId: "missing-refs", flags: ["no-target", "no-owner", "no-metric-source"] },
          ],
          coverage: {
            objectivesWithoutKr: ["company", "orphan"], krWithoutObjective: ["missing-refs"],
            outputShare: 0.5, outputShareAboveThreshold: true,
          },
          definitionRequests: [
            { krId: "output", need: "baseline" }, { krId: "missing-refs", need: "metric-definition" },
          ],
        });
      }
    }
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S198_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S198_DEV_EVIDENCE, JSON.stringify({
      stableId: "S198", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only exact structured synthetic source and local process",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("refuses caller facts, individual-level material, stale bytes and unavailable scope", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, projectId: "other", objectives: body.objectives })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();
  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({
    ...scoped, bytes: Buffer.alloc(scoped.bytes.byteLength, 0x41),
  });
  expect(await scoped.prepare()).toBeNull();
  expect(await fixture({ ...body, objectives: [{ ...body.objectives[0], level: "individual" }] }).prepare()).toBeNull();
});
