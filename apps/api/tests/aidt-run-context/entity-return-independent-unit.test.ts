import { expect, it, vi } from "vitest";
import { AIDT_GUIDED_BRAINSTORM_METHOD, AidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { AIDT_STAGE_IDENTITIES, type AidtContextSelector } from "@repo/contracts/aidt-run-context";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";
import { PgAidtRunContextProvider } from "../../src/infrastructure/aidt-run-context/pg-aidt-run-context-provider";
import { aidtEntityThreadId } from "../../src/application/aidt-stages/entity-thread";
import { toOrgId } from "../../src/domain/org-id";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import type { AidtRunContextSnapshotStore } from "../../src/application/aidt-run-context/ports";

// This suite exercises real prepareIn/thread-selector/checkReturn/prepare behavior.
// Private DB access/focus ports are isolated; it is not a PostgreSQL permission or model test.
const base = { orgId: toOrgId("qa-org"), projectId: "qa-project", userId: "qa-member" };
const entity = "qa-current-entity", thread = aidtEntityThreadId(base, 2, entity, "stage");
const actor = { ...base, threadId: thread };
const selector: AidtContextSelector = { schemaVersion: 1, projectId: base.projectId, purpose: "stage", stageId: 2, entityId: entity, stageRevisions: [], returnRevision: 9 };
function row(): SharedStageValue {
  return { projectId: base.projectId, stageId: 6, revision: 9, sourceStageRevisions: [], updatedBy: "qa", updatedAt: "2026-11-22T08:00:00Z", content: { schemaVersion: 1, draft: { fields: {
    questionSnapshot: JSON.stringify({ schemaVersion: 1, question: "合成旧问题", beforeTestBelief: "旧预期", verificationBasis: "QA", verificationLimits: "待真实验证", prototypeRef: "old-v2", sourceStageRevision: null }),
    version: "old-v2", understandingChangeStatus: "insufficient", unresolvedQuestions: "证据不足", returnStep: "2", returnReason: "补访", nextAction: "核对情境", reflectionConfirmed: "true",
  }, ideas: [], selectedIdeaId: "" } } };
}
function fixture(stage = row(), focusStage = 2) {
  const session = { query: vi.fn(async () => ({ rows: [{ timeout: "0" }], rowCount: 1 })) } as unknown as TenantSession;
  const db: DatabasePort = { async withTenant() { throw new Error("Unexpected outer DB access"); }, async withoutTenant() { throw new Error("Forbidden"); }, async close() {} };
  const store = { readIn: vi.fn(), readScopeIn: vi.fn(), saveIn: vi.fn(), appendIn: vi.fn(), eventsIn: vi.fn() } as AidtRunContextSnapshotStore;
  const provider = new PgAidtRunContextProvider(db, { load: vi.fn() }, store, () => true);
  const stages = {
    list: vi.fn(async () => ({ items: [{ stageId: 2, revision: 0, unlocked: true }, { ...stage, unlocked: true }] })),
    getRevision: vi.fn(async (_actor: typeof actor, _stageId: number, _revision: number) => ({ stage })),
  };
  const access = vi.fn(async () => ({ decision: {}, stages, db }));
  const identity = AIDT_STAGE_IDENTITIES.find(item => item.id === focusStage)!;
  const focus = vi.fn(async () => ({ skillId: "qa-skill", skillVersionId: "qa-skill-version", skillStableName: identity.skill, title: identity.title }));
  Reflect.set(provider, "accessIn", access); Reflect.set(provider, "focusIn", focus);
  return { provider, session, access, stages };
}
const run = { runId: "qa-run", inputMessageId: "qa-message", skillVersionIds: ["qa-skill-version"] };
it("accepts a legal entity-owned thread plus exact confirmed returnRevision through real preparation", async () => {
  const f = fixture(), result = await f.provider.prepareIn(f.session, actor, selector, run);
  expect(f.access).toHaveBeenCalledOnce(); expect(f.stages.getRevision).toHaveBeenCalledWith(actor, 6, 9);
  expect(result.snapshot.selector).toMatchObject({ entityId: entity, returnRevision: 9 });
  expect(result.snapshot.modelReferenceBlock).toContain("合成旧问题");
  expect(result.snapshot.modelReferenceBlock).toContain("not-verified");
});
it("rejects wrong entity thread, cross-project and entity selector on ordinary Chat before tenant access", async () => {
  for (const [who, requested] of [
    [{ ...actor, threadId: aidtEntityThreadId(base, 2, "sibling", "stage") }, selector],
    [actor, { ...selector, projectId: "another-project" }],
    [{ ...actor, threadId: "ordinary-thread" }, selector],
    [actor, { ...selector, entityId: undefined }],
  ] as const) {
    const f = fixture();
    await expect(f.provider.prepareIn(f.session, who, requested as AidtContextSelector, run)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_NOT_AVAILABLE" });
    expect(f.access).not.toHaveBeenCalled();
  }
});
it("retains exact-history, confirmation, project and target-stage refusal after the new legal combination", async () => {
  const changed = (key: string, value: string) => { const stage = row(); stage.content.draft.fields[key] = value; return stage; };
  for (const stage of [
    changed("reflectionConfirmed", ""), changed("returnStep", "5"), changed("returnReason", ""),
    { ...row(), projectId: "another-project" }, { ...row(), revision: 10 },
  ]) {
    const f = fixture(stage);
    await expect(f.provider.prepareIn(f.session, actor, selector, run)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_NOT_AVAILABLE" });
  }
});
it("a return reference cannot bypass the native predecessor gate", async () => {
  const f = fixture();
  f.stages.list.mockResolvedValue({ items: [{ stageId: 2, revision: 0, unlocked: false }] });
  await expect(f.provider.prepareIn(f.session, actor, selector, run)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_CONFLICT" });
  expect(f.stages.getRevision).not.toHaveBeenCalled();
});

function brainstormFixture(options: {
  roundHead?: number; hmwHead?: number; archived?: boolean; candidateArchived?: boolean; legacy?: boolean; confirmed?: boolean;
} = {}) {
  const sessionId = "brainstorm-current", candidateId = "brainstorm-current-seed";
  const source = { id: "hmw", revision: 4, text: "如何比较食品？" };
  const method = options.legacy ? "reverse" : AIDT_GUIDED_BRAINSTORM_METHOD;
  const session = AidtBrainstorm.parse({
    id: sessionId, source, method, count: 8, candidates: [candidateId],
    ...(options.archived && { archived: true }),
    ...(!options.legacy && { guided: { phase: "sharing", variants: [] } }),
  });
  const brainstorm: SharedStageValue = {
    ...row(), stageId: 4, revision: 7, sourceStageRevisions: [{ stageId: 3, revision: 4 }],
    content: { schemaVersion: 1, draft: { selectedIdeaId: "",
      ideas: [{ id: candidateId, title: "纸卡", description: "比较配料" }],
      fields: { ["ideaBrainstorm:" + sessionId]: JSON.stringify(session),
        ...(options.candidateArchived && { ideaArchivedIds: JSON.stringify([candidateId]) }) },
    } },
  };
  const hmw: SharedStageValue = { ...row(), stageId: 3, revision: 4, content: { schemaVersion: 1, draft: {
    fields: { "definitionHmw:hmw": JSON.stringify({ id: source.id, text: source.text, archived: false, confirmed: options.confirmed ?? true }) },
    ideas: [], selectedIdeaId: "",
  } } };
  const f = fixture(brainstorm, 4);
  f.stages.list.mockResolvedValue({ items: [
    { stageId: 3, revision: options.hmwHead ?? hmw.revision, unlocked: true },
    { stageId: 4, revision: options.roundHead ?? brainstorm.revision, unlocked: true },
  ] });
  f.stages.getRevision.mockImplementation(async (_actor, step, revision) => {
    if (step === 3 && revision === hmw.revision) return { stage: hmw };
    if (step === 4 && revision === brainstorm.revision) return { stage: brainstorm };
    throw new Error("Unexpected stage reference");
  });
  const prepare = (entityId = sessionId, pinned = true) => f.provider.prepareIn(f.session, {
    ...base, threadId: aidtEntityThreadId(base, 4, entityId, "stage"),
  }, { schemaVersion: 1, projectId: base.projectId, purpose: "stage", stageId: 4, entityId,
    stageRevisions: pinned ? [{ stageId: 4, revision: brainstorm.revision }] : [],
  }, run);
  return { prepare, candidateId };
}

it("admits guided brainstorming and its candidate with the current round and confirmed HMW", async () => {
  const f = brainstormFixture();
  for (const entityId of [undefined, f.candidateId]) {
    const result = await f.prepare(entityId);
    expect(result.snapshot.entityReferences).toEqual([{ stageId: 3, revision: 4, entityId: "hmw" }]);
  }
});

it("rejects fresh guided runs with a stale round, stale HMW, unconfirmed HMW, or missing pin", async () => {
  for (const f of [brainstormFixture({ roundHead: 8 }), brainstormFixture({ hmwHead: 5 }), brainstormFixture({ confirmed: false })]) {
    await expect(f.prepare()).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_CONFLICT" });
  }
  const f = brainstormFixture();
  await expect(f.prepare(undefined, false)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_CONFLICT" });
});

it("rejects archived guided rounds and their candidates while keeping legacy historical preparation", async () => {
  const f = brainstormFixture({ archived: true });
  for (const entityId of [undefined, f.candidateId]) {
    await expect(f.prepare(entityId)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_NOT_AVAILABLE" });
  }
  const candidateArchived = brainstormFixture({ candidateArchived: true });
  await expect(candidateArchived.prepare(candidateArchived.candidateId)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_NOT_AVAILABLE" });
  const legacy = brainstormFixture({ legacy: true, roundHead: 8, hmwHead: 5 });
  await expect(legacy.prepare()).resolves.toMatchObject({ snapshot: { selector: { stageRevisions: [{ stageId: 4, revision: 7 }] } } });
});

it("rejects a new native prototype Skill turn on an old stage or retired brainstorm", async () => {
  const designId = "prototype-current";
  const stage: SharedStageValue = { ...row(), stageId: 5, revision: 3,
    sourceStageRevisions: [{ stageId: 4, revision: 7 }], content: { schemaVersion: 1, draft: {
      fields: { ["prototypeEntity:" + designId]: JSON.stringify({ prototypeIdeaSource: '{"revision":7,"brainstormId":"old","ideaIds":["idea"]}' }) },
      ideas: [], selectedIdeaId: "",
    } } };
  const f = fixture(stage, 5);
  f.stages.list.mockResolvedValue({ items: [
    { stageId: 4, revision: 8, unlocked: true }, { stageId: 5, revision: 3, unlocked: true },
  ] });
  for (const revision of [undefined, 2, 3]) {
    await expect(f.provider.prepareIn(f.session, { ...base, threadId: aidtEntityThreadId(base, 5, designId, "stage") }, {
      schemaVersion: 1, projectId: base.projectId, purpose: "stage", stageId: 5, entityId: designId,
      stageRevisions: revision ? [{ stageId: 5, revision }] : [],
    }, run)).rejects.toMatchObject({ reasonCode: "AIDT_CONTEXT_CONFLICT" });
  }
  expect(f.stages.getRevision.mock.calls.map(([, step, revision]) => [step, revision])).toEqual([[5, 3]]);
});
