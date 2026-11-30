import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { BoundProcessMapInput, BoundProcessMapOutput } from "@repo/contracts/process-map-candidate";
import { readCurrentProcessMapDraft, processMapTrialScript } from "../../src/application/skill/prepare-process-map-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic"), userId: "member", projectId: "project" };
const coords = { artifactId: "upload-one", versionId: "version-one", sha256: "a".repeat(64) };
const versionId = "exact-installed-version";
const trialRunId = "trial-one";
const name = "process-map-draft.json";
const objectKey = `skill-trial-runs/${trialRunId}/${name}`;
const path = new URL("../../../../skills/starter-packs/work-process-map/0.2.0.json", import.meta.url);
const pack = verifySkillStarterPack(JSON.parse(readFileSync(path, "utf8")), { packId: "work-process-map", packVersion: "0.2.0" });
const pinned = { stableName: "process-mapping", name: "Process Mapping", content: "", versionId,
  package: { versionId, skillId: "skill-one", files: pack.skills[0]!.files } };

async function fixture(measured = true) {
  const log = {
    syntheticOnly: true, processKey: "intake", handoff: { fromLane: "source", toLane: "destination" },
    observations: measured ? [21, 13, 60].map((duration, index) => ({
      evidenceId: `sample-${index}`, queuedAtMs: 10, startedAtMs: duration + 10,
    })) : [],
  };
  const input = BoundProcessMapInput.parse({ ...log, source: coords });
  const result = await executeScript({ timeoutMs: 5_000,
    script: processMapTrialScript(input).split("\n").slice(1,-1).join("\n"),
    inputFiles: pinned.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  expect(result.exitCode, result.stderr).toBe(0);
  const actual = BoundProcessMapOutput.parse(JSON.parse(Buffer.from(result.files.find(file => file.name === name)!.contentBase64, "base64").toString()));
  let bytes: Buffer;
  const sourceBytes = Buffer.from(JSON.stringify(log));
  let row: TrialRunRow = {
    id: trialRunId, actorId: actor.userId, versionId, status: "succeeded", output: null, durationMs: null,
    sampleInput: JSON.stringify({ compatibility: "S018-project-log-v1", projectId: actor.projectId,
      source: { versionId: coords.versionId, sha256: coords.sha256 } }),
    tokens: null, artifacts: [], failureCode: null, failureStderr: null, attempts: 1,
  };
  const deps = {
    store: { findForActor: vi.fn(async () => row) },
    runs: { readPinnedSkills: vi.fn(async () => [pinned]) },
    sources: { readCurrentBytes: vi.fn(async () => ({ bytes: sourceBytes, metadata: {
      versionId: coords.versionId, artifactId: coords.artifactId, contentHash: coords.sha256, sizeBytes: sourceBytes.length,
    } })) },
    objects: { get: vi.fn(async () => bytes) },
  };
  const withDraft = (draft: unknown) => {
    bytes = Buffer.from(JSON.stringify(draft));
    row = { ...row, artifacts: [{ name, objectKey, sizeBytes: bytes.length, mime: "application/json" }] };
    return { trialRunId, versionId, expectedSha256: createHash("sha256").update(bytes).digest("hex") };
  };
  return { actual, deps, withDraft, swapActor: () => { row = { ...row, actorId: "other-member" }; } };
}

it("reopens exact method output on the current log and suppresses spoofed p90, vectors and topology", async () => {
  const { actual, deps, withDraft } = await fixture();
  const accepted = await readCurrentProcessMapDraft(deps, actor, withDraft(actual));
  expect(accepted?.draft.wait.timing).toMatchObject({ basis: "measured", p50Ms: 21, p90Ms: 60 });
  for (const draft of [
    { ...actual, wait: { ...actual.wait, timing: { ...actual.wait.timing, p90Ms: 22 } } },
    { ...actual, wait: { ...actual.wait, timing: { ...actual.wait.timing, evidenceIds: ["forged"] } } },
    { ...actual, edges: actual.edges.map(edge => ({ ...edge, to: "unrelated-node" })) },
  ]) {
    expect(await readCurrentProcessMapDraft(deps, actor, withDraft(draft))).toBeNull();
  }
});

it("validates unknown wait and prevents an actor-mismatched run returning any detail", async () => {
  const { actual, deps, withDraft, swapActor } = await fixture(false);
  expect((await readCurrentProcessMapDraft(deps, actor, withDraft(actual)))?.draft.wait.timing).toEqual({ basis: "unknown" });
  expect(await readCurrentProcessMapDraft(deps, actor, withDraft({ ...actual, openQuestions: [] }))).toBeNull();
  const locator = withDraft(actual);
  deps.objects.get.mockClear();
  deps.sources.readCurrentBytes.mockRejectedValueOnce(new Error("source revoked"));
  expect(await readCurrentProcessMapDraft(deps, actor, locator)).toBeNull();
  expect(deps.objects.get).not.toHaveBeenCalled();
  swapActor();
  expect(await readCurrentProcessMapDraft(deps, actor, locator)).toBeNull();
});
