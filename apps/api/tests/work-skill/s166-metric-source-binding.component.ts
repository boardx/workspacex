import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { MetricDefinitionCandidateOutput } from "@repo/contracts/metric-definition-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  metricDefinitionTrialScript, isExactMetricDefinitionSourceCandidate, prepareMetricDefinitionTrial,
} from "../../src/application/skill/prepare-metric-definition-trial";

const actor = { orgId: toOrgId("synthetic-metric-org"), userId: "member" };
const projectId = "synthetic-metric-project";
const packId = "work-metric-definition";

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
  const catalog = {
    syntheticOnly: true, kind: "metric-field-catalog", anchor: "fields",
    scope: { projectId, population: "synthetic cases" },
    fields: [{ key: "quantity", kind: "integer", unit: "cases" }],
  };
  const file = upload("catalog", catalog);
  const wrongProject = upload("foreign", { ...catalog, scope: { ...catalog.scope, projectId: "foreign" } });
  const invalid = upload("invalid", { ...catalog, fields: [{ key: "quantity", kind: "invalid" }] });
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || !current || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = [file, wrongProject, invalid].find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256) throw Error("stale");
      return source;
    },
  };
  const request = {
    compatibility: "S166-project-field-catalog-v1", source: file.ref, projectId, intent: "Sum cases",
    coordinate: { metricId: "cases", version: "1.0.0" }, window: "iso-week-utc",
    calculation: { kind: "sum", field: "quantity" }, ownerRef: "proposed-owner",
  };
  return { catalog, file, wrongProject, invalid, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

async function execute(skill: Awaited<ReturnType<typeof load>>, prepared: NonNullable<Awaited<ReturnType<typeof prepareMetricDefinitionTrial>>>) {
  const result = await executeScript({
    script: metricDefinitionTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["metric-definition-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  return { bytes, output: MetricDefinitionCandidateOutput.parse(JSON.parse(bytes.toString("utf8"))) };
}

test("derives the exact draft from authorized source fields and versioned evidence", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactMetricDefinitionSourceCandidate(skill), true);
  equal(isExactMetricDefinitionSourceCandidate(legacy), false);
  const { catalog, file, sources, request } = fixture();
  const prepared = await prepareMetricDefinitionTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const { bytes, output } = await execute(skill, prepared);
  deepStrictEqual(output.definition.scope, catalog.scope);
  deepStrictEqual(output.definition.evidence, { ...file.ref, sourceId: file.metadata.artifactId, anchor: catalog.anchor });
  equal(output.definition.outputUnit, "cases");
  equal(output.status, "pending-review");
  equal(output.humanReviewRequired, true);
  if (process.env.WORK_STACK_S166_EVIDENCE) await writeFile(process.env.WORK_STACK_S166_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
});

test("unknown fields or owners remain pending input", async () => {
  const skill = await load("0.2.0");
  const { sources, request } = fixture();
  const prepared = await prepareMetricDefinitionTrial(sources, actor, JSON.stringify({
    ...request, calculation: { kind: "sum", field: "not-present" }, ownerRef: null,
  }));
  ok(prepared);
  const { output } = await execute(skill, prepared);
  equal(output.status, "needs-input");
  equal(output.definition.outputUnit, null);
  deepStrictEqual(output.unknowns, ["owner-unconfirmed", "source-field-missing"]);
});

test("rejects other actors/projects, foreign catalog scope, wrong digest and caller field overrides", async () => {
  const { sources, request, wrongProject, invalid } = fixture();
  const prepare = (input: unknown, user = actor) => prepareMetricDefinitionTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, source: wrongProject.ref }), null);
  equal(await prepare({ ...request, source: invalid.ref }), null);
  equal(await prepare({ ...request, source: { ...request.source, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, fields: [] }), null);
  equal(await prepare({ ...request, evidence: {} }), null);
});

test("refuses revoked, stale or corrupted source bytes", async () => {
  for (const invalidate of ["rollover", "revoke"] as const) {
    const item = fixture();
    item[invalidate]();
    equal(await prepareMetricDefinitionTrial(item.sources, actor, JSON.stringify(item.request)), null);
  }
  const item = fixture();
  item.file.bytes[0] = 32;
  equal(await prepareMetricDefinitionTrial(item.sources, actor, JSON.stringify(item.request)), null);
});
