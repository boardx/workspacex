import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const orgId = toOrgId("test-org");
const actorId = "test-actor";
const projectId = "test-project";
const versionId = "installed-test";
const window = { start: "2026-12-02T13:00:00Z", end: "2026-12-02T16:00:00Z" };
const quote = "I will join the review on 2026-12-10.";
const candidates = [
  { packId: "work-meeting-availability", stableName: "meeting-scheduling", method: "scripts/availability.cjs",
    file: "meeting-availability-draft.json", result: "draft-only", input: {
      syntheticOnly: true, mode: "propose", availabilitySource: "stated", computedAt: "2026-12-02T09:00:00Z",
      organizerTimezone: "America/New_York", window, durationMinutes: 30,
      attendees: ["us", "them"].map(side => ({ key: side, side, required: true, workingFree: [window], busy: [] })),
    } },
  { packId: "work-sales-next-step", stableName: "sales-call-summary", method: "scripts/next-step.cjs",
    file: "sales-next-step-draft.json", result: "one-sided", input: {
      syntheticOnly: true, callStatus: "ended", nextStepId: "review",
      segments: [{ segmentId: "L1", side: "us", text: quote }],
      annotations: [{ segmentId: "L1", quote, posture: "stated-commitment", dateAsStated: "2026-12-10" }],
    } },
];

function setup(candidate: typeof candidates[number]) {
  const pack = JSON.parse(readFileSync(new URL(`../../../../skills/starter-packs/${candidate.packId}/0.1.0.json`, import.meta.url), "utf8"));
  const skill = { versionId, stableName: candidate.stableName, content: "offline candidate",
    package: { skillId: "synth-skill", versionId, files: pack.skills[0].files } };
  const bytes = Buffer.from(JSON.stringify(candidate.input));
  const reference = { artifactId: "input", versionId: "input-version", sha256: versionContentHash([computeContentHash(bytes)]) };
  const metadata = { artifactId: reference.artifactId, versionId: reference.versionId,
    contentHash: reference.sha256, sizeBytes: bytes.length };
  const start = { id: "trial", actorId, versionId, sampleInput: JSON.stringify(reference) };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  const succeed = vi.fn();
  const fail = vi.fn();
  const complete = vi.fn();
  const sandbox = vi.fn(executeScript);
  const putOnce = vi.fn(async () => undefined);
  const deps = {
    store: { claimQueued: async () => [start], fail, succeed },
    runs: { readPinnedSkills: async () => [skill] }, model: { complete }, sandbox: { run: sandbox },
    objects: { putOnce }, syntheticTrialProject: { resolveProject: async () => projectId },
    projectSources: { readCurrentBytes }, modelProvider: "", modelId: "", log: vi.fn(),
  } as unknown as ExecuteTrialRunDeps;
  return { deps, readCurrentBytes, succeed, fail, complete, sandbox, putOnce };
}

it.each(candidates)("runs the exact bound worker method for $stableName", async candidate => {
  const test = setup(candidate);
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.complete).not.toHaveBeenCalled();
  expect(test.fail).not.toHaveBeenCalled();
  expect(test.succeed).toHaveBeenCalledTimes(1);
  expect(test.readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(test.sandbox.mock.calls[0]?.[0].script).toContain(candidate.method);
  expect(test.putOnce).toHaveBeenCalledTimes(1);
  const [, bytes] = test.putOnce.mock.calls[0] as unknown as [string, Buffer];
  expect(JSON.parse(bytes.toString("utf8"))).toMatchObject({ status: candidate.result });
});

it.each(candidates)("refuses to persist $stableName when source becomes stale during the run", async candidate => {
  const test = setup(candidate);
  const read = test.readCurrentBytes.getMockImplementation()!;
  test.readCurrentBytes.mockImplementationOnce(read).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await executeQueuedTrialRuns(test.deps, { orgId })).toBe(1);
  expect(test.fail).toHaveBeenCalledWith(expect.objectContaining({ code: "DEPENDENCY_UNAVAILABLE" }));
  expect(test.succeed).not.toHaveBeenCalled();
  expect(test.putOnce).not.toHaveBeenCalled();
  expect(test.complete).not.toHaveBeenCalled();
});
