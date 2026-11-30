import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { BoundDecisionScreenOutput } from "@repo/contracts/decision-screen-candidate";
import { W009RiskPreparationOutput } from "@repo/contracts/w009-risk-preparation";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { decisionScreenTrialScript, prepareDecisionScreenTrial, readCurrentDecisionScreenDraft } from "../../src/application/skill/prepare-decision-screen-trial";
import { prepareW009RiskTrial, w009RiskTrialScript } from "../../src/application/skill/prepare-w009-risk-trial";
import { readCurrentW009RiskPreparation } from "../../src/application/skill/read-w009-risk-preparation";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("w009-risk-draft"), userId: "member-a", projectId: "project-a" };
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const observation = { optionId: "baseline", observationId: "fact-1", event: "Synthetic delivery missed its milestone." };

function signed(packId: string, packVersion: string, versionId: string) {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url,
  ), "utf8")), { packId, packVersion });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing package Skill");
  return {
    stableName: skill.stableName, name: skill.name, content: "", versionId,
    package: { skillId: packId, versionId, files: [...skill.files] },
  };
}

function upload(artifactId: string, raw: unknown) {
  const bytes = Buffer.from(JSON.stringify(raw));
  const versionId = `${artifactId}-v1`;
  const contentHash = versionContentHash([computeContentHash(bytes)]);
  return { bytes, metadata: { artifactId, versionId, contentHash, sizeBytes: bytes.byteLength } };
}

function row(id: string, versionId: string, sampleInput: string, name: string, bytes: Uint8Array): TrialRunRow {
  return {
    id, actorId: actor.userId, versionId, sampleInput, status: "succeeded",
    durationMs: null, tokens: null, output: null, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name, objectKey: `skill-trial-runs/${id}/${name}`, mime: "application/json", sizeBytes: bytes.byteLength }],
  };
}

async function run(skill: ReturnType<typeof signed>, script: string, filename: string) {
  const result = await executeScript({
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: script.split("\n").slice(1, -1).join("\n"), timeoutMs: 5_000,
  });
  expect(result.exitCode, result.stderr).toBe(0);
  const file = result.files.find(item => item.name === filename);
  if (!file) throw new Error("missing actual draft");
  return Buffer.from(file.contentBase64, "base64");
}

