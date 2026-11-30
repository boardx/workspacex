import { expect, it, vi } from "vitest";
import { chatSkillPackageInputs } from "../../src/application/agent-run/chat-skill-package-inputs";
import { maybeRunSkillScript, type MaybeRunSkillScriptDeps } from "../../src/application/agent-run/run-skill-script";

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
    putOnce: async (key, bytes) => { persisted.set(key, bytes); },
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
    runId: "run-exact", pinnedSkillCount: 2, reply: firstScript,
    // The reply repeats a verified script. The matching body must retain its exact package.
    pinnedScriptSources: [{ text: firstScript, versionId: first.versionId }, { text: secondScript, versionId: second.versionId }],
    inputsForPinnedSkill: scoped, inputFiles: all,
  });
  expect(result).toMatchObject({ kind: "succeeded", attempts: 3 });
  expect(f.regenerate).toHaveBeenCalledWith(expect.any(String), first.versionId);
  expect(f.run.mock.calls.map(([request]) => request.inputFiles)).toEqual([
    scoped(first.versionId), scoped(first.versionId), scoped(second.versionId),
  ]);
  expect([...f.persisted.keys()]).toEqual(["agent-run-outputs/run-exact/first.txt", "agent-run-outputs/run-exact/second.txt"]);
});

it("does not dispatch a verified body with ambiguous or unavailable exact packages", async () => {
  const f = fixture();
  const result = await maybeRunSkillScript(f.deps, {
    runId: "run-exact", pinnedSkillCount: 2, reply: firstScript,
    pinnedScriptSources: [
      { text: firstScript, versionId: first.versionId }, { text: firstScript, versionId: second.versionId },
      { text: secondScript, versionId: "unavailable" },
    ],
    inputsForPinnedSkill: scoped, inputFiles: all,
  });
  expect(result.kind).toBe("not_attempted");
  expect(f.run).not.toHaveBeenCalled();
});
