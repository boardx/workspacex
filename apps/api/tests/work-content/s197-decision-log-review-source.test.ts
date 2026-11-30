import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { DecisionLogReviewCandidateOutput } from "@repo/contracts/decision-log-review-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactDecisionLogReviewCandidate, prepareDecisionLogReviewTrial } from "../../src/application/skill/prepare-decision-log-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s197-testing"), userId: "member" };
const projectId = "synthetic-decision-project";
const referenceTime = "2026-09-30T09:12:00Z";
const entries = [
  { entryId: "overdue", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-09-15" } },
  { entryId: "today", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-09-30" } },
  { entryId: "future", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-10-01" } },
  { entryId: "superseded", status: "superseded", decidedAt: "2026-08-30", reviewTrigger: { kind: "date", value: "2026-09-01" } },
  { entryId: "reversed", status: "reversed", decidedAt: "2026-08-29", reviewTrigger: { kind: "date", value: "2026-09-01" } },
  { entryId: "event", status: "active", decidedAt: "2026-08-30", reviewTrigger: { kind: "event", value: "q4-review" } },
  { entryId: "missing", status: "active", decidedAt: "2026-08-30" },
];

function fixture(items: unknown = entries) {
  const bytes = Buffer.from(JSON.stringify({ compatibility: "S197-synthetic-review-log-v1", entries: items }));
  const metadata = { artifactId: "index", versionId: "index-v2", sizeBytes: bytes.byteLength,
    contentHash: versionContentHash([computeContentHash(bytes)]) };
  const request = { compatibility: "S197-project-decision-review-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash } };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const prepare = (input: unknown = request) => prepareDecisionLogReviewTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(input), () => new Date(referenceTime),
  );
  return { request, metadata, bytes, resolveProject, readCurrentBytes, prepare };
}

function candidate() {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-decision-log-review/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-decision-log-review", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S197 pack");
  expect(skill.semanticVersion).toBe("1.0.1");
  const pinned = {
    name: skill.name, stableName: skill.stableName, content: "", versionId: "s197-skill",
    package: { skillId: "S197", versionId: "s197-skill", files: [...skill.files] },
  };
  return { skill, pinned };
}

it("runs exact S197 against a frozen reference date and proposes no state changes", async () => {
  const { skill, pinned } = candidate();
  expect(isExactDecisionLogReviewCandidate(pinned)).toBe(true);
  expect(isExactDecisionLogReviewCandidate({ ...pinned, versionId: "other" })).toBe(false);

  const cases = [
    { id: "active-dates-and-unverified-events", items: entries },
    { id: "duplicate-records", items: [...entries, entries[0]], error: true },
    { id: "future-decision", items: [{ ...entries[0], decidedAt: "2026-10-01" }], error: true },
  ];
  const records = [];
  for (const item of cases) {
    const scoped = fixture(item.items);
    const input = await scoped.prepare();
    if (!input) throw new Error("authorized fixture was rejected");
    expect(input.asOf).toBe("2026-09-30");
    expect(scoped.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
      versionId: scoped.metadata.versionId, expectedSha256: scoped.metadata.contentHash,
    });
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(review(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "result.json");
    if (!raw) throw new Error("missing S197 result");
    const output = DecisionLogReviewCandidateOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    if (item.error) {
      expect(output).toEqual({ ok: false, error: "DECISION_LOG_INPUT_INVALID" });
    } else {
      expect(output).toMatchObject({
        ok: true, mode: "review-due", effectState: "proposed-not-applied", asOf: input.asOf, source: input.source,
        reviewDue: [
          { entryId: "overdue", dueBecause: "date-passed", since: "2026-09-15" },
          { entryId: "today", dueBecause: "date-passed", since: "2026-09-30" },
        ],
        notEvaluated: [
          { entryId: "event", reason: "event-not-verified" }, { entryId: "missing", reason: "trigger-missing" },
        ],
      });
      expect(output).not.toHaveProperty("newEntries");
      expect(output).not.toHaveProperty("statusChangeProposals");
    }
    records.push({ id: item.id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S197_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S197_DEV_EVIDENCE, JSON.stringify({
      stableId: "S197", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer-only current synthetic exact source and local package; no product log, decisions or effects",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});

it("rejects caller reference dates and decision data, stale reads and tampered bytes", async () => {
  const scoped = fixture();
  expect(await scoped.prepare({ ...scoped.request, asOf: "2027-01-01", entries })).toBeNull();
  scoped.resolveProject.mockResolvedValueOnce(null);
  expect(await scoped.prepare()).toBeNull();
  expect(scoped.readCurrentBytes).not.toHaveBeenCalled();
  scoped.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await scoped.prepare()).toBeNull();
  scoped.readCurrentBytes.mockResolvedValueOnce({
    metadata: scoped.metadata, bytes: Buffer.alloc(scoped.bytes.byteLength, 0x41),
  });
  expect(await scoped.prepare()).toBeNull();
  expect(await fixture([{ ...entries[0], subject: "private textual fixture outside index scope" }]).prepare()).toBeNull();
});

it("gates exact S197 submission on trusted fixture scope and preserves the legacy package", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const { pinned } = candidate();
  const oldPack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-executive/1.0.0.json", import.meta.url,
  ), "utf8")), { packId: "work-executive", packVersion: "1.0.0" });
  const old = oldPack.skills.find(skill => skill.stableName === "decision-logging");
  if (!old) throw new Error("missing S197 legacy");
  const legacy = { ...pinned, versionId: "s197-legacy", package: { ...pinned.package, versionId: "s197-legacy", files: [...old.files] } };
  expect(old.semanticVersion).toBe("1.0.0");
  expect(isExactDecisionLogReviewCandidate(legacy)).toBe(false);

  const { request, resolveProject, readCurrentBytes } = fixture();
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn(async (_org: string, ids: readonly string[]) =>
      [pinned, legacy].filter(skill => ids.includes(skill.versionId))) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick, tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4], { readCurrentBytes },
    {} as ConstructorParameters<typeof SkillTrialRunController>[6], { resolveProject },
  );
  const submit = (versionId: string, input: unknown) => controller.trialRun(actor, versionId, {
    versionId, sampleInput: JSON.stringify(input),
  });
  resolveProject.mockResolvedValueOnce(null);
  await expect(submit(pinned.versionId, request)).rejects.toMatchObject({ status: 404 });
  expect(readCurrentBytes).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();

  const checked = resolveProject.mock.calls.length;
  await expect(submit(legacy.versionId, { mode: "review-due" })).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(resolveProject.mock.calls).toHaveLength(checked);
  expect(readCurrentBytes).not.toHaveBeenCalled();
  await expect(submit(pinned.versionId, request)).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it.each(["allowed-cross-midnight", "stale-source", "fabricated-event", "no-scope"] as const)(
  "stores only a current S197 review list using its frozen date (%s)", async scenario => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const { pinned } = candidate();
    const { request, bytes, metadata, resolveProject, readCurrentBytes } = fixture();
    if (scenario === "stale-source") {
      readCurrentBytes.mockResolvedValueOnce({ bytes, metadata }).mockRejectedValueOnce(new ProjectSourceVersionStale());
    }
    const run = { id: "s197-trial", actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(request) };
    const sandbox = vi.fn(async (input: Parameters<typeof executeScript>[0]) => {
      const result = await executeScript(input);
      if (scenario !== "fabricated-event") return result;
      const file = result.files[0]!;
      const parsed = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
      parsed.reviewDue.push({ entryId: "event", dueBecause: "date-passed", since: "2026-09-30" });
      const changed = Buffer.from(JSON.stringify(parsed));
      return { ...result, files: [{ ...file, contentBase64: changed.toString("base64"), sizeBytes: changed.byteLength }] };
    });
    const complete = vi.fn();
    const putOnce = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    const start = Date.parse("2026-09-30T23:59:59Z");
    const end = Date.parse("2026-10-01T00:00:01Z");
    const now = vi.fn().mockReturnValue(end).mockReturnValueOnce(start);
    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [pinned] }, model: { complete }, sandbox: { run: sandbox },
      objects: { putOnce }, projectSources: { readCurrentBytes }, now,
      syntheticTrialProject: scenario === "no-scope" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });
    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-scope") {
      expect(readCurrentBytes).not.toHaveBeenCalled();
      expect(sandbox).not.toHaveBeenCalled();
    } else {
      expect(readCurrentBytes).toHaveBeenCalledTimes(2);
      expect(sandbox).toHaveBeenCalledTimes(1);
    }
    if (scenario !== "allowed-cross-midnight") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "fabricated-event" ? "SCRIPT_FAILED_AFTER_RETRIES" : "DEPENDENCY_UNAVAILABLE",
      }));
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }

    expect(fail).not.toHaveBeenCalled();
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    expect(putOnce).toHaveBeenCalledTimes(1);
    const [key, stored] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/s197-trial/decision-log-review-draft.json");
    const output = DecisionLogReviewCandidateOutput.parse(JSON.parse(Buffer.from(stored).toString("utf8")));
    expect(output).toMatchObject({
      ok: true, mode: "review-due", asOf: "2026-09-30", effectState: "proposed-not-applied",
      reviewDue: [{ entryId: "overdue" }, { entryId: "today" }],
      notEvaluated: [{ entryId: "event", reason: "event-not-verified" }, { entryId: "missing", reason: "trigger-missing" }],
    });
  },
);