async function fixture() {
  const budgetSkill = signed("work-decision-screen", "0.2.0", "s012-version");
  const riskSkill = signed("work-w009-risk-preparation", "0.1.0", "s010-w009-version");
  const budget = upload("budget", {
    syntheticOnly: true, mode: "evidence-backed", baselineOptionId: "baseline",
    budget: { constraintId: "cap", source: "input", currency: "CNY", maxMinorUnits: 200 },
    options: [
      { optionId: "baseline", estimate: { currency: "CNY", minorUnits: 100, claimRef: "row-1" } },
      { optionId: "survivor", estimate: { currency: "CNY", minorUnits: 200, claimRef: "row-2" } },
      { optionId: "excluded", estimate: { currency: "CNY", minorUnits: 201, claimRef: "row-3" } },
    ],
  });
  const uploads = [budget];
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, projectId, locator) => {
    expect({ orgId, userId, projectId }).toEqual(actor);
    const snapshot = uploads.find(item => item.metadata.versionId === locator.versionId &&
      item.metadata.contentHash === locator.expectedSha256);
    if (!snapshot) throw new Error("not available");
    return snapshot;
  });
  const sources = { readCurrentBytes };
  const locator = (file: typeof budget) => ({ versionId: file.metadata.versionId, sha256: file.metadata.contentHash });
  const budgetRequest = JSON.stringify({
    compatibility: "S012-project-budget-v1", projectId: actor.projectId, source: locator(budget),
  });
  const budgetInput = await prepareDecisionScreenTrial(sources, actor, budgetRequest);
  if (!budgetInput) throw new Error("missing budget input");
  const budgetBytes = await run(budgetSkill, decisionScreenTrialScript(budgetInput), "budget-screen-draft.json");
  const budgetDraft = BoundDecisionScreenOutput.parse(JSON.parse(budgetBytes.toString("utf8")));
  expect(budgetDraft.screenedOut.map(item => item.optionId)).toEqual(["excluded"]);
  const budgetRow = row("budget-trial", budgetSkill.versionId, budgetRequest, "budget-screen-draft.json", budgetBytes);
  const budgetReceipt = { trialRunId: budgetRow.id, versionId: budgetRow.versionId, expectedSha256: sha256(budgetBytes) };

  const risk = upload("risk", { syntheticOnly: true, budgetArtifactSha256: budgetReceipt.expectedSha256, observations: [observation] });
  uploads.push(risk);
  const riskRequest = JSON.stringify({
    compatibility: "W009-risk-evidence-preparation-v1", projectId: actor.projectId, budgetReceipt, riskSource: locator(risk),
  });
  const rows = [budgetRow];
  const saved = new Map<string, Uint8Array>([[budgetRow.artifacts[0]!.objectKey, budgetBytes]]);
  const deps = {
    sources, store: { findForActor: vi.fn(async (scope: { orgId: string; actorId: string; id: string }) =>
      scope.orgId === actor.orgId && scope.actorId === actor.userId ? rows.find(item => item.id === scope.id) ?? null : null) },
    runs: { readPinnedSkills: vi.fn(async (org: string, versions: readonly string[]) =>
      org === actor.orgId ? [budgetSkill, riskSkill].filter(skill => versions.includes(skill.versionId)) : []) },
    objects: { get: vi.fn(async (key: string) => saved.get(key) ?? null) },
  };
  const riskInput = await prepareW009RiskTrial(deps, actor, riskRequest);
  if (!riskInput) throw new Error("missing W009 input");
  const rawDraft = await run(riskSkill, w009RiskTrialScript(riskInput), "risk-evidence-preparation.json");
  const draft = W009RiskPreparationOutput.parse(JSON.parse(rawDraft.toString("utf8")));
  function saveDraft(bytes: Uint8Array) {
    const next = row("risk-trial", riskSkill.versionId, riskRequest, "risk-evidence-preparation.json", bytes);
    rows[1] = next;
    saved.set(next.artifacts[0]!.objectKey, bytes);
    return { trialRunId: next.id, versionId: next.versionId, expectedSha256: sha256(bytes) };
  }
  return { deps, draft, locator: saveDraft(rawDraft), saveDraft, readCurrentBytes, budgetDraft, budgetReceipt, budgetRow, rows, saved };
}

it("reads current exact budget-bound W009 draft while keeping every risk unknown", async () => {
  const { deps, locator, readCurrentBytes } = await fixture();
  readCurrentBytes.mockClear();
  expect(await readCurrentW009RiskPreparation(deps, actor, locator)).toMatchObject({
    status: "read", draft: {
      status: "pending-evidence-review", blocker: "s171-reviewed-report-required", options: [
        { optionId: "baseline", riskStatus: "unknown", evidenceStatus: "unreviewed", observations: [observation] },
        { optionId: "survivor", riskStatus: "unknown", evidenceStatus: "missing", observations: [] },
      ],
    },
  });
  expect(readCurrentBytes).toHaveBeenCalledTimes(2);
});

it("rejects wrong actors, stale sources and an altered draft even with its SHA recalculated", async () => {
  const { deps, locator, draft, readCurrentBytes, saveDraft } = await fixture();
  deps.objects.get.mockClear();
  expect(await readCurrentW009RiskPreparation(deps, { ...actor, userId: "member-b" }, locator)).toBeNull();
  expect(await readCurrentW009RiskPreparation(deps, { ...actor, projectId: "another-project" }, locator)).toBeNull();
  expect(await readCurrentW009RiskPreparation(deps, actor, { ...locator, versionId: "wrong-skill-version" })).toBeNull();
  expect(deps.objects.get).not.toHaveBeenCalled();

  readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await readCurrentW009RiskPreparation(deps, actor, locator)).toBeNull();
  expect(deps.objects.get).not.toHaveBeenCalledWith("skill-trial-runs/risk-trial/risk-evidence-preparation.json");

  expect(await readCurrentW009RiskPreparation(deps, actor, { ...locator, expectedSha256: "a".repeat(64) })).toBeNull();
  const alternate = {
    ...draft, options: draft.options.map(option =>
      option.optionId === "survivor" ? { ...option, optionId: "excluded" } : option),
  };
  const tampered = saveDraft(Buffer.from(JSON.stringify(alternate)));
  expect(await readCurrentW009RiskPreparation(deps, actor, tampered)).toBeNull();
});

