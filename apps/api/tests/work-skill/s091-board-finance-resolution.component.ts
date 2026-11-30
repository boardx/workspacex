import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundBoardFinanceReadinessOutput } from "@repo/contracts/board-finance-readiness-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { cashFlowForecastTrialScript, prepareCashFlowForecastTrial } from "../../src/application/skill/prepare-cash-flow-forecast-trial";
import { operatingForecastTrialScript, prepareOperatingForecastTrial } from "../../src/application/skill/prepare-operating-forecast-trial";
import { prepareVarianceAnalysisTrial, varianceAnalysisTrialScript } from "../../src/application/skill/prepare-variance-analysis-trial";
import {
  boardFinanceReadinessTrialScript, isExactBoardFinanceReadinessSourceCandidate, prepareBoardFinanceReadinessTrial,
} from "../../src/application/skill/prepare-board-finance-readiness-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";

const orgId = toOrgId("synthetic-org");
const userId = "synthetic-member";
const actor = { orgId, userId };
const projectId = "synthetic-board-finance";
const month = "2026-10";
const currency = "USD";
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function load(packId: string, packVersion: string, versionId: string) {
  const path = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(await readFile(path, "utf8")), { packId, packVersion });
  const [skill] = pack.skills;
  ok(skill);
  const markdown = skill.files.find(file => file.path === "SKILL.md");
  ok(markdown);
  return {
    versionId, stableName: skill.stableName, name: skill.name, content: Buffer.from(markdown.contentBase64, "base64").toString(),
    package: { skillId: skill.stableName, versionId, files: skill.files },
  };
}

const [pack, op, varSkill, cash, legacy] = await Promise.all([
  load("work-board-finance-pack", "0.2.0", "pinned-s091"),
  load("work-fp-and-a-forecast", "0.2.0", "pinned-s079"),
  load("work-variance-analysis", "0.2.0", "pinned-s085"),
  load("work-cash-flow-forecast", "0.2.0", "pinned-s081"),
  load("work-board-finance-pack", "0.1.0", "pinned-s091-legacy"),
]);
async function execute(skill: typeof pack, text: string) {
  const script = text.split("\n").slice(1, -1).join("\n");
  const run = await executeScript({
    script, timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(run.exitCode, 0, run.stderr);
  equal(run.files.length, 1);
  return { name: run.files[0]!.name, bytes: Buffer.from(run.files[0]!.contentBase64, "base64") };
}

function upload(id: string, data: unknown) {
  const bytes = Buffer.from(JSON.stringify(data));
  const metadata = { versionId: id + "-version", artifactId: id + "-artifact",
    contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.length };
  const ref = { versionId: metadata.versionId, sha256: metadata.contentHash };
  return { bytes, metadata, ref };
}

async function fixture(partialCash = false) {
  const common = { syntheticOnly: true, currency };
  const data = (value: string, evidenceId: string) => ({ value, evidenceId });
  const drivers = upload("drivers", { ...common, drivers: [{ month, scenario: "base",
    unitVolume: data("100", "volume"), unitPrice: data("30", "price"),
    variableCostPerUnit: data("20", "variable"), fixedCost: data("500", "fixed") }] });
  const observations = (prices: number[]) => prices.map((unitPriceMinor, index) => ({
    sku: "sku-" + index, unitPriceMinor, units: 1, evidenceRef: "item-" + index,
  }));
  const actual = upload("actual", { ...common, period: month, kind: "actual", observations: observations([10, 4]) });
  const baseline = upload("baseline", { ...common, period: month, kind: "budget", observations: observations([4, 10]) });
  const horizon = { ...common, startDate: "2026-10-01", endDate: partialCash ? "2026-10-20" : "2026-10-31" };
  const opening = upload("opening", { ...horizon, kind: "opening", opening: { amountMinorUnits: "100", evidenceId: "opening" } });
  const base = upload("base", { ...horizon, kind: "base", movements: [] });
  const downside = upload("downside", { ...horizon, kind: "downside",
    movements: [{ id: "loss", date: "2026-10-15", netMinorUnits: "-120", evidenceId: "cash-out" }] });
  const files = [drivers, actual, baseline, opening, base, downside];
  let staleVersion: string | null = null;
  let deny = false;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (deny || org !== orgId || user !== userId || project !== projectId || ref.versionId === staleVersion) throw Error("denied");
      const file = files.find(item => item.ref.versionId === ref.versionId && item.ref.sha256 === ref.expectedSha256);
      if (!file) throw Error("not found");
      return file;
    },
  };
  const rows = new Map<string, TrialRunRow>();
  const objects = new Map<string, Buffer>();
  const save = async (trialRunId: string, sampleInput: string, skill: typeof pack, script: string) => {
    const result = await execute(skill, script);
    const objectKey = `skill-trial-runs/${trialRunId}/${result.name}`;
    objects.set(objectKey, result.bytes);
    rows.set(trialRunId, {
      id: trialRunId, actorId: userId, versionId: skill.versionId, sampleInput, status: "succeeded",
      output: null, durationMs: 1, tokens: 0, attempts: 1, failureCode: null, failureStderr: null,
      artifacts: [{ name: result.name, objectKey, mime: "application/json", sizeBytes: result.bytes.length }],
    });
    return { trialRunId, versionId: skill.versionId, sha256: sha(result.bytes) };
  };
  const opSample = JSON.stringify({ compatibility: "S079-project-operating-forecast-v1", projectId, source: drivers.ref });
  const varSample = JSON.stringify({ compatibility: "S085-project-sources-v1", projectId, actual: actual.ref, baseline: baseline.ref });
  const cashSample = JSON.stringify({ compatibility: "S081-project-forecast-v1", projectId, opening: opening.ref, base: base.ref, downside: downside.ref });
  const [iOp, iVar, iCash] = await Promise.all([
    prepareOperatingForecastTrial(sources, actor, opSample), prepareVarianceAnalysisTrial(sources, actor, varSample),
    prepareCashFlowForecastTrial(sources, actor, cashSample),
  ]);
  ok(iOp); ok(iVar); ok(iCash);
  const [operating, variance, liquidity] = await Promise.all([
    save("op-trial", opSample, op, operatingForecastTrialScript(iOp)),
    save("var-trial", varSample, varSkill, varianceAnalysisTrialScript(iVar)),
    save("cash-trial", cashSample, cash, cashFlowForecastTrialScript(iCash)),
  ]);
  const deps: Parameters<typeof prepareBoardFinanceReadinessTrial>[0] = {
    sources,
    store: { findForActor: async query => query.orgId === orgId && query.actorId === userId ? rows.get(query.id) ?? null : null },
    runs: { readPinnedSkills: async (org, pins) => org === orgId ? [op, varSkill, cash].filter(skill => pins.includes(skill.versionId)) : [] },
    objects: { get: async key => objects.get(key) ?? null },
  };
  const request = { compatibility: "S091-current-finance-trials-v1", projectId, month, currency, operating, variance, liquidity };
  return { deps, request, rollover: () => { staleVersion = downside.ref.versionId; }, revoke: () => { deny = true; },
    corrupt: () => { objects.get(rows.get("cash-trial")!.artifacts[0]!.objectKey)![0] = 32; } };
}

