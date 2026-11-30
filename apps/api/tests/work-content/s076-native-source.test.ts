import { expect, it, vi } from "vitest";
import { resolveNativePrdReference } from "../../src/application/work-content/resolve-native-prd-reference";
import { resolveS076Source } from "../../src/application/work-content/resolve-s076-source";

vi.mock("../../src/application/work-content/resolve-native-prd-reference", () => ({ resolveNativePrdReference: vi.fn() }));

const prdReader = vi.mocked(resolveNativePrdReference);
const actor = { orgId: "org1", userId: "member" };
const input = { prd: { documentId: "prd1", versionId: "prd-v3" }, design: { designProjectId: "design1", prototypeVersionId: "prototype-v2" } };

function setup(caseName?: "stale" | "denied" | "version" | "design-project" | "comment-project") {
  prdReader.mockReset();
  if (caseName === "denied") prdReader.mockRejectedValue(new Error("private PRD"));
  else prdReader.mockResolvedValue({
    approval: { status: caseName === "stale" ? "superseded_requires_reapproval" : "approved_current" },
  } as Awaited<ReturnType<typeof resolveNativePrdReference>>);
  const getVersion = vi.fn(async () => ({
    id: caseName === "version" ? "prototype-v1" : "prototype-v2",
    projectId: caseName === "design-project" ? "design2" : "design1",
    prototype: [],
  }));
  const listComments = vi.fn(async () => [{
    id: "comment1", nodeId: "button1", frameIndex: 0, text: "Verify spacing", resolved: false,
    projectId: caseName === "comment-project" ? "design2" : "design1", authorId: "hidden-author",
  }]);
  const projects = { forOrg: vi.fn(() => ({ getVersion })) };
  const comments = { forOrg: vi.fn(() => ({ listComments })) };
  const deps = { projects, comments, prd: {} } as unknown as Parameters<typeof resolveS076Source>[0];
  return { deps, projects, getVersion, comments, listComments };
}

it("loads only the current approved PRD and exact scoped prototype, with separately labeled current comments", async () => {
  const { deps, projects, getVersion, comments, listComments } = setup();
  const result = await resolveS076Source(deps, actor, input);
  expect(prdReader).toHaveBeenCalledWith(deps.prd, "org1", "member", input.prd);
  expect(projects.forOrg).toHaveBeenCalledWith("org1");
  expect(getVersion).toHaveBeenCalledWith("design1", "prototype-v2");
  expect(comments.forOrg).toHaveBeenCalledWith("org1");
  expect(listComments).toHaveBeenCalledWith("design1");
  expect(result.design.currentProjectComments).toEqual([{
    id: "comment1", nodeId: "button1", frameIndex: 0, text: "Verify spacing", resolved: false,
  }]);
});

it.each(["stale", "denied"] as const)("withholds design lookup after %s PRD", async scenario => {
  const { deps, projects } = setup(scenario);
  await expect(resolveS076Source(deps, actor, input)).rejects.toMatchObject({ message: "S076_SOURCE_UNAVAILABLE", code: "S076_SOURCE_UNAVAILABLE" });
  expect(projects.forOrg).not.toHaveBeenCalled();
});

it.each(["version", "design-project", "comment-project"] as const)("refuses mismatched %s without returning contents", async scenario => {
  const { deps } = setup(scenario);
  await expect(resolveS076Source(deps, actor, input)).rejects.toThrow(/^S076_SOURCE_UNAVAILABLE$/);
});

it("rejects supplied tenant, mutable locator and injected body before reading sources", async () => {
  const { deps } = setup();
  for (const unsafe of [
    { ...input, orgId: "org2" },
    { ...input, prd: { documentId: "prd1" } },
    { ...input, design: { ...input.design, prototype: ["unsafe"] } },
  ]) {
    await expect(resolveS076Source(deps, actor, unsafe)).rejects.toThrow(/^S076_SOURCE_UNAVAILABLE$/);
  }
  expect(prdReader).not.toHaveBeenCalled();
});
