import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { BusinessModelCandidateInput, BusinessModelCandidateOutput } from "@repo/contracts/business-model-candidate";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

import { prepareBusinessModelTrial, verifyBusinessModelTrial } from "../../src/application/skill/prepare-business-model-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const sample = {
  compatibility: "S199-synthetic-canvas-v1", syntheticOnly: true, mode: "decompose",
  subject: { name: "Synthetic venture", kind: "proposed-venture" },
  sources: [{ kind: "interview-summary", ref: "notes", asOf: "2026-11-01" },
    { kind: "document", ref: "unused", asOf: "2026-11-05" }],
  statements: [{ element: "customer-segments", statement: "Independent studios", sourceRef: "notes" },
    { element: "channels", statement: "Self-serve trial" }],
};
const forbidden = { ...sample, financials: { sourceRef: "notes" } };

function readPackage() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-business-model/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-business-model", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S199 executable package");
  return skill;
}

function sourceFixture(worksheet: unknown) {
  const orgId = toOrgId("s199-test-org");
  const actor = { orgId, userId: "worksheet-member" };
  const projectId = "synthetic-strategy";
  const bytes = Buffer.from(JSON.stringify(worksheet));
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const metadata = { artifactId: "worksheet", versionId: "worksheet-v1", contentHash: sha256, sizeBytes: bytes.length };
  const request = { compatibility: "S199-project-business-model-v1", source: { versionId: metadata.versionId, sha256 } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ metadata, bytes });
  const entry = readPackage();
  const versionId = "installed-test";
  const skill: PinnedSkillContent = { versionId, stableName: entry.stableName, name: entry.name, content: "",
    package: { skillId: "s199", versionId, files: entry.files } };
  const prepare = (sampleInput: unknown = request, pinned = skill) =>
    prepareBusinessModelTrial({ resolveProject }, { readCurrentBytes }, actor, pinned, JSON.stringify(sampleInput));
  return { prepare, request, skill, resolveProject, readCurrentBytes, metadata, bytes, actor, projectId };
}

it("executes the exact S199 candidate without elevating hypotheses or accepting financial inputs", async () => {
  const skill = readPackage();
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(BusinessModelCandidateInput.safeParse(sample).success).toBe(true);
  expect(BusinessModelCandidateInput.safeParse(forbidden).success).toBe(false);
  const second = { ...sample, statements: [{ element: "key-partners", statement: "Independent service teams" }] };
  const cases = [
    { id: "stated-with-unmapped-reference", input: sample },
    { id: "different-business-structure", input: second },
    { id: "unknown-reference", input: { ...sample, statements: [{ ...sample.statements[0], sourceRef: "other" }] } },
    { id: "duplicate-reference", input: { ...sample, sources: [...sample.sources, sample.sources[0]] } },
    { id: "unsupported-financial-input", input: forbidden },
  ];
  const records = [];
  for (const { id, input } of cases) {
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { decompose } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/decompose.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'canvas.json'), JSON.stringify(decompose(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "canvas.json");
    if (!raw) throw new Error("missing canvas");
    const output = BusinessModelCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    const fixture = sourceFixture(input);
    const prepared = await fixture.prepare();
    const rejectedChanges: string[] = [];
    if (id === "stated-with-unmapped-reference" || id === "different-business-structure") {
      if (!output.ok) throw new Error(output.error);
      if (!prepared) throw new Error("authorized worksheet did not resolve");
      expect(fixture.readCurrentBytes).toHaveBeenCalledWith(fixture.actor.orgId, fixture.actor.userId, fixture.projectId, {
        versionId: fixture.metadata.versionId, expectedSha256: fixture.metadata.contentHash,
      });
      const record = { source: prepared.source, canvas: output };
      expect(verifyBusinessModelTrial(prepared, record)).toBe(true);
      const reject = (name: string, mutate: (changed: typeof record) => void) => {
        const changed = structuredClone(record);
        mutate(changed);
        expect(verifyBusinessModelTrial(prepared, changed), name).toBe(false);
        rejectedChanges.push(name);
      };
      reject("wrong-source-version", changed => { changed.source.versionId = "other"; });
      reject("invented-statement", changed => { changed.canvas.canvas[0]!.entries = [{ evidenceState: "stated", statement: "Invented" }]; });
      reject("duplicate-element", changed => { changed.canvas.canvas[0]!.element = changed.canvas.canvas[1]!.element; });
      reject("unmapped-reference-removed", changed => { changed.canvas.unmappedSourceRefs.pop(); });
      const rows = new Map(output.canvas.map(item => [item.element, item.entries]));
      expect(rows.size).toBe(9);
      expect(output.sensitivity).toBe("exec-confidential");
      if (id === "stated-with-unmapped-reference") {
        expect(rows.get("customer-segments")).toEqual([{ evidenceState: "stated", statement: "Independent studios", sourceRef: "notes" }]);
        expect(rows.get("channels")).toEqual([{ evidenceState: "stated", statement: "Self-serve trial" }]);
        expect(rows.get("key-partners")).toEqual([{ evidenceState: "missing", statement: null }]);
        expect(output.unmappedSourceRefs).toEqual(["unused"]);
      } else {
        expect(rows.get("customer-segments")).toEqual([{ evidenceState: "missing", statement: null }]);
        expect(rows.get("key-partners")).toEqual([{ evidenceState: "stated", statement: "Independent service teams" }]);
        expect(output.unmappedSourceRefs).toEqual(["notes", "unused"]);
      }
      expect(output.limitations).toContain("unit-economics-not-evaluated");
    } else {
      expect(prepared).toBeNull();
      expect(output).toEqual({ ok: false, error: "BMODEL_INPUT_INVALID" });
    }
    records.push({ id, exitCode: execution.exitCode, prepared: prepared !== null, rejectedChanges, output });
  }
  if (process.env.WORK_STACK_S199_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S199_DEV_EVIDENCE, JSON.stringify({
      stableId: "S199", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "local structured synthetic canvas", independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("refuses unauthorized, stale, mismatched and caller-supplied worksheet data", async () => {
  const test = sourceFixture(sample);
  expect(await test.prepare({ ...test.request, worksheet: sample })).toBeNull();
  expect(await test.prepare(test.request, { ...test.skill, versionId: "wrong" })).toBeNull();
  test.resolveProject.mockResolvedValueOnce(null);
  expect(await test.prepare()).toBeNull();
  expect(test.readCurrentBytes).not.toHaveBeenCalled();
  test.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await test.prepare()).toBeNull();
  test.readCurrentBytes.mockResolvedValueOnce({ metadata: test.metadata, bytes: Buffer.alloc(test.bytes.length) });
  expect(await test.prepare()).toBeNull();
});