test("derives three review sections from exact stored outputs and retains offsetting deviations", async () => {
  equal(isExactBoardFinanceReadinessSourceCandidate(pack), true);
  equal(isExactBoardFinanceReadinessSourceCandidate(legacy), false);
  const { deps, request } = await fixture();
  const prepared = await prepareBoardFinanceReadinessTrial(deps, actor, JSON.stringify(request));
  ok(prepared);
  const result = await execute(pack, boardFinanceReadinessTrialScript(prepared));
  const output = BoundBoardFinanceReadinessOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  equal(output.projectId, projectId);
  equal(output.requiresHumanReview, true);
  deepStrictEqual(Object.values(output.sections).map(section => [section.status, section.observedMinorUnits]), [
    ["available-for-review", "500"], ["needs-follow-up", "6"], ["needs-follow-up", "-20"],
  ]);
  for (const section of ["operating", "variance", "liquidity"] as const) {
    equal(output.sections[section].receipt?.sha256, request[section].sha256);
  }
  if (process.env.WORK_STACK_S091_EVIDENCE) await writeFile(process.env.WORK_STACK_S091_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: sha(result.bytes) }, null, 2) + "\n");
});

test("partial month overlap remains unknown and omitted references remain missing", async () => {
  const { deps, request } = await fixture(true);
  const prepared = await prepareBoardFinanceReadinessTrial(deps, actor, JSON.stringify({ ...request, operating: null }));
  ok(prepared);
  const result = await execute(pack, boardFinanceReadinessTrialScript(prepared));
  const output = BoundBoardFinanceReadinessOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  equal(output.sections.liquidity.status, "unknown-result");
  equal(output.sections.liquidity.observedMinorUnits, null);
  equal(output.sections.operating.status, "missing-source");
});

test("rejects wrong owner, project, period, currency, pin, digest, reused or absent references and caller values", async () => {
  const { deps, request } = await fixture();
  const prepare = (raw: unknown, by = actor) => prepareBoardFinanceReadinessTrial(deps, by, JSON.stringify(raw));
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare({ ...request, month: "2026-11" }), null);
  equal(await prepare({ ...request, currency: "CNY" }), null);
  equal(await prepare({ ...request, operating: { ...request.operating, versionId: "other-pin" } }), null);
  equal(await prepare({ ...request, operating: { ...request.operating, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, operating: request.variance }), null);
  equal(await prepare({ ...request, operating: null, variance: null, liquidity: null }), null);
  equal(await prepare({ ...request, sections: { operating: "fake-result" } }), null);
});

test("rejects source rollover, revocation and stored byte corruption", async () => {
  const stale = await fixture();
  stale.rollover();
  equal(await prepareBoardFinanceReadinessTrial(stale.deps, actor, JSON.stringify(stale.request)), null);
  const denied = await fixture();
  denied.revoke();
  equal(await prepareBoardFinanceReadinessTrial(denied.deps, actor, JSON.stringify(denied.request)), null);
  const corrupt = await fixture();
  corrupt.corrupt();
  equal(await prepareBoardFinanceReadinessTrial(corrupt.deps, actor, JSON.stringify(corrupt.request)), null);
});
