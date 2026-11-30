import { expect, it, vi } from "vitest";
import type { ResolveVisibilityDeps } from "../../src/application/chat/resolve-visibility";
import { createS003NativeKnowledgeReader } from "../../src/application/research/s003-native-knowledge-reader";
import { toOrgId } from "../../src/domain/org-id";

const orgId = toOrgId("synthetic-org");
const actor = { orgId, userId: "member", projectId: "project", threadId: "thread" };
const run = { orgId, parentRunId: "native-run", attemptId: "actual-attempt", leaseEpoch: 2 };
const args = { sourceId: "segment:source", versionId: "exact", projectId: actor.projectId };
const thread = {
  threadId: actor.threadId, projectId: actor.projectId, groupId: null,
  createdBy: actor.userId, visibilityScope: "plenary" as const, archived: false,
};

function fixture() {
  const read = vi.fn().mockResolvedValue({ sourceId: args.sourceId, sourceVersion: args.versionId });
  const check = vi.fn().mockResolvedValue({ allowed: true });
  const runs = {
    findRequesterUserId: vi.fn().mockResolvedValue(actor.userId),
    findLocator: vi.fn().mockResolvedValue({ projectId: actor.projectId, threadId: actor.threadId }),
  };
  const repo = {
    findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant", teamId: null }),
    findProjectMembership: vi.fn().mockResolvedValue({ projectRole: "facilitator", isHost: true, groupId: null }),
    findNonWorkshopStanding: vi.fn().mockResolvedValue(null),
    findBindings: vi.fn().mockResolvedValue(new Map()),
  };
  const findThreadFacts = vi.fn().mockResolvedValue(thread);
  const visibility: ResolveVisibilityDeps = {
    repo: repo as unknown as ResolveVisibilityDeps["repo"], ids: { next: () => "decision" },
    chat: { findThreadFacts } as unknown as ResolveVisibilityDeps["chat"],
  };
  const reader = createS003NativeKnowledgeReader({ knowledge: { read }, authority: { check }, runs, visibility }, run);
  return { reader, read, check, runs, repo, findThreadFacts };
}

it("uses the current requester, project, exact version and native attempt for the real read port", async () => {
  const test = fixture();
  await expect(test.reader.read(actor, args)).resolves.toEqual({ sourceId: args.sourceId, sourceVersion: args.versionId });
  expect(test.check).toHaveBeenCalledWith({ ...run, toolName: "wx_knowledge_read", toolArgs: args });
  expect(test.runs.findLocator).toHaveBeenCalledWith(orgId, run.parentRunId);
  expect(test.findThreadFacts).toHaveBeenCalledWith(orgId, actor.threadId);
  expect(test.read).toHaveBeenCalledWith({ ...actor, modelRequestAccounting: {
    orgId, runId: run.parentRunId, attemptId: run.attemptId, leaseEpoch: run.leaseEpoch,
  } }, args);
});

it("refuses when the attempt grant or requester changes", async () => {
  const test = fixture();
  test.check.mockResolvedValueOnce({ allowed: false, reason: "attempt_stale" });
  await expect(test.reader.read(actor, args)).rejects.toThrow("s003_native_read_unavailable");
  test.runs.findRequesterUserId.mockResolvedValueOnce("other");
  await expect(test.reader.read(actor, args)).rejects.toThrow("s003_native_read_unavailable");
  expect(test.read).not.toHaveBeenCalled();
});

it("rechecks stored thread visibility before every permitted read", async () => {
  const test = fixture();
  await test.reader.read(actor, args);
  test.repo.findOrgMembership.mockResolvedValue(null);
  await expect(test.reader.read(actor, args)).rejects.toThrow("s003_native_read_unavailable");
  expect(test.read).toHaveBeenCalledTimes(1);
});

it("refuses a different project, thread and org without disclosure", async () => {
  const test = fixture();
  await expect(test.reader.read(actor, { ...args, projectId: "other" })).rejects.toThrow("s003_native_read_unavailable");
  await expect(test.reader.read({ ...actor, orgId: toOrgId("other") }, args)).rejects.toThrow("s003_native_read_unavailable");
  expect(test.check).not.toHaveBeenCalled();
  await expect(test.reader.read({ ...actor, threadId: "other" }, args)).rejects.toThrow("s003_native_read_unavailable");
  expect(test.read).not.toHaveBeenCalled();
});
