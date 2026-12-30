import { createHash } from "node:crypto";
import { PersistedResearchRuntimeSchema } from "../../src/application/research/guided-runtime-persistence";
import { describe, expect, it, vi } from "vitest";
import { research as C } from "@repo/contracts";
import { GuidedRuntimeService, initialRuntime } from "../../src/application/research/guided-runtime-service";
import { ResearchReportFileSource } from "../../src/application/research/research-report-file-source";
import { guard } from "../../src/application/security/permission-filter";
import { toOrgId } from "../../src/domain/org-id";
import type { GuidedRuntimeStore, ResearchRuntime } from "../../src/application/research/guided-runtime-ports";

function fixture() {
  const session = C.GuidedResearchSession.parse({ sessionId: "session", title: "Research", brief: { topic: "Grid", goal: "Entry", region: "EU", focus: "Policy", timeRange: "2026" }, stage: "brief", resumeStage: "brief", status: "active", progress: 0, sourceCount: 0, reportId: null, createdAt: "now", updatedAt: "now" });
  let state = initialRuntime(session);
  state.currentNode = "research"; state.availableNodes = ["brief", "directions", "outline", "research"];
  state.outline = [{ id: "o", title: "Policy", questions: ["Which policy?"], enabled: true, order: 0 }];
  const writes: ResearchRuntime[] = [];
  const store: GuidedRuntimeStore = { read: async () => state, claim: async () => { state.errorCode = null; state.busy = true; return { state, replay: false }; }, write: async (_a, _r, value) => { state = PersistedResearchRuntimeSchema.parse(structuredClone(value)); writes.push(structuredClone(value)); } };
  const actor = { orgId: toOrgId("org"), userId: "owner", sessionId: session.sessionId };
  return { session, actor, store, writes, state, latest: () => state };
}

