import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { ExecutiveBriefingCandidateOutput } from "@repo/contracts/executive-briefing-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executiveBriefingTrialScript, executiveBriefingTrialVariant, isExactExecutiveBriefingCandidate, matchesExecutiveBriefingDraft, prepareExecutiveBriefingTrial } from "../../src/application/skill/prepare-executive-briefing-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s020-preliminary"), userId: "ordinary-member" };
const projectId = "synthetic-project";
const sourceBody = {
  compatibility: "S020-synthetic-preliminary-source-v1",
  items: [
    { kind: "audited-claim", claimId: "weekly-sample", text: "The weekly sample has 18 entries.", allowedAssertion: "preliminary", sensitivity: "normal" },
    { kind: "audited-claim", claimId: "unverified-causes", text: "This note discusses possible explanations.", allowedAssertion: "omit", sensitivity: "normal" },
  ],
  requiredCaveats: ["The sample covers the weekly window only.", "The source has not been independently reviewed."],
};

function fixture(body: unknown = sourceBody) {
  const bytes = Buffer.from(JSON.stringify(body));
  const metadata = { artifactId: "material", versionId: "material-v2", contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.byteLength };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const request = {
    compatibility: "S020-project-preliminary-brief-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash },
    question: "What do the weekly materials cover?",
    audience: { tier: "self", locale: "en-US" },
    lengthBudget: { bodyMax: 180, bodyUnit: "words", blufMaxChars: 200 },
  };
  const prepare = (raw: unknown = request) => prepareExecutiveBriefingTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(raw),
  );
  return { bytes, metadata, resolveProject, readCurrentBytes, request, prepare };
}

