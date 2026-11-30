import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import type { DocumentSession } from "../../src/application/agent-run/standard-document-tools";
import type { NativeSessionTransport } from "../../src/application/agent-run/native-session-owner";
import { executeNativeMeetingNotes } from "../../src/infrastructure/agent-run/execute-native-meeting-notes";
import { sandboxOwnerKey } from "../../src/infrastructure/skill/sandbox-owner-key";
import { toOrgId } from "../../src/domain/org-id";

const skills = new URL("../../../../skills/", import.meta.url);
const require = createRequire(import.meta.url);
const { extract } = require(new URL("work-meeting-notes-revision-candidate/meeting-summary/scripts/extract.cjs", skills).pathname);
const { stableName, files } = JSON.parse(readFileSync(new URL("starter-packs/work-meeting-notes/0.2.0.json", skills), "utf8")).skills[0];
const versionId = "notes-v2";
const pin: PinnedSkillContent = { versionId, stableName, name: stableName, content: "",
  package: { skillId: "notes-package", versionId, files } };

const scope = { orgId: toOrgId("synthetic-org"), userId: "member", projectId: "project", threadId: "thread", runId: "run", attemptId: "attempt" };
const text = "CONDITIONAL D1 IF inventory sign-off | Prepare staging.\nCOMMIT D1 | I will prepare staging.";
const bytes = Buffer.from(text);
const hash = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const source = { artifactId: "notes", versionId: "artifact-v1", sha256: hash(bytes) };
const request = { compatibility: "S006-project-notes-v1", projectId: scope.projectId, source: { versionId: source.versionId, sha256: source.sha256 } };
const input = { materialKind: "notes", text, source: { ...source, projectId: scope.projectId } };

function fixture() {
  const objects = new Map<string, Uint8Array>();
  const create = vi.fn<NativeSessionTransport["create"]>().mockResolvedValue({
    sessionId: "123e4567-e89b-42d3-a456-426614174001", token: "a".repeat(64), expiresAt: 100,
  });
  const destroy = vi.fn<NativeSessionTransport["destroy"]>().mockResolvedValue(undefined);
  const success = (executionId: string) => ({
    executionId, exitCode: 0, output: JSON.stringify(extract(input)), truncated: false, timedOut: false, cancelled: false,
  });
  const execute = vi.fn<DocumentSession["execute"]>().mockImplementation(async invocation => success(invocation.executionId));
  const authorizedVersions = vi.fn().mockResolvedValue([versionId]);
  const readCurrentBytes = vi.fn().mockResolvedValue({
    metadata: { artifactId: source.artifactId, versionId: source.versionId, contentHash: source.sha256 }, bytes,
  });
  const deps = {
    sources: { readCurrentBytes }, runs: { readPinnedSkills: vi.fn().mockResolvedValue([pin]) },
    objects: {
      putOnce: vi.fn(async (key: string, data: Uint8Array) => { objects.set(key, data); }),
      get: vi.fn(async (key: string) => objects.get(key) ?? null),
    },
    authorizedVersions, transport: { create, destroy }, bindExecution: () => ({ execute }),
  };
  return { deps, create, destroy, execute, success, authorizedVersions, readCurrentBytes, objects };
}

it("attests exact package only after fixed execution succeeds and its exact bytes and receipt are saved", async () => {
  const f = fixture();
  const receipt = await executeNativeMeetingNotes(f.deps, scope, request);
  const [packageFiles, inputs, ownerKey] = f.create.mock.calls[0]!;
  expect(packageFiles.map(file => file.path)).toContain("/skills/meeting-summary/scripts/extract.cjs");
  expect(inputs?.map(file => file.path)).toEqual(["/inputs/meeting-notes.json"]);
  expect(JSON.parse(Buffer.from(inputs![0]!.contentBase64, "base64").toString())).toEqual(input);
  expect(ownerKey).toBe(sandboxOwnerKey(scope.orgId, scope.userId));
  expect(f.execute.mock.calls[0]![0].command).not.toContain(text);
  expect(f.destroy).toHaveBeenCalledOnce();
  expect(receipt.execution).toMatchObject({ stage: "execution_succeeded", skillVersion: versionId, skillId: "notes-package" });
  const persisted = f.objects.get(receipt.output.objectKey)!;
  expect(hash(persisted)).toBe(receipt.output.sha256);
  expect(JSON.parse(Buffer.from(persisted).toString())).toEqual(extract(input));
  expect(JSON.parse(Buffer.from(f.objects.get(receipt.receiptKey)!).toString())).toEqual({
    scope, source: input.source, execution: receipt.execution, output: receipt.output,
  });
  expect(f.authorizedVersions).toHaveBeenCalledTimes(2);
});

it.each(["exit", "truncated", "timedOut", "cancelled", "wrongId", "wrongOutput"] as const)("does not attest failed execution %s", async problem => {
  const f = fixture();
  f.execute.mockImplementationOnce(async ({ executionId }) => ({
    ...f.success(executionId),
    ...(problem === "exit" ? { exitCode: 1 } : {}),
    ...(problem === "truncated" ? { truncated: true } : {}),
    ...(problem === "timedOut" ? { timedOut: true } : {}),
    ...(problem === "cancelled" ? { cancelled: true } : {}),
    ...(problem === "wrongId" ? { executionId: "123e4567-e89b-42d3-a456-426614174002" } : {}),
    ...(problem === "wrongOutput" ? { output: "{}" } : {}),
  }));
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.destroy).toHaveBeenCalledOnce();
  expect(f.objects.size).toBe(0);
});

it("denies unauthorized, cross-project and unpinned requests before session creation", async () => {
  const f = fixture();
  f.authorizedVersions.mockResolvedValueOnce(null).mockResolvedValueOnce(["other-version"]);
  await expect(executeNativeMeetingNotes(f.deps, scope, { ...request, projectId: "other" })).rejects.toThrow();
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.create).not.toHaveBeenCalled();
});

it("rechecks permission and source after execution before recording the result", async () => {
  const f = fixture();
  f.authorizedVersions.mockResolvedValueOnce([versionId]).mockResolvedValueOnce(null);
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  const current = await f.readCurrentBytes();
  f.readCurrentBytes.mockResolvedValueOnce(current).mockRejectedValueOnce(new Error("source version changed"));
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.destroy).toHaveBeenCalledTimes(2);
  expect(f.objects.size).toBe(0);
});

it("does not save a receipt if immutable output readback differs", async () => {
  const f = fixture();
  f.deps.objects.get.mockResolvedValueOnce(Buffer.from("wrong payload"));
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.deps.objects.putOnce).toHaveBeenCalledOnce();
  expect([...f.objects.keys()].some(key => key.endsWith("/receipt.json"))).toBe(false);
});
