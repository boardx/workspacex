import { FixtureToolbox, type MergedFixture } from "../src/application/work-eval/fixture-tools";

/**
 * Developer-only synthetic project projection. The production eval registry does not
 * use this adapter. Tool capabilities and allowlists are identical on each comparison
 * side, while allowed project facts come from the same fixture.
 */
export function createS003DeveloperProjectTools(fixture: MergedFixture, allowedTools: readonly string[]) {
  const toolbox = new FixtureToolbox(fixture, allowedTools);
  const visibleProjects = [...new Set(fixture.documents.flatMap(document => {
    const id = document.projectId;
    return id && !fixture.denyProjects.includes(id) ? [id] : [];
  }))].sort();
  return {
    toolbox,
    listProjects() {
      toolbox.call("wx_project_list");
      return [...visibleProjects];
    },
    readProject(projectId: string) {
      toolbox.call("wx_project_read");
      return visibleProjects.includes(projectId) ? { projectId } : null;
    },
  };
}
