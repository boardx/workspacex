import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { DecisionFramingInput, DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import { StandardContextService } from "../../src/application/agent-run/standard-context-tools";
import { prepareScenarioAnalysisTrial, scenarioAnalysisTrialScript } from "../../src/application/skill/prepare-scenario-analysis-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const actor = { orgId: toOrgId("synthetic-org"), userId: "member", projectId: "project", threadId: "private" };
const versionId = "s013-version";
const trialRunId = "scenario-trial";
const name = "scenario-analysis-draft.json";
const file = new URL("../../../../skills/starter-packs/work-scenario-analysis/0.1.0.json", import.meta.url);
const pack = verifySkillStarterPack(JSON.parse(readFileSync(file, "utf8")), { packId: "work-scenario-analysis", packVersion: "0.1.0" });
const pinned = { versionId, name: "Scenario Analysis", stableName: "scenario-analysis", content: "",
  package: { versionId, skillId: "scenario-analysis", files: pack.skills[0]!.files } };

async function fixture() {
  const signpost = { signal: "pilot signal", threshold: "example threshold", observeVia: "report" };
  const axis = (driverId: string, low: number, high: number) => ({ driverId, impact: 4, uncertainty: 4,
    values: [{ valueId: "low", delta: low, signpost }, { valueId: "high", delta: high, signpost }] });
  const sourceBytes = Buffer.from(JSON.stringify({
    compatibility: "S013-synthetic-two-axis-v1", focalQuestion: "Could throughput change?", decisionObject: "option-a",
    horizonUntil: "2026-08-01", independentAxes: true,
    baseline: { metricId: "throughput", value: 100, unit: "items", asOf: "2026-02-01", direction: "higher-better" },
    axes: [axis("supply", -30, 10), axis("demand", -5, 20)],
  }));
  const source = { versionId: "source-version", sha256: versionContentHash([computeContentHash(sourceBytes)]) };
  const sampleInput = JSON.stringify({ compatibility: "S013-project-scenario-v1", source });
  const scenarioPolicy = { resolveProject: vi.fn(async () => actor.projectId) };
  const sources = { readCurrentBytes: vi.fn(async () => ({ bytes: sourceBytes, metadata: {
    versionId: source.versionId, contentHash: source.sha256, artifactId: "upload", sizeBytes: sourceBytes.length,
  } })) };
  const prepared = await prepareScenarioAnalysisTrial(scenarioPolicy, sources, actor, sampleInput);
  if (!prepared) throw Error("fixture source refused");
  const executed = await executeScript({
    timeoutMs: 5000, script: scenarioAnalysisTrialScript(prepared).split("\n").slice(1,-1).join("\n"),
    inputFiles: pinned.package.files.map(item => ({ name: item.path, contentBase64: item.contentBase64 })),
  });
  expect(executed.exitCode, executed.stderr).toBe(0);
  const bytes = Buffer.from(executed.files.find(item => item.name === name)!.contentBase64, "base64");
  const objectKey = `skill-trial-runs/${trialRunId}/${name}`;
  const row: TrialRunRow = { id: trialRunId, actorId: actor.userId, versionId, sampleInput, status: "succeeded", output: null,
    durationMs: null, tokens: null, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name, objectKey, sizeBytes: bytes.length, mime: "application/json" }] };
  const deps = { sources, scenarioPolicy, store: { findForActor: vi.fn(async () => row) },
    runs: { readPinnedSkills: async () => [pinned] }, objects: { get: vi.fn(async () => bytes) } };
  const request = DecisionFramingInput.parse({
    request: "Consider the sample decision.", options: [{ optionId: "option-a", title: "Option A" }],
    scenarioReceipt: { trialRunId, versionId, expectedSha256: createHash("sha256").update(bytes).digest("hex") },
  });
  const service = (ports: Omit<typeof deps, "scenarioPolicy"> & { scenarioPolicy?: typeof scenarioPolicy }) =>
    new StandardContextService(undefined as never, undefined as never, undefined as never, undefined, undefined, undefined, ports);
  return { deps, request, service };
}

it("attaches an exact option-matched scenario range read from authorized saved output", async () => {
  const { deps, request, service } = await fixture();
  const output = DecisionFramingOutput.parse(await service(deps).decisionFraming(actor, request, true));
  expect(output).toMatchObject({ status: "draft", draft: {
    recommendation: "no-recommendation", evidenceReviewed: false,
    scenarioPreparation: { optionId: "option-a", conditionalRange: { minimum: 65, maximum: 130, downsideCount: 2 } },
  } });
  if (output.status !== "draft") throw Error("expected draft");
  expect(output.draft.scenarioPreparation?.draft.scenarios.map(item => item.probability)).toEqual([null,null,null,null]);
});

it("preserves default denial, private actor, option identity and current source", async () => {
  const { deps, request, service } = await fixture();
  await expect(service({ ...deps, scenarioPolicy: undefined }).decisionFraming(actor, request, true))
    .resolves.toEqual({ status: "unavailable" });
  expect(deps.store.findForActor).not.toHaveBeenCalled();
  await expect(service(deps).decisionFraming(actor, request, false)).resolves.toEqual({ status: "unavailable" });
  await expect(service(deps).decisionFraming(actor, { ...request, options: [] }, true))
    .resolves.toEqual({ status: "unavailable" });
  deps.objects.get.mockClear();
  deps.sources.readCurrentBytes.mockRejectedValueOnce(Error("source revoked"));
  await expect(service(deps).decisionFraming(actor, request, true)).resolves.toEqual({ status: "unavailable" });
  expect(deps.objects.get).not.toHaveBeenCalled();
});
