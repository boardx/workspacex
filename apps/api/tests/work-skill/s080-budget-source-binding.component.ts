import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundBudgetPlanningOutput } from "@repo/contracts/budget-planning-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  budgetPlanningTrialScript, isExactBudgetPlanningSourceCandidate, prepareBudgetPlanningTrial,
} from "../../src/application/skill/prepare-budget-planning-trial";

const actor = { orgId: toOrgId("synthetic-budget-org"), userId: "member" };
const projectId = "synthetic-budget-project";
const common = { syntheticOnly: true, currency: "USD", month: "2026-10" };
const packId = "work-budget-planning";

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
  const caps = upload("caps", { ...common, kind: "caps",
    planCap: { minorUnits: "100", evidenceId: "plan-control" },
    centers: [{ centerId: "operations", cap: { minorUnits: "40", evidenceId: "center-control" } }],
  });
  const allocations = upload("allocations", { ...common, kind: "allocations",
    allocations: [
      { allocationId: "known", centerId: "operations", minorUnits: "55", evidenceId: "known-cost" },
      { allocationId: "missing", centerId: "operations", minorUnits: null, evidenceId: "missing-cost" },
    ],
  });
  const files = [caps, allocations];
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = files.find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256 || (!current && source === allocations)) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S080-project-budget-v1", projectId, caps: caps.ref, allocations: allocations.ref };
  return { files, caps, allocations, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

test("binds two exact sources and retains overage and incompleteness in the draft", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactBudgetPlanningSourceCandidate(skill), true);
  equal(isExactBudgetPlanningSourceCandidate(legacy), false);
  const { caps, allocations, sources, request } = fixture();
  const prepared = await prepareBudgetPlanningTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: budgetPlanningTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["budget-allocation-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundBudgetPlanningOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, {
    projectId, caps: { ...caps.ref, artifactId: caps.metadata.artifactId },
    allocations: { ...allocations.ref, artifactId: allocations.metadata.artifactId },
  });
  equal(output.plan.state, "unverifiable");
  equal(output.plan.finalTotalMinorUnits, null);
  equal(output.centers[0]?.state, "over-cap");
  equal(output.centers[0]?.knownOverageMinorUnits, "15");
  equal(output.validation, "needs-resolution");
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S080_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S080_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
  }
});

test("rejects wrong project, wrong actor, caller cap or allocations, digest, rollover and revocation", async () => {
  const { request, sources, rollover } = fixture();
  const prepare = (input: unknown, user = actor) => prepareBudgetPlanningTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, planCap: { minorUnits: "20", evidenceId: "caller" } }), null);
  equal(await prepare({ ...request, allocations: [] }), null);
  equal(await prepare({ ...request, caps: { ...request.caps, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const revoked = fixture();
  revoked.revoke();
  equal(await prepareBudgetPlanningTrial(revoked.sources, actor, JSON.stringify(revoked.request)), null);
});

test("rejects aliasing, swapped file kinds, mismatched period or currency and tampered bytes", async () => {
  const { files, caps, allocations, sources, request } = fixture();
  const prepare = (input: unknown) => prepareBudgetPlanningTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, caps: request.allocations, allocations: request.caps }), null);
  const document = allocations.document as object;
  for (const patch of [{ currency: "CNY" }, { month: "2026-11" }]) {
    const wrong = upload("mismatch", { ...document, ...patch });
    files.push(wrong);
    equal(await prepare({ ...request, allocations: wrong.ref }), null);
    files.pop();
  }
  const alias = upload("same-artifact", document, caps.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, allocations: alias.ref }), null);
  allocations.bytes[0] = 32;
  equal(await prepare(request), null);
});