describe("durable research orchestration", () => {
  it("closes interrupted primary and supplemental work on the last durable snapshot when finalization fails", async () => {
    const f = fixture();
    f.state.executionGoal = "report";
    f.state.tasks = [{ id: "pending", sectionId: "o", query: "Grid policy", status: "pending", attempts: 0, errorCode: null }];
    const saved = structuredClone(f.state);
    saved.busy = true;
    saved.leaseUntil = "2030-01-01T00:00:00Z";
    saved.tasks = [
      { ...saved.tasks[0]!, status: "running", searchAttempts: [{ query: "Grid policy", status: "running", errorCode: null }] },
      { id: "done", sectionId: "o", query: "Grid", status: "succeeded", attempts: 1, errorCode: null, searchAttempts: [
        { query: "Grid", status: "succeeded", errorCode: null }, { query: "Grid rules", status: "running", errorCode: null },
      ] },
    ];
    saved.sources = [{ id: "source", taskId: "done", title: "Grid", url: "https://example.org/", decision: "accepted", content: "Evidence", retrievedAt: "now" }];
    saved.progress = { stage: "searching", completed: 1, total: 2, sourceCounts: { discovered: 12, read: 7, screened: 4, reading: 2, screening: 1 } };
    const write = f.store.write;
    let failed = false;
    f.store.read = async () => failed ? structuredClone(saved) : f.state;
    f.store.write = async (actor, requestId, next, done) => {
      if (!failed) { failed = true; throw new Error("progress write failed"); }
      if (!done || next.busy || next.errorCode !== "RESEARCH_EXECUTION_INTERRUPTED") throw new Error("terminal write failed");
      return write(actor, requestId, next, done);
    };
    const search = vi.fn();
    const service = new GuidedRuntimeService(f.store, { complete: vi.fn() }, { search }, { provider: "test", id: "test" });
    await expect(service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "retry", requestId: "resume", expectedVersion: 0 }))
      .rejects.toThrow("terminal write failed");
    expect(search).not.toHaveBeenCalled();
    expect(f.writes).toHaveLength(1);
    expect(f.latest()).toMatchObject({ busy: false, leaseUntil: null, errorCode: "RESEARCH_EXECUTION_INTERRUPTED",
      progress: { sourceCounts: { discovered: 12, read: 7, screened: 4, reading: 0, screening: 0 } },
      tasks: [
        { status: "failed", errorCode: "RESEARCH_EXECUTION_INTERRUPTED", searchAttempts: [{ status: "failed", errorCode: "RESEARCH_EXECUTION_INTERRUPTED" }] },
        { status: "succeeded", errorCode: null, searchAttempts: [{ status: "succeeded" }, { status: "failed", errorCode: "RESEARCH_EXECUTION_INTERRUPTED" }] },
      ] });
    expect(f.latest().sources).toEqual(saved.sources);
  });
  it("includes the stable workspace version and timestamps in the Markdown rendered for PDF and DOCX", async () => {
    const f = fixture();
    f.state.currentNode = "report";
    f.state.availableNodes.push("report");
    f.state.completed = true;
    f.state.report = { title: "Report", summary: "Summary", sections: [{ sectionId: "o", body: "Results", sourceIds: [] }] };
    f.state.reportTimeline = [{ id: "validation", stage: "validation", attempts: 1, status: "completed", finishedAt: "2026-01-01T00:00:00Z" }];
    f.state.reportEditedAt = "2026-01-02T12:20:00Z";
    const runtime = new GuidedRuntimeService(f.store, { complete: vi.fn() }, { search: vi.fn() }, { provider: "test", id: "test" });
    const source = new ResearchReportFileSource({
      sessions: { findVisible: async () => ({ item: guard({ kind: "research", id: f.actor.sessionId }, f.session), ownerUserId: f.actor.userId, isExplicitCollaborator: false }) },
      runtime, decisions: { next: () => "research-read" },
    });
    const output = await source.read(f.actor, f.actor.sessionId);
    expect(output.markdown).toContain(`Workspace v${f.state.version} · Generated 2026-01-01 00:00 UTC · Edited 2026-01-02 12:20 UTC`);
    expect(output.reportHash).toBe(createHash("sha256").update(output.markdown).digest("hex"));
  });

  it("persists an edit timestamp only for report changes and clears it when restarting", async () => {
    const f = fixture();
    f.state.currentNode = "report";
    f.state.availableNodes.push("report");
    f.state.completed = true;
    f.state.report = { title: "Report", summary: "Summary", sections: [{ sectionId: "o", body: "Results", sourceIds: [] }] };
    const model = { complete: vi.fn().mockResolvedValue({ text: JSON.stringify({ assistantMessage: "Explanation" }) }) };
    const service = new GuidedRuntimeService(f.store, model, { search: vi.fn() }, { provider: "test", id: "test" });
    const command = { sessionId: f.actor.sessionId, expectedVersion: f.state.version, node: "report" as const };
    const unchanged = await service.execute(f.actor, f.session, { ...command, action: "message", requestId: "ask", message: "Why?" });
    expect(unchanged.errorCode).toBeNull();
    expect(unchanged.reportEditedAt).toBeUndefined();
    const draft = { node: "report" as const, value: { ...f.state.report, summary: "Revised summary" } };
    const saved = await service.execute(f.actor, f.session, { ...command, action: "save", requestId: "edit", draft });
    expect(saved.errorCode).toBeNull();
    expect(saved.reportEditedAt).toEqual(expect.any(String));
    expect(f.latest().reportEditedAt).toBe(saved.reportEditedAt);
    const replay = await service.execute(f.actor, f.session, { ...command, action: "save", requestId: "save", draft });
    expect(replay.reportEditedAt).toBe(saved.reportEditedAt);
    const restarted = await service.execute(f.actor, f.session, {
      ...command, action: "save", node: "brief", requestId: "restart", draft: { node: "brief", value: f.session.brief },
    });
    expect(restarted.report).toBeNull();
    expect(restarted.reportEditedAt).toBeUndefined();
  });

  it("supplements chapter evidence with scoped queries until three readable sources exist", async () => {
    const f = fixture();
    f.state.tasks = [{ id: "t", sectionId: "o", query: "Grid EU policy", status: "pending", attempts: 0, errorCode: null }];
    const search = vi.fn(async (query: string) => [{ title: "Grid policy", url: `https://example.org/${query.includes("Which policy?") ? "third" : query.includes("primary source") ? "second" : "first"}`, content: "Grid EU policy requires permits." }]);
    const read = vi.fn(async () => ({ text: "Grid EU policy requires permits.", contentKind: "text" as const, truncated: false }));
    const model = { complete: vi.fn(async (input: { user: string }) => {
      const context = JSON.parse(input.user);
      return { text: JSON.stringify({ evaluations: context.chunks.map((chunk: { sourceId: string; chunkId: string; quoteOptions: {text: string; quoteRef: string}[] }) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false,
        matches: [{ questionId: context.questions[0].id, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Policy evidence", relevance: "direct" }] })) }) };
    }) };
    const service = new GuidedRuntimeService(f.store, model, { search, read }, { provider: "test", id: "test" });
    const result = await service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "start", requestId: "scoped-coverage", expectedVersion: 0 });
    expect(result.errorCode).toBeNull();
    expect(result.sources.filter((source) => source.decision === "accepted" && source.document)).toHaveLength(3);
    expect(search.mock.calls.slice(1).every(([query]) => query.includes("Grid") && query.includes("EU"))).toBe(true);
    expect(search.mock.calls.some(([query]) => query.includes("Which policy?"))).toBe(true);
  });

  it("does not search when accepted existing originals answer the confirmed questions", async () => {
    const f = fixture();
    f.state.tasks = [{ id: "t", sectionId: "o", query: "Grid EU policy", status: "pending", attempts: 0, errorCode: null }];
    const text = "Grid permits are required for commissioning.";
    const url = "https://example.org/policy";
    f.state.sources = [{ id: "source", taskId: "t", title: "Grid policy", url, content: text, retrievedAt: "2026-01-01", decision: "accepted", addedByUser: true,
      document: { url, retrievedAt: "2026-01-01", text, contentHash: createHash("sha256").update(text).digest("hex"), contentKind: "text", truncated: false } }];
    const search = vi.fn(async () => []);
    const read = vi.fn(async () => ({ text, contentKind: "text" as const, truncated: false }));
    const model = { complete: vi.fn(async ({ user }: { user: string }) => {
      expect(JSON.parse(user).evidence).toEqual([{ title: "Grid policy", site: "example.org", excerpt: text }]);
      return { text: '{"queries":[]}' };
    }) };
    const service = new GuidedRuntimeService(f.store, model, { search, read }, { provider: "test", id: "test" });
    const result = await service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "start", requestId: "existing-evidence", expectedVersion: 0 });
    expect(result.errorCode).toBeNull();
    expect(result.tasks[0]?.status).toBe("succeeded");
    expect(search).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(model.complete).toHaveBeenCalledTimes(1);
  });

  it.each([{ queries: [] }, { queries: ["Grid EU grid permit exceptions"] }])("uses accepted original text to decide follow-up searches ($queries)", async ({ queries }) => {
    const f = fixture();
    f.state.tasks = [{ id: "t", sectionId: "o", query: "Grid EU policy", status: "pending", attempts: 0, errorCode: null }];
    const original = "Grid permits are required for commissioning.";
    const search = vi.fn(async (query: string) => [{ title: "Grid policy", url: `https://example.org/${encodeURIComponent(query)}`, content: "Search snippet" }]);
    const read = vi.fn(async () => ({ text: original, contentKind: "text" as const, truncated: false }));
    const decisions: unknown[] = [];
    const model = { complete: vi.fn(async (input: { user: string }) => {
      const context = JSON.parse(input.user);
      if (context.evidence) {
        decisions.push(context.evidence);
        return { text: JSON.stringify({ queries: decisions.length === 1 ? queries : [] }) };
      }
      return { text: JSON.stringify({ evaluations: context.chunks.map((chunk: { sourceId: string; chunkId: string; quoteOptions: { quoteRef: string }[] }) => ({
        sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false,
        matches: [{ questionId: context.questions[0].id, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Policy evidence", relevance: "direct" }],
      })) }) };
    }) };
    const service = new GuidedRuntimeService(f.store, model, { search, read }, { provider: "test", id: "test" });
    const result = await service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "start", requestId: "evidence-decision", expectedVersion: 0 });
    expect(result.errorCode).toBeNull();
    expect(decisions[0]).toEqual([{ title: "Grid policy", site: "example.org", excerpt: original }]);
    expect(decisions).toHaveLength(1 + queries.length);
    if (queries.length) expect(decisions[1]).toHaveLength(2);
    expect(search.mock.calls.map(([query]) => query)).toEqual(["Grid EU policy", ...queries]);
    expect(read).toHaveBeenCalledTimes(1 + queries.length);
    expect(f.writes.some(snapshot => snapshot.sources.some(source => source.verifiedExcerpt === original))).toBe(true);
  });

  it.each(["task", "question"])("keeps long %s supplemental queries valid through strict persistence", async (field) => {
    const f = fixture();
    f.state.brief.topic = "题".repeat(200); f.state.brief.region = "区".repeat(200);
    f.state.tasks = [{ id: "t", sectionId: "o", query: field === "task" ? "查".repeat(1000) : "Grid policy", status: "pending", attempts: 0, errorCode: null }];
    if (field === "question") f.state.outline[0]!.questions = ["问".repeat(1000)];
    const search = vi.fn(async (_query: string) => [{ title: "Policy", url: "https://example.org/policy", content: "Grid policy requires permits." }]);
    const model = { complete: vi.fn(async (input: { user: string }) => {
      const context = JSON.parse(input.user);
      return { text: JSON.stringify({ evaluations: context.chunks.map((chunk: { sourceId: string; chunkId: string; quoteOptions: { text: string; quoteRef: string }[] }) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false, matches: [{ questionId: context.questions[0].id, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Policy evidence", relevance: "direct" }] })) }) };
    }) };
    const service = new GuidedRuntimeService(f.store, model, { search, read: async () => ({ text: "Grid policy requires permits.", contentKind: "text", truncated: false }) }, { provider: "test", id: "test" });
    const result = await service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "retry", requestId: "long-query", expectedVersion: 0 });
    expect(result.busy).toBe(false);
    expect(result.errorCode).toBeNull();
    expect(search.mock.calls.length).toBeGreaterThan(1);
    expect(search.mock.calls.every((args) => (args[0] as string).length <= 1000)).toBe(true);
    expect(result.tasks[0]!.query).toBe(f.state.tasks[0]!.query);
    expect(() => C.GuidedResearchRuntime.parse(result)).not.toThrow();
  });

  it("loads authorized internal artifacts into the evidence pipeline", async () => {
    const f = fixture();
    f.state.sourcePolicy = { mode: "open", domains: [], internalSourceIds: ["artifact-1"], revision: 1 };
    f.state.tasks = [{ id: "task-1", sectionId: "o", query: "internal policy", status: "pending", attempts: 0, errorCode: null }];
    const search = vi.fn(async () => []);
    const model = { complete: vi.fn(async (input: { user: string }) => {
      const context = JSON.parse(input.user);
      return { text: JSON.stringify({ evaluations: context.chunks.map((chunk: { sourceId: string; chunkId: string; quoteOptions: {text: string; quoteRef: string}[] }) => ({
        sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false,
        matches: [{ questionId: context.questions[0].id, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Internal policy evidence", relevance: "direct" }],
      })) }) };
    }) };
    const access = {
      authorizedSourceIds: vi.fn(async () => ["artifact-1"]),
      loadAuthorizedSources: vi.fn(async () => [{ id: "artifact-1", title: "Internal policy", content: "Approved internal evidence", retrievedAt: "2026-09-24T00:00:00Z", contentHash: "a".repeat(64) }]),
    };
    const service = new GuidedRuntimeService(f.store, model, { search }, { provider: "test", id: "test" }, model, access);
    const result = await service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "start", requestId: "start-internal", expectedVersion: 0 });
    expect(search).not.toHaveBeenCalled();
    expect(result.tasks[0]).toMatchObject({ status: "succeeded", errorCode: null });
    expect(result.sources[0]).toMatchObject({ id: "internal:artifact-1", decision: "accepted", document: { text: "Approved internal evidence" } });
  });

  it("bounds searches, preserves completed results and excluded sources, and retries only failures", async () => {
    const f = fixture();
    f.state.tasks = Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, sectionId: "o", query: `q${i}`, status: "pending" as const, attempts: 0, errorCode: null }));
    f.state.sources = [{ id: "excluded", taskId: "older", title: "Excluded", url: "https://example.org/shared", content: "User excluded this source", retrievedAt: "now", decision: "excluded" }];
    let active = 0; let maxActive = 0; let fail = true;
    const search = vi.fn(async (query: string) => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2)); active--;
      if (query === "q2" && fail) throw new Error("Provider unavailable");
      return [{ title: query, url: "https://example.org/shared", content: "Evidence" }, { title: query, url: `https://example.org/${query}`, content: "Evidence" }];
    });
    const model = { complete: vi.fn(async (input: { user: string }) => {
      const context = JSON.parse(input.user);
      expect(context.researchStage).toBe("source_relevance");
      return { text: JSON.stringify({ evaluations: context.chunks.map((chunk: { sourceId: string; chunkId: string; quoteOptions: {text: string; quoteRef: string}[] }) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false,
        matches: [{ questionId: context.questions[0].id, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Controlled policy evidence", relevance: "direct" }] })) }) };
    }) };
    const service = new GuidedRuntimeService(f.store, model, { search }, { provider: "test", id: "test" });
    const execute = (action: "start" | "retry") => service.execute(f.actor, f.session, { sessionId: "session", node: "research", action, requestId: action, expectedVersion: f.latest().version });
    const first = await execute("start");
    // Two primary lanes leave the third slot available for recoverable failures.
    // This provider failure is not recoverable, so only primary lanes are used.
    expect(maxActive).toBe(2);
    expect(first.tasks.filter((t) => t.status === "succeeded")).toHaveLength(6);
    expect(first.errorCode).toBe("RESEARCH_SEARCH_PARTIAL_FAILURE");
    expect(first.sources.find((s) => s.id === "excluded")).toMatchObject({ decision: "excluded", taskId: "older" });
    expect(first.sources.find((s) => s.id === "excluded")?.taskIds).toBeUndefined();
    expect(f.writes.some((s) => s.progress?.stage === "searching" && s.tasks.filter((t) => t.status === "running").length === 2)).toBe(true);
    fail = false;
    const second = await execute("retry");
    expect(search).toHaveBeenCalledTimes(8);
    expect(model.complete).toHaveBeenCalledTimes(7);
    expect(second.tasks.map((t) => t.attempts)).toEqual([1, 1, 2, 1, 1, 1, 1]);
    expect(second.sources.find((s) => s.id === "excluded")?.taskIds).toBeUndefined();
    expect(second.progress).toBeNull();
  });

  it("persists a structured plan and rejects a plan that omits the confirmed outline", async () => {
    const f = fixture();
    const plan = { overview: "Compare official policy", optimizedQuestion: "Which grid policy supports entry?", tasks: [{ sectionId: "o", title: "Policy verification", objective: "Compare official constraints", deliverables: ["Dated policy evidence"], query: "official grid policy" }] };
    const model = { complete: vi.fn(async () => ({ text: JSON.stringify(plan) })) };
    const service = new GuidedRuntimeService(f.store, model, { search: vi.fn() }, { provider: "test", id: "test" });
    const generate = () => service.execute(f.actor, f.session, { sessionId: "session", node: "research", action: "generate", requestId: "plan", expectedVersion: f.latest().version });
    const result = await generate();
    expect(result.researchPlan).toEqual({ overview: plan.overview, optimizedQuestion: plan.optimizedQuestion });
    expect(result.tasks[0]).toMatchObject(plan.tasks[0]!);
    expect(f.writes.some((s) => s.progress?.stage === "planning")).toBe(true);
    plan.tasks[0]!.sectionId = "unknown";
    const rejected = await generate();
    expect(rejected.errorCode).toBe("RESEARCH_NODE_STATE_INVALID");
    expect(rejected.tasks[0]?.sectionId).toBe("o");
    expect(rejected.modelCalls.at(-1)?.status).toBe("failed");
  });
});

describe('explicit materials-only research', () => {
  it('persists materials policy and never invokes external search or reading', async () => {
    const f = fixture();
    const policy = { mode: 'materials', domains: [], internalSourceIds: [], revision: 1 } as const;
    expect(C.GuidedResearchSourcePolicy.safeParse(policy).success).toBe(true);
    f.state.sourcePolicy = C.GuidedResearchSourcePolicy.parse(policy);
    f.state.tasks = [{ id: 't', sectionId: 'o', query: 'must not search this', status: 'pending', attempts: 0, errorCode: null }];
    const search = vi.fn(async () => []), read = vi.fn();
    const service = new GuidedRuntimeService(f.store, { complete: vi.fn() }, { search, read }, { provider: 'test', id: 'test' });
    const result = await service.execute(f.actor, f.session, { sessionId: 'session', node: 'research', action: 'start', requestId: 'materials-only', expectedVersion: 0 });
    expect(search).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled();
    expect(result.sourcePolicy).toEqual(policy);
    expect(result.sources).toEqual([]);
    expect(result.errorCode).toBe("RESEARCH_SOURCES_REQUIRED");
    expect(PersistedResearchRuntimeSchema.parse(result).sourcePolicy).toEqual(policy);
  });
});
it('filters outside sources from materials-only evidence, retaining authorized internal material', async () => {
  const { sourceAllowedByPolicy } = await import('../../src/application/research/guided-source-policy');
  const policy = C.GuidedResearchSourcePolicy.parse({ mode: 'materials', domains: ['example.com'], internalSourceIds: ['allowed'], revision: 2 });
  expect(sourceAllowedByPolicy({ id: 'external', url: 'https://example.com/report' }, policy)).toBe(false);
  expect(sourceAllowedByPolicy({ id: 'internal:allowed', url: 'https://example.com/report' }, policy)).toBe(false);
  expect(sourceAllowedByPolicy({ id: 'internal:allowed', url: 'https://internal.workspacex.local/artifacts/allowed' }, policy)).toBe(true);
  expect(sourceAllowedByPolicy({ id: 'internal:denied', url: 'https://internal.workspacex.local/artifacts/denied' }, policy)).toBe(false);
});
it('durably applies explicit materials mode before any research command', async () => {
 const f = fixture();
 const service = new GuidedRuntimeService(f.store, { complete: vi.fn() }, { search: vi.fn() }, { provider: 'test', id: 'test' });
 const policy = C.GuidedResearchSourcePolicy.parse({ mode: 'materials', domains: [], internalSourceIds: [], revision: 1 });
 const result = await service.execute(f.actor, f.session, { sessionId: 'session', node: 'brief', action: 'refine_source_policy', requestId: 'set-policy', expectedVersion: 0, expectedRevision: 0, idempotencyKey: 'set-policy', sourcePolicy: policy });
 expect(result.errorCode).toBeNull(); expect(result.sourcePolicy).toEqual(policy);
 expect(f.writes.at(-1)?.sourcePolicy).toEqual(policy);
});
it('rejects manual external URL before search in materials mode', async () => {
 const f = fixture(); f.state.sourcePolicy = { mode: 'materials', domains: [], internalSourceIds: [], revision: 1 };
 const search = vi.fn();
 const service = new GuidedRuntimeService(f.store, { complete: vi.fn() }, { search }, { provider: 'test', id: 'test' });
 const result = await service.execute(f.actor, f.session, { sessionId: 'session', node: 'research', action: 'add_source', requestId: 'external-url', expectedVersion: 0, sourceUrl: 'https://example.com/unwanted' });
 expect(search).not.toHaveBeenCalled(); expect(result.errorCode).toBe('RESEARCH_SOURCE_POLICY_INVALID');
});

it.each(['generate_report', 'retry'] as const)('keeps mixed materials coverage eligible for independent report gates on %s', async action => {
  const f = fixture();
  f.state.currentNode = 'outline'; f.state.executionGoal = 'report';
  f.state.generatedNodes = ['brief','directions','outline'];
  f.state.outline.push({id:'uncovered',title:'Costs',questions:['What future costs?'],enabled:true,order:1});
  f.state.sourcePolicy = {mode:'materials',domains:[],internalSourceIds:['artifact-1'],revision:1};
  f.state.tasks = [
    {id:'covered-task',sectionId:'o',query:'Policy',status:'pending',attempts:0,errorCode:null},
    {id:'missing-task',sectionId:'uncovered',query:'Costs',status:'pending',attempts:0,errorCode:null},
  ];
  const {createHash}=await import('node:crypto');
  const text='The approved internal policy requires permits.';
  const url='https://internal.workspacex.local/artifacts/artifact-1';
  const contentHash=createHash('sha256').update(text).digest('hex');
  f.state.sources=[{id:'internal:artifact-1',taskId:'covered-task',taskIds:['covered-task'],title:'Internal policy',url,content:text,retrievedAt:'2026-11-07',decision:'accepted',document:{url,text,retrievedAt:'2026-11-07',contentHash,contentKind:'text',truncated:false}}];
  const search=vi.fn(async()=>[]),read=vi.fn();
  const reportInputs:string[]=[];
  const model={complete:vi.fn(async(input:{user:string})=>{
    const context=JSON.parse(input.user);
    if(context.researchStage==='source_relevance') return {text:JSON.stringify({evaluations:context.chunks.map((chunk:{sourceId:string;chunkId:string;quoteOptions:{quoteRef:string}[]})=>({sourceId:chunk.sourceId,chunkId:chunk.chunkId,irrelevant:false,matches:[{questionId:context.questions[0].id,quoteRef:chunk.quoteOptions[0]!.quoteRef,insight:'Permit evidence only',relevance:'direct'}]}))})};
    reportInputs.push(input.user);
    // Deliberately invalid report output: partial search is admission, never publication.
    return {text:'{}'};
  })};
  const access={authorizedSourceIds:vi.fn(async()=>['artifact-1']),loadAuthorizedSources:vi.fn(async()=>[{id:'artifact-1',title:'Internal policy',content:text,retrievedAt:'2026-11-07',contentHash}])};
  const service=new GuidedRuntimeService(f.store,model,{search,read},{provider:'test',id:'test'},model,access);
  const result=await service.execute(f.actor,f.session,{sessionId:'session',node:'outline',action,requestId:`partial-${action}`,expectedVersion:0});
  expect(result.tasks.map(task=>task.status)).toEqual(['succeeded','failed']);
  expect(result.tasks[1]!.errorCode).toBe('RESEARCH_SEARCH_NO_RELEVANT_SOURCES');
  expect(result.reportPartial).toBe(true);
  expect(result.currentNode).toBe('report');
  expect(reportInputs.length).toBeGreaterThan(0);
  expect(result.errorCode).not.toBe('RESEARCH_TASKS_INCOMPLETE');
  expect(result.errorCode).not.toBeNull();expect(result.completed).toBe(false);expect(result.report).toBeNull();
  expect(result.sources.map(source=>source.id)).toEqual(['internal:artifact-1']);
  expect(search).not.toHaveBeenCalled();expect(read).not.toHaveBeenCalled();
  expect(f.writes.some(state=>state.reportPartial===true&&state.currentNode==='report')).toBe(true);
});

it.each(["directions", "outline"] as const)("guides broad %s generation without imposing a quota on narrow briefs", async node => {
  const f = fixture();
  f.state.currentNode = node;
  const { guidedResearchReply } = await import("../../scripts/loopback-guided-research");
  const complete = vi.fn(async ({ system, user }: { system: string; user: string }) => ({ text: guidedResearchReply(system, user)! }));
  const service = new GuidedRuntimeService(f.store, { complete }, { search: vi.fn() }, { provider: "test", id: "test" });
  const result = await service.execute(f.actor, f.session, { sessionId: "session", node, action: "generate", requestId: "plan-scope", expectedVersion: 0 });
  expect(complete).toHaveBeenCalledTimes(1);
  const prompt = complete.mock.calls[0]![0].system;
  expect(prompt).toContain("6–8 distinct lines of inquiry");
  expect(prompt).toContain("Respect explicit counts");
  expect(prompt).toContain("Keep narrow topics short");
  expect(result.errorCode).toBeNull();
});
