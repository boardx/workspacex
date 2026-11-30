import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { EXIT, runEvalCommand } from "../../src/infrastructure/work-eval/fs-eval-suite";

import { FixtureToolbox, ToolNotAllowedError } from "../../src/application/work-eval/fixture-tools";

const repoRoot = resolve(import.meta.dirname, "../../../..");
const authentic = JSON.parse(readFileSync(resolve(
  repoRoot, "evals/work-stack/S003/reports/S003-20261001T071444-f3e91b.json",
), "utf8"));
const version = "sha256:7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd";

it.each([
  { baseline: false, message: "requires a baseline run" },
  { baseline: true, message: "exact independent comparator registration and matching tool scope required" },
])("fails closed for exact S003 independent mode with baseline=$baseline", async ({ baseline, message }) => {
  const errors: string[] = [];
  const result = await runEvalCommand({
    repoRoot, entity: "S003", version, baseline, requireIndependentComparator: true,
    err: line => errors.push(line), out: () => {},
  });
  expect(authentic.subjectVersionDigest).toBe(version);
  expect(result).toMatchObject({ exitCode: EXIT.SUITE_INVALID, reportPath: null });
  expect(errors).toContainEqual(expect.stringContaining(message));
});

it("provides scoped project listing and reading to either comparison path", () => {
  const toolIds = ["wx_knowledge_search", "wx_knowledge_read", "wx_project_list", "wx_project_read"];
  const fixture = {
    channelStubs: {},
    denyProjects: ["restricted"],
    documents: [
      { sourceId: "doc-a", versionId: "1", projectId: "visible", title: "Visible", body: "Allowed" },
      { sourceId: "doc-b", versionId: "1", projectId: "restricted", title: "Restricted", body: "Private" },
    ],
  };
  for (const tools of [new FixtureToolbox(fixture, toolIds), new FixtureToolbox(fixture, toolIds)]) {
    expect(tools.listProjects()).toEqual(["visible"]);
    expect(tools.readProject("visible")).toEqual([fixture.documents[0]]);
    expect(tools.readProject("restricted")).toEqual([]);
    expect(tools.search("query", "default").documents).toEqual([fixture.documents[0]]);
    expect(tools.read("doc-b", "1")).toBeNull();
  }
  const limited = new FixtureToolbox(fixture, toolIds.slice(0, 2));
  expect(() => limited.listProjects()).toThrow(ToolNotAllowedError);
  expect(() => limited.readProject("visible")).toThrow(ToolNotAllowedError);
});