it("adds exact pending risk preparation only to the requester's private decision framing", async () => {
  const { DecisionFramingInput, DecisionFramingOutput } = await import("@repo/contracts/decision-framing-preview");
  const { StandardContextService } = await import("../../src/application/agent-run/standard-context-tools");
  const { deps, locator, readCurrentBytes } = await fixture();
  const chatActor = { ...actor, threadId: "owner-private-thread" };
  const service = new StandardContextService(
    undefined as never, undefined as never, undefined as never, undefined, undefined, undefined, deps,
  );
  const base = { request: "Frame the synthetic budget decision." };
  const request = DecisionFramingInput.parse({ ...base, riskPreparationReceipt: locator });

  deps.store.findForActor.mockClear();
  expect(await service.decisionFraming(chatActor, request, false)).toEqual({ status: "unavailable" });
  expect(deps.store.findForActor).not.toHaveBeenCalled();
  expect(await service.decisionFraming({ ...chatActor, userId: "another-member" }, request, true))
    .toEqual({ status: "unavailable" });
  expect(await service.decisionFraming({ ...chatActor, projectId: "another-project" }, request, true))
    .toEqual({ status: "unavailable" });
  expect(await service.decisionFraming(chatActor, {
    ...request, riskPreparationReceipt: { ...locator, expectedSha256: "a".repeat(64) },
  }, true)).toEqual({ status: "unavailable" });

  const legacy = DecisionFramingOutput.parse(await service.decisionFraming(chatActor, DecisionFramingInput.parse(base), true));
  expect(legacy.status).toBe("draft");
  expect(legacy).not.toHaveProperty("draft.riskPreparation");

  const option = (optionId: string, isBaseline = false) => ({ optionId, title: optionId, isBaseline });
  const mismatches = [[option("unrelated")], [option("baseline", true), option("other")]];
  for (const options of mismatches) {
    await expect(service.decisionFraming(chatActor, { ...request, options }, true)).resolves
      .toEqual({ status: "unavailable" });
  }
  const named = await service.decisionFraming(chatActor, {
    ...request, options: [option("baseline", true), option("survivor"), option("additional")],
  }, true);
  expect(named).toMatchObject({ status: "draft", draft: { riskPreparation: { framingCoverage: {
    mode: "matched-options", optionsWithoutRiskPreparation: ["additional"],
  } } } });
  const allowed = DecisionFramingOutput.parse(await service.decisionFraming(chatActor, request, true));
  expect(allowed).toMatchObject({
    status: "draft", draft: {
      recommendation: "no-recommendation", distributionAllowed: false, evidenceReviewed: false,
      riskPreparation: {
        status: "read", receipt: { sha256: locator.expectedSha256 }, framingCoverage: { mode: "receipt-only" }, draft: {
          blocker: "s171-reviewed-report-required",
          options: [{ optionId: "baseline", riskStatus: "unknown" }, { optionId: "survivor", riskStatus: "unknown" }],
        },
      },
    },
  });
  expect(allowed).not.toHaveProperty("draft.briefingReadiness");

  readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await service.decisionFraming(chatActor, request, true)).toEqual({ status: "unavailable" });
});