function exactS020(packVersion = "0.1.0") {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-executive-briefing/${packVersion}.json`, import.meta.url,
  ), "utf8")), { packId: "work-executive-briefing", packVersion });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S020 package");
  return { skill, pinned: {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "skill-s020",
    package: { skillId: "S020", versionId: "skill-s020", files: [...skill.files] },
  } };
}

it.each([
  { packVersion: "0.1.0", version: "1.0.1" }, { packVersion: "0.2.0", version: "1.0.2" }, { packVersion: "0.3.0", version: "1.0.3" },
])("uses the exact authorized S020 $version upload to produce a preliminary draft", async ({ packVersion, version }) => {
  const { skill, pinned } = exactS020(packVersion);
  expect(skill.semanticVersion).toBe(version);
  expect(isExactExecutiveBriefingCandidate(pinned)).toBe(true);
  expect(isExactExecutiveBriefingCandidate({ ...pinned, versionId: "different" })).toBe(false);
  expect(isExactExecutiveBriefingCandidate({
    ...pinned, package: { ...pinned.package, files: pinned.package.files.map(file =>
      file.path === "scripts/brief.cjs" ? { ...file, contentBase64: Buffer.from("changed").toString("base64") } : file) },
  })).toBe(false);

  const { prepare, request, readCurrentBytes, metadata } = fixture();
  const prepared = await prepare();
  if (!prepared) throw new Error("authorized fixture was rejected");
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
    versionId: request.source.versionId, expectedSha256: request.source.sha256,
  });
  expect(prepared.source).toEqual({
    projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash,
  });
  expect(prepared.input).toMatchObject({
    mode: "direct-chat", sourceReportRefs: [], requireIndependentSupport: true,
    items: [
      { claimId: "weekly-sample", independentSupportCount: 0, supportClusterIds: [] },
      { claimId: "unverified-causes", independentSupportCount: 0, supportClusterIds: [] },
    ],
    requiredCaveats: sourceBody.requiredCaveats,
  });

  const payload = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
  const execution = await executeScript({
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { brief } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'draft.json'), JSON.stringify(brief(input)));",
    ].join("\n"), timeoutMs: 5_000,
  });
  expect(execution.exitCode, execution.stderr).toBe(0);
  const stored = execution.files.find(file => file.name === "draft.json");
  if (!stored) throw new Error("missing S020 draft");
  const output = ExecutiveBriefingCandidateOutput.parse(JSON.parse(Buffer.from(stored.contentBase64, "base64").toString("utf8")));
  expect(output).toMatchObject({
    ok: true, draftKind: "preliminary-draft", bluf: null, caveats: sourceBody.requiredCaveats,
    provisionalLead: { refId: "weekly-sample", assertion: "preliminary" },
    keyPoints: [{ refId: "weekly-sample", assertion: "preliminary" }],
  });
});

it("rejects caller assertions, stale or tampered snapshots and fixtures that claim support", async () => {
  const active = fixture();
  expect(await active.prepare({ ...active.request, projectId: "another", mode: "workflow-stage" })).toBeNull();
  active.resolveProject.mockResolvedValueOnce(null);
  expect(await active.prepare()).toBeNull();
  expect(active.readCurrentBytes).not.toHaveBeenCalled();

  active.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await active.prepare()).toBeNull();
  active.readCurrentBytes.mockResolvedValueOnce({ bytes: Buffer.alloc(active.bytes.length, 0x41), metadata: active.metadata });
  expect(await active.prepare()).toBeNull();
  const overstated = fixture({
    ...sourceBody, items: [{ ...sourceBody.items[0], allowedAssertion: "state", independentSupportCount: 3 }],
  });
  expect(await overstated.prepare()).toBeNull();
});

it.each(["0.1.0", "0.2.0", "0.3.0"])("guards the exact local draft from pack %s", async packVersion => {
  const { skill, pinned } = exactS020(packVersion);
  const variant = executiveBriefingTrialVariant(pinned) ?? undefined;
  const prepared = await fixture().prepare();
  if (!prepared) throw new Error("missing prepared source");
  const execution = await executeScript({
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: executiveBriefingTrialScript(prepared).split("\n").slice(1, -1).join("\n"),
    timeoutMs: 5_000,
  });
  expect(execution.exitCode, execution.stderr).toBe(0);
  expect(matchesExecutiveBriefingDraft(prepared, execution.files, variant)).toBe(true);

  const [file] = execution.files;
  if (!file) throw new Error("missing preliminary draft");
  const base = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
  const change = (input: unknown) => [{ ...file, contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") }];
  expect(matchesExecutiveBriefingDraft(prepared, change({ ...base, source: { ...base.source, versionId: "older" } }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, change({ ...base, draft: { ...base.draft, caveats: [] } }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, change({ ...base, draft: { ...base.draft, draftNotice: "Verified." } }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, change({ ...base, draft: { ...base.draft, draftKind: "brief" } }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, change({
    ...base, draft: { ...base.draft, keyPoints: [{ ...base.draft.keyPoints[0], refId: "unverified-causes" }] },
  }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, change({
    ...base, draft: { ...base.draft, sentenceMap: [{ ...base.draft.sentenceMap[0], refIds: ["different"] }] },
  }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, change({
    ...base, draft: { ...base.draft, stats: { ...base.draft.stats, bodyLength: 0 } },
  }))).toBe(false);
  expect(matchesExecutiveBriefingDraft(prepared, [file, { ...file, name: "extra.json" }])).toBe(false);
});

it.each(["0.1.0", "0.2.0", "0.3.0"])("keeps supplied-material and scoped source modes for pack %s", async packVersion => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const { pinned } = exactS020(packVersion);
  const { request, resolveProject, readCurrentBytes } = fixture();
  const supplied = await fixture().prepare();
  if (!supplied) throw new Error("missing supplied fixture");
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick, tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4], { readCurrentBytes },
    {} as ConstructorParameters<typeof SkillTrialRunController>[6], { resolveProject },
  );
  const submit = (input: unknown) => controller.trialRun(actor, pinned.versionId, {
    versionId: pinned.versionId, sampleInput: JSON.stringify(input),
  });
  resolveProject.mockResolvedValueOnce(null);
  await expect(submit(request)).rejects.toMatchObject({ status: 404 });
  await expect(submit({ ...supplied.input, compatibility: request.compatibility })).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(readCurrentBytes).not.toHaveBeenCalled();

  const checked = resolveProject.mock.calls.length;
  await expect(submit(supplied.input)).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject.mock.calls).toHaveLength(checked);
  expect(readCurrentBytes).not.toHaveBeenCalled();
  await expect(submit(request)).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

const workerScenarios = ["allowed", "no-scope", "source-revoked", "dropped-caveats", "legacy-supplied"] as const;
it.each([
  ...["0.1.0", "0.2.0", "0.3.0"].flatMap(packVersion => workerScenarios.map(scenario => ({ packVersion, scenario }))),
  { packVersion: "0.3.0", scenario: "selected-point-dropped" as const },
])(
  "saves only exact preliminary drafts in S020 pack $packVersion ($scenario)", async ({ packVersion, scenario }) => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const { pinned } = exactS020(packVersion);
    const workerInput = scenario === "selected-point-dropped" ? {
      ...sourceBody, items: [...sourceBody.items,
        { ...sourceBody.items[0]!, claimId: "extra-supported", text: "Queue entries exist." }],
    } : sourceBody;
    const { request, bytes, metadata, resolveProject, readCurrentBytes } = fixture(workerInput);
    const supplied = await fixture().prepare();
    if (!supplied) throw new Error("missing supplied fixture");
    const run = {
      id: "s020-trial", actorId: actor.userId, versionId: pinned.versionId,
      sampleInput: JSON.stringify(scenario === "legacy-supplied" ? supplied.input : request),
    };
    if (scenario === "source-revoked") {
      readCurrentBytes.mockResolvedValueOnce({ bytes, metadata }).mockRejectedValueOnce(new ProjectSourceVersionStale());
    }
    const sandbox = vi.fn(async (input: Parameters<typeof executeScript>[0]) => {
      const result = await executeScript(input);
      if (scenario !== "dropped-caveats" && scenario !== "selected-point-dropped") return result;
      const file = result.files[0]!;
      const output = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
      if (scenario === "dropped-caveats") output.draft.caveats = [];
      else {
        expect(output.draft.keyPoints).toHaveLength(2);
        const omitted = output.draft.keyPoints.pop();
        output.draft.sentenceMap.pop();
        output.draft.stats.itemsUsed--;
        output.draft.stats.bodyLength -= omitted.text.split(/\s+/u).length;
      }
      const changed = Buffer.from(JSON.stringify(output));
      return { ...result, files: [{ ...file, contentBase64: changed.toString("base64"), sizeBytes: changed.byteLength }] };
    });
    const complete = vi.fn().mockResolvedValue({
      text: [
        "```run_script",
        "const fs = require('node:fs'), path = require('node:path');",
        "const { brief } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
        `const input = JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(supplied.input)).toString("base64")}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'draft.json'), JSON.stringify(brief(input)));",
        "```",
      ].join("\n"), tokens: 0,
    });
    const putOnce = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [pinned] }, model: { complete }, sandbox: { run: sandbox },
      objects: { putOnce }, projectSources: { readCurrentBytes },
      syntheticTrialProject: scenario === "no-scope" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "test", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });
    if (scenario === "legacy-supplied") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(complete).toHaveBeenCalledTimes(1);
      expect(fail).not.toHaveBeenCalled();
      expect(putOnce).toHaveBeenCalledWith("skill-trial-runs/s020-trial/draft.json", expect.any(Uint8Array), expect.any(String));
      return;
    }
    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-scope") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(sandbox).not.toHaveBeenCalled();
    } else {
      expect(readCurrentBytes).toHaveBeenCalledTimes(2);
      expect(sandbox).toHaveBeenCalledTimes(1);
    }
    if (scenario !== "allowed") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "dropped-caveats" || scenario === "selected-point-dropped" ? "SCRIPT_FAILED_AFTER_RETRIES" : "DEPENDENCY_UNAVAILABLE",
      }));
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }

    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    expect(putOnce).toHaveBeenCalledTimes(1);
    const [key, stored] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/s020-trial/executive-briefing-preliminary-draft.json");
    const output = JSON.parse(Buffer.from(stored).toString("utf8"));
    expect(output).toMatchObject({
      scope: "synthetic-preliminary-review-only", source: { projectId, versionId: metadata.versionId, sha256: metadata.contentHash },
      draft: { ok: true, draftKind: "preliminary-draft", bluf: null, caveats: sourceBody.requiredCaveats },
    });
  },
);
