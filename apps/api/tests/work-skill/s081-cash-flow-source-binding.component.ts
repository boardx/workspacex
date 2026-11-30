import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundCashFlowForecastOutput } from "@repo/contracts/cash-flow-forecast-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  cashFlowForecastTrialScript, isExactCashFlowForecastSourceCandidate, prepareCashFlowForecastTrial,
} from "../../src/application/skill/prepare-cash-flow-forecast-trial";

const actor = { orgId: toOrgId("synthetic-forecast-org"), userId: "member" };
const projectId = "synthetic-forecast-project";
const common = { syntheticOnly: true, currency: "USD", startDate: "2026-10-01", endDate: "2026-10-31" };
const packId = "work-cash-flow-forecast";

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
  const opening = upload("opening", { ...common, kind: "opening", opening: { evidenceId: "opening-control", amountMinorUnits: "100" } });
  const base = upload("base", {
    ...common, kind: "base", movements: [{ id: "base-flow", date: "2026-10-15", netMinorUnits: "25", evidenceId: "base-known" }],
  });
  const downside = upload("downside", {
    ...common, kind: "downside", movements: [{ id: "downside-flow", date: "2026-10-15", netMinorUnits: "-120", evidenceId: "downside-known" }],
  });
  const files = [opening, base, downside];
  let canRead = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!canRead || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = files.find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256 || (!current && source === downside)) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S081-project-forecast-v1", projectId, opening: opening.ref, base: base.ref, downside: downside.ref };
  return { files, sources, request, base, downside, withdraw: () => { canRead = false; }, rollover: () => { current = false; } };
}

test("binds exact current source files and runs only the source-bound S081 version", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactCashFlowForecastSourceCandidate(skill), true);
  equal(isExactCashFlowForecastSourceCandidate(legacy), false);
  const { files, sources, request } = fixture();
  const prepared = await prepareCashFlowForecastTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: cashFlowForecastTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["cash-flow-forecast-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundCashFlowForecastOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, {
    projectId, opening: { ...request.opening, artifactId: files[0]!.metadata.artifactId },
    base: { ...request.base, artifactId: files[1]!.metadata.artifactId },
    downside: { ...request.downside, artifactId: files[2]!.metadata.artifactId },
  });
  equal(output.scenarios.base.dates.at(-1)?.closingBalanceMinorUnits, "125");
  equal(output.scenarios.downside.firstKnownNegativeDate, "2026-10-15");
  equal(output.scenarios.downside.dates.at(-1)?.closingBalanceMinorUnits, "-20");
  if (process.env.WORK_STACK_S081_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S081_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
  }
});

test("rejects wrong project, wrong digest, supplied numbers, other member, stale sources and revocation", async () => {
  const { sources, request, withdraw, rollover } = fixture();
  const prepare = (input: unknown, by = actor) => prepareCashFlowForecastTrial(sources, by, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other" }), null);
  equal(await prepare({ ...request, opening: { ...request.opening, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, scenarios: { base: [], downside: [] } }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  rollover();
  equal(await prepare(request), null);
  const second = fixture();
  second.withdraw();
  equal(await prepareCashFlowForecastTrial(second.sources, actor, JSON.stringify(second.request)), null);
});

test("rejects mislabelled, incompatible and aliasing source files, and checks returned bytes itself", async () => {
  const { files, sources, request, base, downside } = fixture();
  const prepare = (input: unknown) => prepareCashFlowForecastTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, base: request.downside, downside: request.base }), null);
  const doc = downside.document as { kind: string };
  for (const patch of [{ endDate: "2026-10-30" }, { currency: "CNY" }]) {
    const mismatched = upload("incompatible", { ...doc, ...patch });
    files.push(mismatched);
    equal(await prepare({ ...request, downside: mismatched.ref }), null);
  }
  const alias = upload("same-artifact", doc, base.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, downside: alias.ref }), null);
  downside.bytes[0] = 32;
  equal(await prepare(request), null);
});
