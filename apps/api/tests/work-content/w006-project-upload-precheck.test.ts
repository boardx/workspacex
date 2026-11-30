import { beforeEach, expect, it, vi } from "vitest";
import { precheckW006ProjectUploads } from "../../src/application/work-content/w006-project-upload-precheck";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { visibleThread } from "../../src/application/knowledge-graph/read-thread-knowledge";
import { toOrgId } from "../../src/domain/org-id";

vi.mock("../../src/application/knowledge-graph/read-thread-knowledge", () => ({ visibleThread: vi.fn() }));

const source = { artifactId: "source", versionId: "version", sha256: "a".repeat(64) };
const second = { artifactId: "other-source", versionId: "other-version", sha256: "b".repeat(64) };
const input = { orgId: toOrgId("org"), userId: "reviewer", projectId: "project", threadId: "thread", sources: [source, second] };
const findProjectMembership = vi.fn();
const read = vi.fn();
const deps = { repo: { findProjectMembership }, projectSources: { read } } as unknown as Parameters<typeof precheckW006ProjectUploads>[0];
const thread = (projectId: string | null, createdBy: string) =>
  ({ facts: { projectId, createdBy } } as Awaited<ReturnType<typeof visibleThread>>);
const sources = input.sources.map(item => ({ artifactId: item.artifactId, versionId: item.versionId, contentHash: item.sha256, sizeBytes: 5 }));
const rejected = { status: "rejected-precheck", writes: false };
const passed = { status: "project-upload-sources-current", writes: false };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(visibleThread).mockResolvedValue(thread(input.projectId, input.userId));
  read.mockResolvedValue(sources);
});

it("checks a visible thread and all exact uploads as the current reviewer", async () => {
  await expect(precheckW006ProjectUploads(deps, input)).resolves.toEqual(passed);
  expect(visibleThread).toHaveBeenCalledWith(deps, { orgId: input.orgId, userId: input.userId }, input.threadId);
  expect(findProjectMembership).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledWith(input.orgId, input.userId, input.projectId, [
    { versionId: source.versionId, expectedSha256: source.sha256 },
    { versionId: second.versionId, expectedSha256: second.sha256 },
  ], { requireCurrentSources: true });
});

it("rechecks facilitator policy and stops on role loss before reading a source", async () => {
  vi.mocked(visibleThread).mockResolvedValue(thread(input.projectId, "other"));
  findProjectMembership.mockResolvedValueOnce({ projectRole: "facilitator" }).mockResolvedValueOnce({ projectRole: "member" });
  await expect(precheckW006ProjectUploads(deps, input)).resolves.toEqual(passed);
  read.mockClear();
  await expect(precheckW006ProjectUploads(deps, input)).resolves.toEqual(rejected);
  expect(read).not.toHaveBeenCalled();
});

it("withholds inspection for invisible, personal, and other-project threads", async () => {
  vi.mocked(visibleThread).mockRejectedValueOnce(new Error("not visible"))
    .mockResolvedValueOnce(thread(null, input.userId))
    .mockResolvedValueOnce(thread("other-project", input.userId));
  for (let count = 0; count < 3; count++) await expect(precheckW006ProjectUploads(deps, input)).resolves.toEqual(rejected);
  expect(read).not.toHaveBeenCalled();
});

it("returns the same empty rejection for stale, denied, partial, and wrong-artifact results", async () => {
  read.mockRejectedValueOnce(new ProjectSourceVersionStale()).mockRejectedValueOnce(new Error("denied"))
    .mockResolvedValueOnce(sources.slice(0, 1))
    .mockResolvedValueOnce([{ ...sources[0], artifactId: "wrong" }, sources[1]])
    .mockResolvedValueOnce([sources[0], sources[0]]);
  for (let count = 0; count < 5; count++) await expect(precheckW006ProjectUploads(deps, input)).resolves.toEqual(rejected);
});

it("does not read anything when the proposed source list is empty or ambiguous", async () => {
  for (const supplied of [[], [source, source], [{ ...source, sha256: "bad" }]]) {
    await expect(precheckW006ProjectUploads(deps, { ...input, sources: supplied })).resolves.toEqual(rejected);
  }
  expect(visibleThread).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});
