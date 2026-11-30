import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundOperatingForecastOutput } from "@repo/contracts/operating-forecast-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  operatingForecastTrialScript, isExactOperatingForecastSourceCandidate, prepareOperatingForecastTrial,
} from "../../src/application/skill/prepare-operating-forecast-trial";

const actor = { orgId: toOrgId("synthetic-operating-org"), userId: "member" };
const projectId = "synthetic-operating-project";
const common = { syntheticOnly: true, currency: "USD" };
const packId = "work-fp-and-a-forecast";

async function load(version: string) {
  const url = new URL(`../../../../skills/starter-packs/${packId}/${version}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion: version });
  const [skill] = pack.skills;
  ok(skill);
  const versionId = "synthetic-" + version;
  return {
    versionId, stableName: skill.stableName, content: "", name: skill.name,
    package: { skillId: skill.stableName, versionId, files: skill.files },
  };
}

function upload(id: string, document: unknown, artifactId = id + "-artifact") {
  const bytes = Buffer.from(JSON.stringify(document));
  const metadata = { versionId: id + "-version", artifactId, contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.length };
  return { document, bytes, metadata, ref: { versionId: metadata.versionId, sha256: metadata.contentHash } };
}

function fixture() {
  const driver = {
    month: "2026-10", scenario: "base",
    unitVolume: { value: "100", evidenceId: "volume" },
    unitPrice: { value: "30", evidenceId: "price" },
    variableCostPerUnit: { value: "20", evidenceId: "cost" },
    fixedCost: { value: "500", evidenceId: "fixed" },
  };
  const data = { ...common, drivers: [driver, {
    ...driver, scenario: "downside", unitVolume: { value: "30", evidenceId: "downside-volume" },
  }] };
  const file = upload("forecast", data);
  const invalid = upload("invalid", { ...data, drivers: [{ ...driver, month: "2026-13" }] });
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || !current || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = [file, invalid].find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S079-project-operating-forecast-v1", projectId, source: file.ref };
  return { data, file, invalid, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

test("uses exact current source, preserves arithmetic and retains only a operating forecast draft", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactOperatingForecastSourceCandidate(skill), true);
  equal(isExactOperatingForecastSourceCandidate(legacy), false);
  const { data, file, sources, request } = fixture();
  const prepared = await prepareOperatingForecastTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: operatingForecastTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["operating-forecast-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundOperatingForecastOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.source, { ...file.ref, projectId, artifactId: file.metadata.artifactId });
  deepStrictEqual(output.rows.map(row => row.drivers), data.drivers);
  deepStrictEqual(output.rows.map(row => [row.operatingResultMinorUnits, row.status]), [["500", "profit"], ["-200", "loss"]]);
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S079_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S079_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
  }
});

test("rejects wrong project, actor, version or digest and caller-provided amounts", async () => {
  const { sources, request } = fixture();
  const prepare = (input: unknown, user = actor) => prepareOperatingForecastTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, source: { ...request.source, versionId: "other-version" } }), null);
  equal(await prepare({ ...request, source: { ...request.source, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, drivers: [] }), null);
});

test("rejects unreadable, stale, invalid-schema and tampered stored bytes", async () => {
  const stale = fixture();
  stale.rollover();
  equal(await prepareOperatingForecastTrial(stale.sources, actor, JSON.stringify(stale.request)), null);
  const denied = fixture();
  denied.revoke();
  equal(await prepareOperatingForecastTrial(denied.sources, actor, JSON.stringify(denied.request)), null);
  const corrupt = fixture();
  equal(await prepareOperatingForecastTrial(corrupt.sources, actor, JSON.stringify({ ...corrupt.request, source: corrupt.invalid.ref })), null);
  corrupt.file.bytes[0] = 32;
  equal(await prepareOperatingForecastTrial(corrupt.sources, actor, JSON.stringify(corrupt.request)), null);
});
