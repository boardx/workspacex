import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { chatSkillPackageInputs } from "../../src/application/agent-run/chat-skill-package-inputs";
import { maybeRunSkillScript, pinnedChatSandboxReceiptKey, type MaybeRunSkillScriptDeps } from "../../src/application/agent-run/run-skill-script";

import { ObjectExistsError } from "../../src/application/artifact/ports";
import { toOrgId } from "../../src/domain/org-id";

const scope = { owner: { orgId: toOrgId("verified-org"), userId: "member" }, runId: "run-exact", attemptId: "attempt-1" };
const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const verified = (text: string, versionId: string) => ({
  text, versionId, stableName: versionId, sourceToolCallId: `tool-${versionId}`, packageSha256: digest(versionId),
});

const packageFor = (stableName: string) => ({
  stableName,
  versionId: `${stableName}-v1`,
  name: stableName,
  content: "instructions",
  package: {
    skillId: stableName, versionId: `${stableName}-v1`,
    files: [{ path: "SKILL.md", contentBase64: "YQ==", mediaType: "text/markdown", digest: "a".repeat(64) }],
  },
});
const first = packageFor("first");
const second = packageFor("second");
const attachment = { name: "authorized.txt", contentBase64: "YQ==" };
const scoped = (versionId: string) => {
  const mounted = [first, second].filter(skill => skill.versionId === versionId);
  return mounted.length === 1 ? chatSkillPackageInputs(mounted, [attachment]).files : undefined;
};
const all = chatSkillPackageInputs([first, second], [attachment]).files;
const block = (body: string) => "```run_script\n" + body + "\n```";
const firstScript = block("// first artifact");
const secondScript = block("// second artifact");

function fixture() {
  const run = vi.fn<NonNullable<MaybeRunSkillScriptDeps["sandbox"]>["run"]>();
  const persisted = new Map<string, Uint8Array>();
  const objects: NonNullable<MaybeRunSkillScriptDeps["objects"]> = {
    putOnce: async (key, bytes) => {
      if (persisted.has(key)) throw new ObjectExistsError(key);
      persisted.set(key, bytes);
    },
    get: async key => persisted.get(key) ?? null, head: async () => null,
  };
  const regenerate = vi.fn<MaybeRunSkillScriptDeps["regenerate"]>().mockResolvedValue(block("// corrected artifact"));
  return { run, persisted, regenerate, deps: { sandbox: { run }, objects, regenerate, log: vi.fn() } };
}
const succeeded = (name: string) => ({
  exitCode: 0, stdout: "", stderr: "", timedOut: false, durationMs: 1,
  files: [{ name, sizeBytes: 1, contentBase64: "YQ==" }],
});

it("runs each verified source and its retry with only its pinned package plus existing attachments", async () => {
  const f = fixture();
  f.run.mockResolvedValueOnce({ ...succeeded("unused.txt"), exitCode: 1, files: [], stderr: "fixture error" });
  f.run.mockResolvedValueOnce(succeeded("first.txt")).mockResolvedValueOnce(succeeded("second.txt"));
  const result = await maybeRunSkillScript(f.deps, {
    ...scope, pinnedSkillCount: 2, reply: firstScript,
    // The reply repeats a verified script. The matching body must retain its exact package.
    pinnedScriptSources: [verified(firstScript, first.versionId), verified(secondScript, second.versionId)],
    inputsForPinnedSkill: scoped, inputFiles: all,
  });
  expect(result).toMatchObject({ kind: "succeeded", attempts: 3 });
  expect(f.regenerate).toHaveBeenCalledWith(expect.any(String), first.versionId);
  expect(f.run.mock.calls.map(([request]) => request.inputFiles)).toEqual([
    scoped(first.versionId), scoped(first.versionId), scoped(second.versionId),
  ]);
  const firstKey = "agent-run-outputs/run-exact/first.txt";
  const secondKey = "agent-run-outputs/run-exact/second.txt";
  const receiptFor = (key: string) => pinnedChatSandboxReceiptKey(scope.owner.orgId, scope.runId, key);
  expect([...f.persisted.keys()]).toEqual([firstKey, receiptFor(firstKey), secondKey, receiptFor(secondKey)]);
  const proof = JSON.parse(Buffer.from(f.persisted.get(receiptFor(firstKey))!).toString("utf8"));
  expect(proof).toMatchObject({
    kind: "pinned-chat-sandbox-output-v1", runId: scope.runId, attemptId: scope.attemptId,
    orgId: scope.owner.orgId, userId: scope.owner.userId, skillVersionId: first.versionId,
    sourceToolCallId: `tool-${first.versionId}`, packageSha256: digest(first.versionId), attempts: 2,
    sourceOutputSha256: digest(firstScript), executedScriptSha256: digest(f.run.mock.calls[1]![0].script),
    artifact: { objectKey: firstKey, sizeBytes: 1, sha256: digest("a") },
  });
  expect(result.kind === "succeeded" ? result.files.map(file => file.objectKey) : []).toEqual([firstKey, secondKey]);
});

it("does not dispatch a verified body with ambiguous or unavailable exact packages", async () => {
  const f = fixture();
  const result = await maybeRunSkillScript(f.deps, {
    ...scope, pinnedSkillCount: 2, reply: firstScript,
    pinnedScriptSources: [
      verified(firstScript, first.versionId), verified(firstScript, second.versionId), verified(secondScript, "unavailable"),
    ],
    inputsForPinnedSkill: scoped, inputFiles: all,
  });
  expect(result.kind).toBe("not_attempted");
  expect(f.run).not.toHaveBeenCalled();
});

it("does not attest a successful sandbox result if the immutable output key already has different bytes", async () => {
  const f = fixture();
  const key = "agent-run-outputs/run-exact/first.txt";
  f.persisted.set(key, Buffer.from("different previous bytes"));
  f.run.mockResolvedValueOnce(succeeded("first.txt"));
  const result = await maybeRunSkillScript(f.deps, {
    ...scope, pinnedSkillCount: 1, reply: "Review output.",
    pinnedScriptSources: [verified(firstScript, first.versionId)], inputsForPinnedSkill: scoped,
  });
  expect(result.kind).toBe("failed");
  expect(result.files).toEqual([]);
  expect([...f.persisted.keys()]).toEqual([key]);
  expect(f.run).toHaveBeenCalledOnce();
});
