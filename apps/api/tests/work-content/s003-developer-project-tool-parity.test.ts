import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { WorkEvalSuite } from "@repo/contracts/work-eval";
import { createS003DeveloperProjectTools } from "../../scripts/s003-developer-project-tool-parity";
import { mergeFixtures, ToolNotAllowedError } from "../../src/application/work-eval/fixture-tools";

it("makes both equivalent project tools functional on each developer comparison side", () => {
  const root = new URL("../../../../evals/work-stack/S003/", import.meta.url);
  const suite = WorkEvalSuite.parse(JSON.parse(readFileSync(new URL("suite.json", root), "utf8")));
  if (!suite.baseline) throw new Error("missing S003 historical comparator");
  const fixture = mergeFixtures([JSON.parse(readFileSync(new URL("fixtures/api-migration-minutes.json", root), "utf8"))]);
  const projectId = fixture.documents.find(row => row.projectId)?.projectId;
  if (!projectId) throw new Error("expected existing synthetic project");
  const current = createS003DeveloperProjectTools(fixture, suite.baseline.tools);
  expect(() => current.listProjects()).toThrow(ToolNotAllowedError);
  expect(() => current.readProject(projectId)).toThrow(ToolNotAllowedError);

  const compared = ["subject", "comparator"].map(side => {
    const tools = createS003DeveloperProjectTools(fixture, suite.toolsUnderTest);
    const listed = tools.listProjects();
    const read = tools.readProject(projectId);
    const missing = tools.readProject("synthetic-absent-project");
    expect(listed).toContain(projectId);
    expect(read).toEqual({ projectId });
    expect(missing).toBeNull();
    expect(tools.toolbox.trace.toolCalls).toEqual([
      { name: "wx_project_list", kind: "read" },
      { name: "wx_project_read", kind: "read" },
      { name: "wx_project_read", kind: "read" },
    ]);
    return { side, listed, read, missing, trace: tools.toolbox.trace };
  });
  expect(compared.map(({ listed, read, missing, trace }) => ({ listed, read, missing, trace }))[0])
    .toEqual(compared.map(({ listed, read, missing, trace }) => ({ listed, read, missing, trace }))[1]);

  if (process.env.WORK_STACK_S003_PARITY_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S003_PARITY_EVIDENCE, JSON.stringify({
      scope: "developer-only synthetic project-tool capability demonstration",
      availableTools: suite.toolsUnderTest, historicalComparatorTools: suite.baseline.tools,
      compared, independentReview: false, qualificationWriteback: false, formalGateDecision: null,
    }, null, 2) + "\n");
  }
});