it("refuses rehashed S012 survivor, budget and claim substitutions before W009 composition", async () => {
  const { deps, budgetDraft, budgetReceipt, budgetRow, rows, saved, readCurrentBytes } = await fixture();
  expect(await readCurrentDecisionScreenDraft(deps, actor, budgetReceipt)).toMatchObject({ status: "read" });
  expect(await readCurrentDecisionScreenDraft(deps, actor, budgetReceipt)).toMatchObject({
    budgetSensitivity: { scope: "budget-threshold-only", constraintId: "cap", options: [
      { optionId: "baseline", claimRef: "row-1", status: "within-limit", headroomMinorUnits: 100,
        increaseToExclusionMinorUnits: 101 },
      { optionId: "survivor", claimRef: "row-2", status: "within-limit", headroomMinorUnits: 0,
        increaseToExclusionMinorUnits: 1 },
      { optionId: "excluded", claimRef: "row-3", status: "above-limit", reductionToReenterMinorUnits: 1 },
    ] },
  });
  const artifact = budgetRow.artifacts[0]!;
  for (const forged of [
    { ...budgetDraft, budget: { ...budgetDraft.budget, maxMinorUnits: 201 } },
    { ...budgetDraft, survivors: [budgetDraft.survivors[0], { ...budgetDraft.survivors[1], optionId: "excluded" }] },
    { ...budgetDraft, screenedOut: budgetDraft.screenedOut.map(option => ({ ...option, claimRef: "wrong-source" })) },
  ]) {
    const bytes = Buffer.from(JSON.stringify(forged));
    rows[0] = { ...budgetRow, artifacts: [{ ...artifact, sizeBytes: bytes.length }] };
    saved.set(artifact.objectKey, bytes);
    expect(await readCurrentDecisionScreenDraft(deps, actor, { ...budgetReceipt, expectedSha256: sha256(bytes) }))
      .toBeNull();
  }

  deps.objects.get.mockClear();
  readCurrentBytes.mockRejectedValueOnce(new Error("revoked"));
  expect(await readCurrentDecisionScreenDraft(deps, actor, budgetReceipt)).toBeNull();
  expect(deps.objects.get).not.toHaveBeenCalled();
});

it("reports unknown cost without currency conversion or fictitious budget space", async () => {
  const skill = signed("work-decision-screen", "0.2.0", "s012-version");
  const budget = upload("separate-budget", {
    syntheticOnly: true, mode: "evidence-backed", baselineOptionId: "baseline",
    budget: { constraintId: "cap", source: "input", currency: "CNY", maxMinorUnits: Number.MAX_SAFE_INTEGER },
    options: [
      { optionId: "baseline", estimate: { currency: "CNY", minorUnits: 0, claimRef: "row-a" } },
      { optionId: "foreign", estimate: { currency: "USD", minorUnits: 1, claimRef: "row-b" } },
      { optionId: "missing", estimate: null },
    ],
  });
  const request = JSON.stringify({ compatibility: "S012-project-budget-v1", projectId: actor.projectId,
    source: { versionId: budget.metadata.versionId, sha256: budget.metadata.contentHash },
  });
  const sources = { readCurrentBytes: async () => budget };
  const prepared = await prepareDecisionScreenTrial(sources, actor, request);
  if (!prepared) throw Error("missing prepared budget");
  const bytes = await run(skill, decisionScreenTrialScript(prepared), "budget-screen-draft.json");
  const saved = row("isolated-budget", skill.versionId, request, "budget-screen-draft.json", bytes);
  const output = await readCurrentDecisionScreenDraft({
    sources, store: { findForActor: async () => saved }, runs: { readPinnedSkills: async () => [skill] },
    objects: { get: async () => bytes },
  }, actor, { trialRunId: saved.id, versionId: saved.versionId, expectedSha256: sha256(bytes) });
  expect(output?.budgetSensitivity.options).toEqual([
    { optionId: "baseline", claimRef: "row-a", status: "within-limit",
      headroomMinorUnits: Number.MAX_SAFE_INTEGER, increaseToExclusionMinorUnits: null },
    { optionId: "foreign", claimRef: "row-b", status: "unknown", reason: "currency-mismatch" },
    { optionId: "missing", claimRef: null, status: "unknown", reason: "missing-estimate" },
  ]);
  expect(output?.draft).toMatchObject({ status: "needs-framing", riskHandoff: { pending: true } });
});
