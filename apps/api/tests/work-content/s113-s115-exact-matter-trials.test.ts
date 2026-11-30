import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const actor = { orgId: toOrgId("synthetic-o"), userId: "member" };
const projectId = "synthetic-p";
const scope = { projectId, matterId: "matter", jurisdiction: "US" };
const fixture = { syntheticOnly: true };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const checklist = source("checklist", {
  ...fixture, kind: "matter-stage-checklist", jurisdiction: "US", initialStage: "intake",
  allowedTransitions: [{ from: "intake", to: "review" }],
});
const observation = source("event", {
  ...fixture, kind: "matter-stage-event", matterId: scope.matterId,
  sequence: 1, from: "intake", to: "review", occurredOn: "2026-11-30", anchor: "row",
});
const history = source("history", {
  ...fixture, kind: "matter-history", matterId: scope.matterId, reportedStage: "review", checklist: checklist.ref,
  entries: [{ source: observation.ref, sequence: 1, anchor: "row" }],
});
const baseline = source("baseline", {
  ...fixture, kind: "matter-status-snapshot", matterId: scope.matterId, jurisdiction: "US", observedOn: "2026-11-01",
  stage: { value: "intake", anchor: "old" }, blockers: [{ blockerId: "owner", state: "open", anchor: "R1" }],
});
const current = source("current", {
  ...fixture, kind: "matter-status-snapshot", matterId: scope.matterId, jurisdiction: "US", observedOn: "2026-11-30",
  stage: { value: "review", anchor: "new" }, blockers: [],
});
const cases = [
  {
    id: "S113", name: "matter-management", files: [checklist, history, observation], revokeVersion: observation.ref.versionId,
    sample: { ...fixture, scope, intent: "review-supplied-matter-timeline", compatibility: "S113-project-matter-history-v1", checklist: checklist.ref, history: history.ref },
    output: "matter-timeline-review.json", script: "scripts/review.cjs",
  },
  {
    id: "S115", name: "matter-update", files: [baseline, current], revokeVersion: current.ref.versionId,
    sample: { ...fixture, scope, intent: "prepare-matter-status-update", compatibility: "S115-project-matter-update-v1", baseline: baseline.ref, current: current.ref },
    output: "matter-status-update.json", script: "scripts/update.cjs",
  },
];
const pinned = (name: string): PinnedSkillContent => {
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/work-${name}/0.1.0.json`, import.meta.url), "utf8"));
  const versionId = `local-${name}`;
  return {
    stableName: name, name, content: "", versionId,
    package: TrustedSkillPackage.parse({ skillId: name, versionId, files: pack.skills[0].files }),
  };
};

describe.each(cases)("$id exact synthetic matter trial", ({ name, files, revokeVersion, sample, output, script }) => {
  const candidate = pinned(name);
  const sampleInput = JSON.stringify(sample);

  it("admits the normal controller only with a matching server-owned project", async () => {
    const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _member, _project, ref) => {
      const match = files.find(item => item.ref.versionId === ref.versionId);
      if (!match) throw new Error("missing");
      return match.snapshot;
    });
    const resolveProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(projectId);
    const enqueue = vi.fn();
    const kick = vi.fn();
    const controller = new SkillTrialRunController(
      { readPinnedSkills: vi.fn().mockResolvedValue([candidate]) } as unknown as AgentRunStore,
      { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as IdentityRepository,
      { enqueue } as unknown as SkillTrialRunStore, { kick } as SkillTrialRunExecutorPort, {} as LoggerPort,
      { readCurrentBytes }, {} as ObjectStore, { resolveProject },
    );
    const submit = () => controller.trialRun(actor, candidate.versionId, { versionId: candidate.versionId, sampleInput });
    await expect(submit()).rejects.toMatchObject({ status: 404 });
    expect(readCurrentBytes).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(readCurrentBytes).toHaveBeenCalledTimes(files.length);
    expect(kick).toHaveBeenCalledWith(actor.orgId);
  });

  it("runs the immutable sandbox and blocks both changed draft evidence and revoked sources before writes", async () => {
    let alter = false;
    let revoke = false;
    const sandbox = vi.fn(async (call: Parameters<typeof executeScript>[0]) => {
      const result = await executeScript(call);
      if (!alter) return result;
      const file = result.files[0]!;
      const draft = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"));
      draft.recommendedActions = ["select-matching-checklist"];
      if (output === "matter-status-update.json") draft.recommendedActions = ["select-matching-snapshots"];
      const bytes = Buffer.from(JSON.stringify(draft));
      return { ...result, files: [{ name: file.name, sizeBytes: bytes.length, contentBase64: bytes.toString("base64") }] };
    });
    const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (_org, _member, _project, ref) => {
      const match = files.find(item => item.ref.versionId === ref.versionId);
      if (!match || (revoke && ref.versionId === revokeVersion && sandbox.mock.calls.length)) throw new Error("denied");
      return match.snapshot;
    });
    const putOnce = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    const complete = vi.fn();
    const run = { id: "trial", actorId: actor.userId, versionId: candidate.versionId, sampleInput };
    const deps = {
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [candidate] },
      model: { complete }, sandbox: { run: sandbox }, objects: { putOnce }, projectSources: { readCurrentBytes },
      modelProvider: "test", modelId: "unused-model", log: () => undefined,
    } as unknown as ExecuteTrialRunDeps;
    await executeQueuedTrialRuns(deps, { orgId: actor.orgId });
    expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
    expect(readCurrentBytes).not.toHaveBeenCalled();
    expect(sandbox).not.toHaveBeenCalled();

    fail.mockClear();
    const scoped = { ...deps, syntheticTrialProject: { resolveProject: async () => projectId } };
    await executeQueuedTrialRuns(scoped, { orgId: actor.orgId });
    expect(readCurrentBytes).toHaveBeenCalledTimes(files.length * 2);
    expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ script: expect.stringContaining(script) }));
    expect(fail).not.toHaveBeenCalled();
    expect(putOnce).toHaveBeenCalledWith(`skill-trial-runs/trial/${output}`, expect.any(Uint8Array), expect.any(String));

    putOnce.mockClear();
    succeed.mockClear();
    alter = true;
    await executeQueuedTrialRuns(scoped, { orgId: actor.orgId });
    expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "SCRIPT_FAILED_AFTER_RETRIES" }));
    expect(putOnce).not.toHaveBeenCalled();
    expect(succeed).not.toHaveBeenCalled();

    sandbox.mockClear();
    fail.mockClear();
    alter = false;
    revoke = true;
    await executeQueuedTrialRuns(scoped, { orgId: actor.orgId });
    expect(sandbox).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
    expect(putOnce).not.toHaveBeenCalled();
    expect(succeed).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
});
