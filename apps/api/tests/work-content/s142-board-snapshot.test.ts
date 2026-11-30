import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { listTasks } from "../../src/application/board/list-tasks";
import { resolveBoardProjectRole } from "../../src/application/board/resolve-board-project-role";
import { readS142BoardSnapshot } from "../../src/application/work-content/read-s142-board-snapshot";

vi.mock("../../src/application/board/list-tasks", () => ({ listTasks: vi.fn() }));
vi.mock("../../src/application/board/resolve-board-project-role", () => ({ resolveBoardProjectRole: vi.fn() }));

const board = vi.mocked(listTasks);
const access = vi.mocked(resolveBoardProjectRole);
const deps = { identity: {}, db: {}, tasks: {} } as Parameters<typeof readS142BoardSnapshot>[0];
const actor = { orgId: toOrgId("org-1"), userId: "member-1" };
const request = { actor, projectId: "project-1", now: new Date("2026-11-30T12:00:00Z") };
const existing = { id: "task-2", projectId: request.projectId, title: "Review evidence", status: "todo",
  ownerUserId: null, updatedAt: "2026-11-29T11:00:00Z", privateField: "exclude" };
const other = { ...existing, id: "task-1", title: "Compare drafts", ownerUserId: "another-member" };

function setup(cards: readonly unknown[]) {
  board.mockReset();
  access.mockReset();
  access.mockResolvedValue({ ok: true, role: "member", groupId: null });
  board.mockResolvedValue({ cards } as Awaited<ReturnType<typeof listTasks>>);
}

it("uses the existing scope guard and only returns minimal visible task data", async () => {
  setup([existing, other]);
  const snapshot = await readS142BoardSnapshot(deps, request);
  expect(access).toHaveBeenCalledWith(deps.identity, actor.orgId, actor.userId, request.projectId);
  expect(board).toHaveBeenCalledWith(deps, { ...actor, projectId: request.projectId, now: request.now,
    scope: "project", role: "member", groupId: null });
  expect(snapshot).toMatchObject({ status: "read", source: { sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    originRefs: "unavailable" }, items: [{ taskId: other.id }, { taskId: existing.id, ownerUserId: null }] });
  expect(JSON.stringify(snapshot)).not.toContain("exclude");
});

it("leaves denied reads unavailable and skips the task repository", async () => {
  setup([existing]);
  access.mockResolvedValue({ ok: false, code: "NO_PROJECT_ROLE" });
  expect(await readS142BoardSnapshot(deps, request)).toEqual({ status: "unavailable" });
  expect(board).not.toHaveBeenCalled();
});

it.each([[{ ...existing, projectId: "other" }], [existing, existing]])(
  "refuses a mismatched or duplicate scoped result", (...cards) => {
    setup(cards);
    return expect(readS142BoardSnapshot(deps, request)).resolves.toEqual({ status: "unavailable" });
  },
);

it("binds digest to the member and observed facts while tolerating listing order", async () => {
  const digest = async (req = request) => {
    const result = await readS142BoardSnapshot(deps, req);
    return result.status === "read" ? result.source.sha256 : null;
  };
  setup([existing, other]);
  const first = await digest();
  setup([other, existing]);
  expect(await digest()).toBe(first);
  expect(await digest({ ...request, actor: { ...actor, userId: "member-2" } })).not.toBe(first);
  setup([other, { ...existing, title: "Edit evidence" }]);
  expect(await digest()).not.toBe(first);
});
