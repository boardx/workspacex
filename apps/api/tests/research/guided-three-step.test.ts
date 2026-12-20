import { PersistedResearchRuntimeSchema } from "../../src/application/research/guided-runtime-persistence";
import { describe, expect, it, vi } from "vitest";
import { research as C } from "@repo/contracts";
import { createHash } from "node:crypto";
import { GuidedRuntimeService, initialRuntime } from "../../src/application/research/guided-runtime-service";
import { ResearchRuntimeError, type GuidedRuntimeStore, type ResearchRuntime, type RuntimeCommand } from "../../src/application/research/guided-runtime-ports";
import { parseGeneratedOutlineJson } from "../../src/application/research/guided-outline-json";
import { reportQuestions } from "../../src/application/research/guided-report-evidence";
import { tasksFromConfirmedQuestions } from "../../src/application/research/guided-task-pipeline";
import { guidedResearchReply } from "../../scripts/loopback-guided-research";
import { toOrgId } from "../../src/domain/org-id";

function fixture() {
  const session = C.GuidedResearchSession.parse({ sessionId: "three-step", title: "Research", brief: { topic: "Grid policy", goal: "Compare entry requirements", region: "EU", focus: "Evidence", timeRange: "2026" }, stage: "brief", resumeStage: "brief", status: "active", progress: 0, sourceCount: 0, reportId: null, createdAt: "now", updatedAt: "now" });
  let state = initialRuntime(session);
  const writes: ResearchRuntime[] = [];
  const requests = new Map<string, string>();
  const claim = vi.fn(async (_actor, command: RuntimeCommand, hash: string) => {
    if (requests.has(command.requestId)) {
      if (requests.get(command.requestId) !== hash) throw new ResearchRuntimeError("RESEARCH_GRAPH_VERSION_CONFLICT");
      return { state: structuredClone(state), replay: true };
    }
    requests.set(command.requestId, hash); state.version++; state.busy = true; state.errorCode = null;
    return { state: structuredClone(state), replay: false };
  });
  const write = vi.fn(async (_actor, _request, next: ResearchRuntime) => { state = PersistedResearchRuntimeSchema.parse(structuredClone(next)); writes.push(structuredClone(state)); });
  const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim, write };
  const model = { complete: vi.fn(async (input: { system: string; user: string }) => ({ text: guidedResearchReply(input.system, input.user)! })) };
  const search = vi.fn(async (query: string) => [{ title: "Official policy", url: `https://example.org/${createHash("sha256").update(query).digest("hex")}`, content: "Grid policy requires documented permits and local verification." }]);
  const read = vi.fn(async () => ({ text: "Grid policy requires documented permits and local verification.", contentKind: "text" as const, truncated: false }));
  const actor = { orgId: toOrgId("org"), userId: "owner", sessionId: session.sessionId };
  const service = new GuidedRuntimeService(store, model, { search, read }, { provider: "controlled", id: "mock" });
  const run = (action: string, node = "brief", extra: Record<string, unknown> = {}, requestId = `${action}-${state.version}`) => service.execute(actor, session,
    C.GuidedResearchRuntimeCommand.parse({ sessionId: session.sessionId, requestId, expectedVersion: state.version, node, action, ...extra }));
  return { run, model, search, read, writes, claim, write, service, session, actor, latest: () => state, set: (next: ResearchRuntime) => { state = next; } };
}

describe("three visible stages with durable composite execution", () => {
  it("prepares a named brief in one model call with only the original scope and source policy", async () => {
    const f = fixture(), brief = structuredClone(f.latest().brief);
    const sourcePolicy = C.GuidedResearchSourcePolicy.parse({ mode: "restrict", domains: ["example.org"], internalSourceIds: [], revision: 1 });
    f.set({ ...f.latest(), sourcePolicy });
    const result = await f.run("prepare_plan");
    expect(result.errorCode).toBeNull();
    expect(result.brief).toEqual(brief);
    expect(result.generatedNodes).toEqual(["brief", "directions", "outline"]);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
    const input = f.model.complete.mock.calls[0]![0];
    expect(input.system).toContain("Design the research directions and chapters together");
    expect(JSON.parse(input.user)).toEqual({ brief, sourcePolicy });
    expect(result.modelCalls).toMatchObject([{ node: "outline", status: "succeeded" }]);
    expect(result.outline.length).toBeGreaterThan(0);
    expect(result.directions).toHaveLength(result.outline.length);
    for (const [order, chapter] of result.outline.entries()) {
      expect(chapter).toMatchObject({ enabled: true, order });
      expect(result.directions[order]).toMatchObject({ enabled: true, order, title: chapter.title, description: chapter.objective, decisionQuestions: chapter.questions });
    }
    expect(f.search).not.toHaveBeenCalled();
  });
  it("accepts topic-only brief generation while retaining the complete original research scope", async () => {
    const f = fixture(); const complete = f.model.complete.getMockImplementation()!;
    const brief = { ...f.latest().brief, topic: C.DEFAULT_RESEARCH_NAME, goal: "完整需求".repeat(10000), focus: "原始重点", region: "中国", timeRange: "2026" };
    f.set({ ...f.latest(), brief });
    f.model.complete.mockImplementation(async input => input.system.includes("Generate the brief step")
      ? { text: JSON.stringify({ topic: "企业知识库" }) } : complete(input));
    const result = await f.run("prepare_plan");
    expect(result.errorCode).toBeNull();
    expect(result.brief).toEqual({ ...brief, topic: "企业知识库" });
    expect(result.brief.goal).toHaveLength(40000);
    const input = f.model.complete.mock.calls[0]![0];
    expect(input.system).toContain('Output exactly {"topic":string}');
    expect(JSON.parse(input.user)).toEqual({ brief, sourcePolicy: null });
    expect(f.model.complete).toHaveBeenCalledTimes(2);
    expect(f.writes.length).toBeLessThanOrEqual(6);
    expect(JSON.parse(f.model.complete.mock.calls[1]![0].user)).toEqual({ brief: result.brief, sourcePolicy: null });
  });
  it("keeps previous report, source and message bodies out of direction generation", async () => {
    const f = fixture();
    const old = f.latest();
    f.set({ ...old, currentNode: "directions", availableNodes: ["brief", "directions"],
      sources: [{ id: "s", taskId: "t", title: "Old source", url: "https://example.org/old", content: "UNRELATED_SOURCE_BODY", retrievedAt: "now", decision: "accepted" }],
      report: { title: "Old report", summary: "UNRELATED_REPORT_BODY", sections: [{ sectionId: "old", body: "UNRELATED_REPORT_BODY", sourceIds: [] }] },
      messages: [{ id: "m", node: "brief", role: "assistant", text: "UNRELATED_MESSAGE_BODY", createdAt: "now" }] });
    const result = await f.run("generate", "directions");
    expect(result.errorCode).toBeNull();
    const input = f.model.complete.mock.calls[0]![0];
    expect(JSON.parse(input.user)).toEqual({ brief: old.brief, sourcePolicy: null });
    expect(input.user).not.toContain("UNRELATED_");
    expect(result.directions.every(item => item.decisionQuestions?.length && item.evidenceNeeds?.length)).toBe(true);
  });
  it.each([{}, { topic: "" }, { topic: C.DEFAULT_RESEARCH_NAME }, { topic: 7 }, { topic: "x".repeat(201) }, null])("rejects invalid topic-only metadata before downstream planning: %j", async value => {
    const f = fixture();
    f.set({ ...f.latest(), brief: { ...f.latest().brief, topic: C.DEFAULT_RESEARCH_NAME } });
    f.model.complete.mockResolvedValue({ text: JSON.stringify(value) });
    const result = await f.run("prepare_plan");
    expect(result.errorCode).toBe("RESEARCH_NODE_STATE_INVALID");
    expect(result.directions).toEqual([]); expect(result.outline).toEqual([]);
    expect(result.brief.topic).toBe(C.DEFAULT_RESEARCH_NAME);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
  });
  it("accepts only well-positioned composite commands without a partial-research escape hatch", () => {
    const base = { sessionId: "s", requestId: "r", expectedVersion: 0 };
    expect(C.GuidedResearchRuntimeCommand.safeParse({ ...base, node: "brief", action: "prepare_plan" }).success).toBe(true);
    expect(C.GuidedResearchRuntimeCommand.safeParse({ ...base, node: "outline", action: "generate_report" }).success).toBe(true);
    for (const command of [
      { node: "report", action: "prepare_plan" }, { node: "brief", action: "generate_report" },
      { node: "outline", action: "generate_report", allowPartialResearch: true },
      { node: "brief", action: "prepare_plan", message: "Unapproved instruction" },
      { node: "research", action: "generate_report", draft: { node: "research", value: [] } },
      { node: "outline", action: "generate_report", proposalId: "unapproved" },
    ]) expect(C.GuidedResearchRuntimeCommand.safeParse({ ...base, ...command }).success).toBe(false);
  });
  it("prepares brief, directions and outline in one claim, stops at editable plan and never searches on replay or refresh", async () => {
    const f = fixture(); const result = await f.run("prepare_plan", "brief", {}, "same-plan");
    expect(result.errorCode).toBeNull(); expect(result.currentNode).toBe("outline"); expect(result.executionGoal).toBe("plan");
    expect(result.generatedNodes).toEqual(["brief", "directions", "outline"]);
    expect(result.outline.length).toBeGreaterThan(0); expect(result.completed).toBe(false); expect(f.claim).toHaveBeenCalledTimes(1);
    expect(f.search).not.toHaveBeenCalled(); expect(f.model.complete).toHaveBeenCalledTimes(1);
    expect(f.writes[0]?.executionGoal).toBe("plan");
    const calls = f.model.complete.mock.calls.length;
    await f.run("prepare_plan", "brief", { expectedVersion: 0 }, "same-plan"); await f.service.get(f.actor, f.session); await f.run("retry", "outline");
    expect(f.model.complete).toHaveBeenCalledTimes(calls); expect(f.search).not.toHaveBeenCalled();
  });
  it("preserves quoted content and never completes incomplete outline data", () => {
    expect(parseGeneratedOutlineJson(`[{title:'文本 ,] 与 \"引号\"', questions:['问题'],},]`)).toEqual([{ title: '文本 ,] 与 "引号"', questions: ['问题'] }]);
    expect(() => parseGeneratedOutlineJson('[{"title":"unfinished')).toThrow(SyntaxError);
    expect(() => parseGeneratedOutlineJson('prefix [{"title":"valid"}] suffix')).toThrow(SyntaxError);
  });
  it("does not apply outline-array repair to discussion proposals", async () => {
    const f = fixture(); await f.run("prepare_plan"); f.model.complete.mockClear();
    f.model.complete.mockResolvedValue({ text: '{broken proposal' });
    const result = await f.run("message", "outline", { message: "调整大纲" });
    expect(result.errorCode).not.toBeNull(); expect(f.model.complete).toHaveBeenCalledTimes(1);
  });
  it("recovers outline trailing commas without another model call or changing values", async () => {
    const f = fixture(); const complete = f.model.complete.getMockImplementation()!;
    const expected = await fixture().run("prepare_plan");
    f.model.complete.mockImplementation(async input => {
      const value = await complete(input);
      return { text: value.text.slice(0, -1) + ',]' };
    });
    const result = await f.run("prepare_plan");
    expect(result.errorCode).toBeNull();
    expect(result.outline).toEqual(expected.outline);
    expect(result.directions).toEqual(expected.directions);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
  });
  it("rejects unparseable outline content without asking a model to invent missing fields", async () => {
    const f = fixture(); const complete = f.model.complete.getMockImplementation()!;
    f.model.complete.mockImplementation(async input => input.system.includes("Generate the outline step")
      ? { text: '[{"id":"chapter", broken JSON]' } : complete(input));
    const result = await f.run("prepare_plan");
    expect(result.errorCode).not.toBeNull(); expect(result.outline).toEqual([]);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
    expect(result.modelCalls).toMatchObject([{ node: "outline", status: "failed" }]);
  });
  it("rejects a truncated outline without a provider flag and keeps successful nodes", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(); const complete = f.model.complete.getMockImplementation()!;
      let finish!: (value: { text: string }) => void;
      f.model.complete.mockImplementation(async input => input.system.includes("Generate the outline step")
        ? new Promise(resolve => { finish = resolve; }) : complete(input));
      let result: ResearchRuntime | undefined;
      const pending = f.run("prepare_plan").then(value => { result = value; });
      await vi.advanceTimersByTimeAsync(30000);
      finish({ text: '[{"id":"chapter","title":"incomplete' }); await pending;
      expect(result?.errorCode).not.toBeNull(); expect(result?.outline).toEqual([]);
      expect(f.model.complete).toHaveBeenCalledTimes(1);
      expect(result?.generatedNodes).toEqual(["brief"]);
      expect(result?.directions).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it("does not repair truncated or semantically invalid outline responses", async () => {
    for (const text of ['[]', '[broken', 'cancelled', 'paused', 'interrupted']) {
      const f = fixture(); const complete = f.model.complete.getMockImplementation()!; let calls = 0;
      f.model.complete.mockImplementation(async input => {
        if (!input.system.includes("Generate the outline step")) return complete(input);
        calls++; return { text: ['cancelled', 'paused', 'interrupted'].includes(text) ? '[bad' : text, ...(text === '[broken' ? { truncated: true } : {}), ...(text === 'cancelled' ? { cancelled: true } : {}), ...(text === 'paused' ? { paused: true } : {}), ...(text === 'interrupted' ? { interrupted: { toolName: 'controlled', argsSummary: null } } : {}) };
      });
      const result = await f.run("prepare_plan");
      expect(result.errorCode).not.toBeNull(); expect(result.outline).toEqual([]); expect(calls).toBe(1);
    }
  });
  it("does not repair outline provider failures or accept repeatedly malformed output", async () => {
    for (const transport of [false, true]) {
      const f = fixture(); const complete = f.model.complete.getMockImplementation()!; let calls = 0;
      f.model.complete.mockImplementation(async input => {
        if (!input.system.includes("Generate the outline step")) return complete(input);
        calls++; if (transport) throw new Error("provider failure");
        return { text: '[not JSON]' };
      });
      const result = await f.run("prepare_plan");
      expect(result.errorCode).not.toBeNull(); expect(result.outline).toEqual([]);
      expect(calls).toBe(1); expect(result.busy).toBe(false);
    }
  });
  it.each(["hypotheses", "comparisonDimensions", "evidenceNeeds", "subsections"])("rejects the entire plan if the final chapter omits %s", async field => {
    const f = fixture(), brief = structuredClone(f.latest().brief);
    const complete = f.model.complete.getMockImplementation()!;
    f.model.complete.mockImplementationOnce(async input => {
      const chapters = JSON.parse((await complete(input)).text);
      delete chapters.at(-1)[field];
      return { text: JSON.stringify(chapters) };
    });
    const failed = await f.run("prepare_plan");
    expect(failed).toMatchObject({ brief, busy: false, currentNode: "directions", generatedNodes: ["brief"], errorCode: "RESEARCH_NODE_STATE_INVALID" });
    expect(failed.modelCalls).toMatchObject([{ node: "outline", status: "failed" }]);
    expect(f.writes.every(snapshot => !snapshot.directions.length && !snapshot.outline.length)).toBe(true);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
    expect(f.search).not.toHaveBeenCalled();
  });
  it("keeps the validated brief after plan generation fails and retries only the combined plan", async () => {
    const f = fixture();
    f.model.complete.mockRejectedValueOnce(new Error("controlled failure"));
    const failed = await f.run("prepare_plan");
    expect(failed.executionGoal).toBe("plan"); expect(failed.currentNode).toBe("directions"); expect(failed.errorCode).not.toBeNull();
    expect(failed.generatedNodes).toEqual(["brief"]); expect(failed.directions).toEqual([]); expect(failed.outline).toEqual([]);
    const result = await f.run("retry", "directions");
    expect(result.currentNode).toBe("outline"); expect(result.errorCode).toBeNull();
    expect(result.generatedNodes).toEqual(["brief", "directions", "outline"]);
    expect(result.modelCalls).toMatchObject([{ node: "outline", status: "failed" }, { node: "outline", status: "succeeded" }]);
    expect(f.model.complete).toHaveBeenCalledTimes(2); expect(f.search).not.toHaveBeenCalled();
  });
  it("keeps a reviewed direction draft and generates only the missing outline", async () => {
    const f = fixture();
    f.set({ ...f.latest(), currentNode: "directions", availableNodes: ["brief", "directions"], generatedNodes: ["brief"] });
    const selected = { id: "user", title: "用户明确选择的方向", description: "分析中小企业的权限隔离需求", enabled: true, order: 0 };
    const value = [selected, { ...selected, id: "excluded", enabled: false, order: 1 }];
    const result = await f.run("prepare_plan", "directions", { draft: { node: "directions", value } });
    expect(result.errorCode).toBeNull();
    expect(result.directions).toEqual(value);
    expect(f.model.complete).toHaveBeenCalledOnce();
    expect(JSON.parse(f.model.complete.mock.calls[0]![0].user).directions).toEqual([selected]);
  });
  it("resumes a legacy checkpoint by generating only the outline from enabled saved directions", async () => {
    const f = fixture();
    const saved = { id: "legacy", title: "Legacy scope", description: "Use the reviewed scope", enabled: true, order: 0 };
    const directions = [saved, { ...saved, id: "disabled", enabled: false, order: 1 }];
    f.set({ ...f.latest(), executionGoal: "plan", currentNode: "outline", availableNodes: ["brief", "directions", "outline"],
      generatedNodes: ["brief", "directions"], directions, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE" });
    const result = await f.run("retry", "outline");
    expect(result.errorCode).toBeNull();
    expect(result.generatedNodes).toEqual(["brief", "directions", "outline"]);
    expect(result.directions).toEqual(directions);
    expect(result.outline.length).toBeGreaterThan(0);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
    const input = f.model.complete.mock.calls[0]![0];
    expect(input.system).not.toContain("Design the research directions and chapters together");
    expect(JSON.parse(input.user)).toEqual({ brief: result.brief, sourcePolicy: null, directions: [saved] });
    expect(f.search).not.toHaveBeenCalled();
  });
  it("runs confirmed plan through source preparation and existing report completion with one claim", async () => {
    const f = fixture(); await f.run("prepare_plan"); f.claim.mockClear();
    const published = vi.fn(async (version: number) => {
      expect(f.latest()).toMatchObject({ version, completed: true, busy: false });
    });
    const result = await f.service.execute(f.actor, f.session, {
      action: "generate_report", node: "outline", sessionId: f.session.sessionId,
      expectedVersion: f.latest().version, requestId: "publish-for-pdf",
    }, undefined, undefined, published);
    expect(published).toHaveBeenCalledTimes(1);
    expect(published).toHaveBeenCalledWith(result.version);
    expect(f.claim).toHaveBeenCalledTimes(1); expect(result.executionGoal).toBe("report");
    expect(result.errorCode).toBeNull(); expect(result.currentNode).toBe("report"); expect(result.report).not.toBeNull(); expect(result.completed).toBe(true);
    expect(result.sources.some(source => source.document)).toBe(true);
    expect(result.reportTimeline?.every(step => step.status === "completed")).toBe(true);
    const searchCalls = f.search.mock.calls.length, modelCalls = f.model.complete.mock.calls.length;
    await f.service.get(f.actor, f.session); await f.run("retry", "report");
    expect(f.search).toHaveBeenCalledTimes(searchCalls); expect(f.model.complete).toHaveBeenCalledTimes(modelCalls);
  });
  it("does not advance to report when all searches fail and retains the goal for an explicit retry", async () => {
    const f = fixture(); await f.run("prepare_plan"); f.search.mockRejectedValue(new Error("unavailable"));
    const result = await f.run("generate_report", "outline");
    expect(result.errorCode).not.toBeNull(); expect(result.currentNode).toBe("research"); expect(result.executionGoal).toBe("report");
    expect(result.report).toBeNull(); expect(result.completed).toBe(false);
    expect(f.model.complete.mock.calls.some(([input]) => JSON.parse(input.user).reportStage)).toBe(false);
  });
  it("clears execution intent on a manually saved plan so a retry cannot silently run its old report chain", async () => {
    const f = fixture(); await f.run("prepare_plan");
    const result = await f.run("save", "outline", { draft: { node: "outline", value: f.latest().outline } });
    expect(result.executionGoal).toBeUndefined(); expect(f.search).not.toHaveBeenCalled();
  });
  it("keeps a paused report goal without issuing searches or models", async () => {
    const f = fixture(); await f.run("prepare_plan"); f.set({ ...f.latest(), controlStatus: "paused" });
    const calls = f.model.complete.mock.calls.length;
    const result = await f.run("generate_report", "outline");
    expect(result.errorCode).toBeNull(); expect(result.controlStatus).toBe("paused"); expect(result.executionGoal).toBe("report"); expect(result.completed).toBe(false); expect(f.search).not.toHaveBeenCalled();
    expect(f.model.complete).toHaveBeenCalledTimes(calls);
  });
  it.each(["Chinese", "English"] as const)("automatically delivers a formal %s report with honest search limitations", async language => {
    const f = fixture(); await f.run("prepare_plan");
    f.set({ ...f.latest(), brief: { ...f.latest().brief, topic: language === "Chinese" ? "并网政策研究" : "Grid policy", goal: "Compare entry requirements", focus: "Evidence" } });
    const search = f.search.getMockImplementation()!; let failed = false;
    f.search.mockImplementation(async query => { if (!failed) { failed = true; throw new Error("one task unavailable"); } return search(query); });
    const partial = await f.run("generate_report", "outline");
    expect(partial.errorCode).toBeNull(); expect(partial.currentNode).toBe("report"); expect(partial.completed).toBe(true);
    expect(partial.report).toBeTruthy(); expect(partial.reportPartial).toBe(true); expect(partial.reportDraft).toBeNull();
    expect(partial.tasks.some(task => task.status === "failed")).toBe(true);
    expect(partial.report?.introduction).toContain(language === "Chinese" ? "检索范围与局限" : "Search limitation:");
    expect(partial.report?.introduction).not.toContain(language === "Chinese" ? "不是正式完成报告" : "not a completed report");
    expect(partial.report?.introduction).not.toContain(language === "Chinese" ? "Search limitation:" : "检索范围与局限");
    const readback = await f.service.get(f.actor, f.session);
    expect(readback.report).toEqual(partial.report); expect(readback.completed).toBe(true); expect(readback.reportDraft).toBeNull();
    const succeeded = partial.tasks.filter(task => task.status === "succeeded"); expect(succeeded.length).toBeGreaterThan(0);
    const ids = partial.sources.map(source => source.id), queries = succeeded.map(task => task.query);
    f.search.mockClear(); f.search.mockImplementation(search);
    const result = await f.run("retry", "research");
    expect(result.errorCode).toBeNull(); expect(result.completed).toBe(true);
    expect(f.search.mock.calls.some(([query]) => queries.includes(query))).toBe(false);
    expect(ids.every(id => result.sources.some(source => source.id === id))).toBe(true);
    expect(result.reportPrevious?.report).toEqual(partial.report);
  });
  it("refuses all-invalid strict report evidence after terminal partial search", async () => {
    const f = fixture(); await f.run("prepare_plan");
    const search = f.search.getMockImplementation()!; let failed = false;
    f.search.mockImplementation(async query => { if (!failed) { failed = true; throw new Error("controlled partial"); } return search(query); });
    const complete = f.model.complete.getMockImplementation()!;
    f.model.complete.mockImplementation(async input => ["evidence", "evidence_revision"].includes(JSON.parse(input.user).reportStage) ? { text: JSON.stringify({ evaluations: [] }) } : complete(input));
    const result = await f.run("generate_report", "outline");
    expect(result.errorCode).toBe("RESEARCH_CONTENT_REFERENCE_INVALID"); expect(result.reportDraft).toBeNull(); expect(result.report).toBeNull(); expect(result.completed).toBe(false);
    expect(result.tasks.some(task => task.status === "failed")).toBe(true);
    expect(f.model.complete.mock.calls.some(([input]) => JSON.parse(input.user).reportStage === "chapter")).toBe(false);
  });

  it("keeps mixed partial quality warnings out of synthesis and never completes failed tasks", async () => {
    const f = fixture(); await f.run("prepare_plan"); const warnedId = f.latest().outline[0]!.id;
    const search = f.search.getMockImplementation()!; let failed = false;
    f.search.mockImplementation(async query => { if (!failed) { failed = true; throw new Error("controlled partial"); } return search(query); });
    const complete = f.model.complete.getMockImplementation()!;
    f.model.complete.mockImplementation(async input => {
      const result = await complete(input), context = JSON.parse(input.user);
      if (context.section?.id === warnedId && ["chapter", "chapter_revision"].includes(context.reportStage)) {
        const value = JSON.parse(result.text); if (value.paragraphs) value.paragraphs[0].body += "\n\nUNVERIFIED_BODY_SENTINEL unsupported claim."; else value.body += "\n\nUNVERIFIED_BODY_SENTINEL unsupported claim."; return { text: JSON.stringify(value) };
      }
      if (context.section?.id === warnedId && context.reportStage === "quality") {
        const value = JSON.parse(result.text); value.supported = false; value.issues = ["UNVERIFIED_AUDIT_SENTINEL"]; return { text: JSON.stringify(value) };
      }
      return result;
    });
    const result = await f.run("generate_report", "outline");
    expect(result.reportDraft).toBeTruthy(); expect(result.report).toBeNull(); expect(result.completed).toBe(false);
    expect(result.errorCode).toBe("RESEARCH_REPORT_QUALITY_INSUFFICIENT"); expect(result.tasks.some(task => task.status === "failed")).toBe(true);
    expect(result.reportQualityWarnings?.some(warning => warning.sectionId === warnedId)).toBe(true);
    const synthesis = f.model.complete.mock.calls.filter(([input]) => JSON.parse(input.user).reportStage?.startsWith("synthesis"));
    expect(synthesis.length).toBeGreaterThan(0);
    for (const [input] of synthesis) { expect(input.user).not.toContain("UNVERIFIED_BODY_SENTINEL"); expect(input.user).not.toContain("UNVERIFIED_AUDIT_SENTINEL"); }
  });

  it("does not promote quality-warned drafts or automatically restart their report generation", async () => {
    const f = fixture(); await f.run("prepare_plan");
    const complete = f.model.complete.getMockImplementation()!;
    f.model.complete.mockImplementation(async input => {
      const result = await complete(input), context = JSON.parse(input.user);
      if (context.reportStage === "quality") {
        const value = JSON.parse(result.text); value.supported = false; value.analysisDepth = "shallow"; value.issues = ["Controlled unresolved support"];
        return { text: JSON.stringify(value) };
      }
      return result;
    });
    const result = await f.run("generate_report", "outline");
    expect(result.errorCode).toBe("RESEARCH_REPORT_QUALITY_INSUFFICIENT"); expect(result.completed).toBe(false); expect(result.report).toBeNull();
    expect(result.reportDraft).toBeTruthy(); expect(result.reportQualityWarnings?.length).toBeGreaterThan(0);
    const calls = f.model.complete.mock.calls.map(([input]) => JSON.parse(input.user));
    expect(calls.filter(context => ["chapter", "chapter_revision"].includes(context.reportStage))).toHaveLength(result.outline.filter(section => section.enabled).length * 2);
  });
  it("resumes persisted quality-passed chapters after synthesis failure without repeating search or chapter computation", async () => {
    const f = fixture(); await f.run("prepare_plan");
    const complete = f.model.complete.getMockImplementation()!; let fail = true;
    f.model.complete.mockImplementation(async input => {
      if (fail && JSON.parse(input.user).reportStage === "synthesis") throw new Error("controlled synthesis failure");
      return complete(input);
    });
    const failed = await f.run("generate_report", "outline");
    expect(failed.errorCode).not.toBeNull(); expect(failed.completed).toBe(false); expect(failed.reportCheckpoint?.chapters.length).toBeGreaterThan(0);
    const chapters = f.model.complete.mock.calls.filter(([input]) => ["chapter", "chapter_revision"].includes(JSON.parse(input.user).reportStage)).length;
    const searches = f.search.mock.calls.length, sources = failed.sources.map(source => source.id);
    fail = false; const result = await f.run("retry", "report");
    expect(result.completed).toBe(true); expect(result.errorCode).toBeNull(); expect(f.search).toHaveBeenCalledTimes(searches);
    expect(result.sources.map(source => source.id)).toEqual(sources);
    expect(f.model.complete.mock.calls.filter(([input]) => ["chapter", "chapter_revision"].includes(JSON.parse(input.user).reportStage))).toHaveLength(chapters);
  });

  it("resumes a paused durable report goal only after explicit resume and retry, keeping its original source/checkpoint intent", async () => {
    const f = fixture(); await f.run("prepare_plan"); f.set({ ...f.latest(), controlStatus: "paused" });
    await f.run("generate_report", "outline");
    const calls = f.model.complete.mock.calls.length;
    const resumed = await f.run("resume", "research", { expectedRevision: 0, idempotencyKey: "resume-goal" });
    expect(resumed.controlStatus).toBe("running"); expect(resumed.executionGoal).toBe("report");
    expect(f.model.complete).toHaveBeenCalledTimes(calls); expect(f.search).not.toHaveBeenCalled();
    expect((await f.run("retry", "outline")).completed).toBe(true);
  });
  it("rejects a draft-bearing goal retry rather than promoting manually replaced report text without another quality audit", async () => {
    const f = fixture(); await f.run("prepare_plan"); await f.run("generate_report", "outline");
    const report = f.latest().report!, calls = f.model.complete.mock.calls.length;
    const result = await f.run("retry", "report", { draft: { node: "report", value: { ...report, summary: "Unverified replacement" } } });
    expect(result.errorCode).toBe("RESEARCH_NODE_STATE_INVALID"); expect(result.report?.summary).toBe(report.summary);
    expect(f.model.complete).toHaveBeenCalledTimes(calls);
  });

  it("clears report execution intent after a saved chapter edit while preserving its sources", async () => {
    const f = fixture(); await f.run("prepare_plan"); await f.run("generate_report", "outline");
    const before = f.latest().sources;
    const result = await f.run("save_chapters", "outline", { draft: { node: "outline", value: f.latest().outline } });
    expect(result.executionGoal).toBeUndefined(); expect(result.sources).toEqual(before); expect(result.completed).toBe(false);
  });
  it("does not keep the previous execution goal when a human applies an editing proposal", async () => {
    const f = fixture(); await f.run("prepare_plan");
    f.set({ ...f.latest(), proposal: { id: "edit", version: f.latest().version, action: "save", draft: { node: "outline", value: f.latest().outline } } });
    const result = await f.run("apply", "outline", { proposalId: "edit" });
    expect(result.executionGoal).toBeUndefined(); expect(f.search).not.toHaveBeenCalled();
  });
  it("publishes real persisted stage snapshots without a second claim", async () => {
    const f = fixture(), events: ResearchRuntime[] = [];
    const result = await f.service.execute(f.actor, f.session, C.GuidedResearchRuntimeCommand.parse({ sessionId: f.session.sessionId, requestId: "stream-plan", expectedVersion: 0, node: "brief", action: "prepare_plan" }), event => {
      if (event.type === "snapshot" || event.type === "result") events.push(structuredClone(event.state));
    });
    expect(f.claim).toHaveBeenCalledTimes(1);
    expect(new Set(events.map(event => event.version))).toEqual(new Set([result.version]));
    for (const event of events.filter(event => event.busy)) expect(f.writes.some(write => write.version === event.version && write.revision === event.revision && write.currentNode === event.currentNode && write.executionGoal === event.executionGoal)).toBe(true);
    expect(events.some(event => event.currentNode === "directions" && !event.generatedNodes.includes("directions"))).toBe(true);
    expect(events.filter(event => event.progress?.stage === "planning").map(event => event.progress?.completed)).toEqual([0, 1, 3]);
    // Three milestones, provider registration and final commit. The old path wrote 12 times.
    expect(f.writes.length).toBeLessThanOrEqual(5);
    expect(f.writes.some(write => write.busy && write.modelCalls[0]?.status === "failed" && !write.directions.length)).toBe(true);
    expect(f.writes.every(write => Boolean(write.directions.length) === Boolean(write.outline.length))).toBe(true);
    expect(events.at(-1)?.busy).toBe(false); expect(events.at(-1)?.currentNode).toBe("outline");
    expect(result.activity?.some(event => event.stage === "planning" && event.status === "succeeded")).toBe(true);
  });

  it.each([false, true])("delivers a newly validated report from retained evidence while preserving failed search facts (partial=%s)", async partial => {
    const f = fixture(); await f.run("prepare_plan"); await f.run("generate_report", "outline");
    const saved = f.latest(), ids = saved.sources.map(source => source.id);
    f.set({ ...saved, tasks: saved.tasks.map(task => ({ ...task, status: "failed" as const, errorCode: "RESEARCH_SEARCH_UNAVAILABLE" })), completed: partial, reportPartial: partial, report: partial ? saved.report : null });
    f.search.mockRejectedValue(new Error("controlled unavailable search"));
    const calls = f.model.complete.mock.calls.length;
    const result = await f.run("retry", "report");
    expect(result.errorCode).toBeNull(); expect(result.completed).toBe(true);
    expect(result.currentNode).toBe("report"); expect(result.sources.map(source => source.id)).toEqual(ids);
    expect(result.reportDraft).toBeNull(); expect(result.report).toBeTruthy();
    expect(result.reportQualityWarnings).toEqual([]); expect(result.reportPartial).toBe(true);
    expect(result.report?.introduction).toContain("Search limitation:");
    expect(result.report).not.toEqual(saved.report);
    expect(result.tasks.every(task => task.status === "failed")).toBe(true);
    expect(f.model.complete.mock.calls.length).toBeGreaterThan(calls);
    if (partial) { expect(result.reportPrevious?.partial).toBe(true); expect(result.reportPrevious?.report).toEqual(saved.report); }
  });

  it("archives the old report and clears its completed timeline before fresh source preparation publishes", async () => {
    const f = fixture(); await f.run("prepare_plan"); await f.run("generate_report", "outline");
    const previous = f.latest(); expect(previous.reportTimeline?.every(step => step.status === "completed")).toBe(true);
    let unblock!: () => void, reached!: () => void;
    const blocked = new Promise<void>(resolve => { unblock = resolve; });
    const entered = new Promise<void>(resolve => { reached = resolve; });
    const complete = f.model.complete.getMockImplementation()!;
    f.model.complete.mockImplementation(async input => { reached(); await blocked; return complete(input); });
    const offset = f.writes.length, pending = f.run("generate_report", "report");
    try {
      await entered;
      const fresh = f.writes.slice(offset); expect(fresh.length).toBeGreaterThan(0);
      expect(fresh[0]?.reportTimeline?.some(step => step.status === "completed") ?? false).toBe(false);
      // Matching evidence may now finish from validated private coverage before
      // the first fresh prose call; prior chapter/synthesis completion cannot survive.
      expect(fresh.every(state => !state.reportTimeline?.some(step => step.stage !== "evidence" && step.status === "completed"))).toBe(true);
      expect(fresh[0]?.completed).toBe(false);
      expect(fresh[0]?.reportPrevious?.report).toEqual(previous.report);
      expect(fresh[0]?.sources).toEqual(previous.sources);
    } finally { unblock(); await pending; }
  });

  it("stamps new planning and reading activity with the claim version without relabelling old attempt history", async () => {
    const f = fixture();
    f.set({ ...f.latest(), activity: [{ id: "historical", sequence: 1, stage: "reading", taskId: null, summary: "Old reading", occurredAt: "now", status: "started", executionVersion: 0 }] });
    const plan = await f.run("prepare_plan");
    expect(plan.activity?.find(event => event.id === "historical")?.executionVersion).toBe(0);
    expect(f.writes.filter(write => write.progress?.stage === "planning").every(write => write.progress?.executionVersion === plan.version)).toBe(true);
    const report = await f.run("generate_report", "outline");
    expect(report.activity?.filter(event => event.stage === "reading" && event.id !== "historical").every(event => event.executionVersion === report.version)).toBe(true);
    expect(report.activity?.find(event => event.id === "historical")?.executionVersion).toBe(0);
    const searchWrites = f.writes.filter(write => write.progress?.stage === "searching");
    expect(searchWrites.length).toBeGreaterThan(0);
    expect(searchWrites.every(write => write.progress?.executionVersion === report.version)).toBe(true);
  });
  it("stamps retried report work with the new claim version and retains the original event versions", async () => {
    const f = fixture(); await f.run("prepare_plan"); const complete = f.model.complete.getMockImplementation()!;
    let fail = true;
    f.model.complete.mockImplementation(async input => { if (fail && JSON.parse(input.user).reportStage === "synthesis") throw new Error("controlled synthesis failure"); return complete(input); });
    const first = await f.run("generate_report", "outline"), previous = new Map(first.activity?.map(event => [event.id, event.executionVersion]));
    f.set({ ...f.latest(), progress: { stage: "organizing", completed: 1, total: 3, executionVersion: first.version } });
    fail = false; const offset = f.writes.length, retried = await f.run("retry", "report");
    expect(retried.version).toBeGreaterThan(first.version);
    for (const event of retried.activity ?? []) expect(event.executionVersion).toBe(previous.has(event.id) ? previous.get(event.id) : retried.version);
    expect(f.writes[offset]?.progress?.executionVersion).toBe(first.version);
    const newWork = f.writes.slice(offset).filter(write => write.progress?.stage === "synthesizing");
    expect(newWork.length).toBeGreaterThan(0);
    expect(newWork.every(write => write.progress?.executionVersion === retried.version)).toBe(true);
    expect(new Set(f.writes.slice(offset).map(write => write.version))).toEqual(new Set([retried.version]));
  });

});


describe("generated brief subject authority", () => {
  it("rejects the default display-name topic before any downstream planning while preserving input and saved facts", async () => {
    const f = fixture();
    const brief = { ...f.latest().brief, topic: C.DEFAULT_RESEARCH_NAME, goal: "评估中国中小企业知识库的权限与检索方案。".repeat(1000) };
    const source = { id: "saved", taskId: "saved-task", title: "Saved", url: "https://example.org", content: "Saved material", retrievedAt: "now", decision: "accepted" as const };
    const checkpoint = { basis: "saved", chapters: [{ sectionId: "saved", body: "Saved chapter", sourceIds: [] }] };
    f.set({ ...f.latest(), brief, sources: [source], reportCheckpoint: checkpoint });
    f.model.complete.mockResolvedValue({ text: JSON.stringify(brief) });
    const result = await f.run("prepare_plan");
    expect(result).toMatchObject({ currentNode: "brief", errorCode: "RESEARCH_NODE_STATE_INVALID", completed: false, busy: false });
    expect(result.generatedNodes).toEqual([]); expect(result.availableNodes).toEqual(["brief"]);
    expect(result.directions).toEqual([]); expect(result.outline).toEqual([]); expect(result.tasks).toEqual([]);
    expect(result.brief).toEqual(brief); expect(result.sources).toEqual([source]); expect(result.reportCheckpoint).toEqual(checkpoint);
    expect(f.model.complete).toHaveBeenCalledTimes(1); expect(f.search).not.toHaveBeenCalled();
    expect(f.writes.every(state => !state.generatedNodes.length && !state.directions.length && !state.outline.length)).toBe(true);
  });
  it("recovers rejected placeholder generation only through an explicit retry without losing the 40000-character goal", async () => {
    const f = fixture(); const complete = f.model.complete.getMockImplementation()!;
    const goal = "评估中小企业知识库的权限与检索方案。".repeat(4000).slice(0, 40000);
    const brief = { ...f.latest().brief, topic: C.DEFAULT_RESEARCH_NAME, goal };
    const source = { id: "saved", taskId: "saved-task", title: "Saved", url: "https://example.org", content: "Saved material", retrievedAt: "now", decision: "accepted" as const };
    const checkpoint = { basis: "saved", chapters: [{ sectionId: "saved", body: "Saved chapter", sourceIds: [] }] };
    f.set({ ...f.latest(), brief, sources: [source], reportCheckpoint: checkpoint });
    f.model.complete.mockResolvedValue({ text: JSON.stringify(brief) });
    const failed = await f.run("prepare_plan");
    expect(failed).toMatchObject({ currentNode: "brief", errorCode: "RESEARCH_NODE_STATE_INVALID", generatedNodes: [] });
    expect(failed.brief).toEqual(brief); expect(failed.sources).toEqual([source]); expect(failed.reportCheckpoint).toEqual(checkpoint);
    expect(f.model.complete).toHaveBeenCalledTimes(1); expect(f.search).not.toHaveBeenCalled();
    await f.service.get(f.actor, f.session);
    expect(f.model.complete).toHaveBeenCalledTimes(1);
    f.model.complete.mockImplementation(async input => input.system.includes("Generate the brief step")
      ? { text: JSON.stringify({ ...brief, topic: "中小企业知识库" }) } : complete(input));
    const recovered = await f.run("retry", "brief");
    expect(recovered).toMatchObject({ currentNode: "outline", errorCode: null, generatedNodes: ["brief", "directions", "outline"], completed: false });
    expect(recovered.brief.goal).toBe(goal); expect(recovered.brief.goal).toHaveLength(40000);
    expect(recovered.brief.topic).toBe("中小企业知识库"); expect(f.session.title).toBe("Research");
    const tasks = tasksFromConfirmedQuestions(f.latest());
    expect(tasks.length).toBeGreaterThan(0); expect(tasks.every(task => task.query.includes("中小企业知识库") && !task.query.includes(C.DEFAULT_RESEARCH_NAME))).toBe(true);
    expect(f.model.complete).toHaveBeenCalledTimes(3); expect(f.search).not.toHaveBeenCalled(); expect(f.claim).toHaveBeenCalledTimes(2);
  });
  it.each([C.DEFAULT_RESEARCH_NAME, "原始企业知识库"])("uses a valid generated subject from %s without changing the display name or long original requirements", async inputTopic => {
    const f = fixture(); const complete = f.model.complete.getMockImplementation()!;
    const goal = "企业知识库权限与检索方案。".repeat(4000).slice(0, 40000);
    expect(goal).toHaveLength(40000);
    f.set({ ...f.latest(), brief: { ...f.latest().brief, topic: inputTopic, goal, focus: "保留精确权限边界", region: "中国", timeRange: "2026" } });
    f.model.complete.mockImplementation(async input => input.system.includes("Generate the brief step")
      ? { text: JSON.stringify({ ...f.latest().brief, topic: "企业知识库", goal: "model summary", focus: "changed focus", region: "changed region", timeRange: "2030" }) } : complete(input));
    const result = await f.run("prepare_plan");
    expect(result.errorCode).toBeNull(); expect(result.generatedNodes).toEqual(["brief", "directions", "outline"]);
    expect(result.brief).toMatchObject({ topic: inputTopic === C.DEFAULT_RESEARCH_NAME ? "企业知识库" : inputTopic, goal, focus: "保留精确权限边界", region: "中国", timeRange: "2026" });
    expect(f.session.title).toBe("Research"); expect(f.session.brief.topic).toBe("Grid policy");
    const tasks = tasksFromConfirmedQuestions(f.latest());
    expect(tasks.length).toBeGreaterThan(0); expect(tasks.every(task => task.query.includes(result.brief.topic))).toBe(true);
    expect(tasks.some(task => task.query.includes(C.DEFAULT_RESEARCH_NAME))).toBe(false);
    expect(f.model.complete).toHaveBeenCalledTimes(inputTopic === C.DEFAULT_RESEARCH_NAME ? 2 : 1); expect(f.search).not.toHaveBeenCalled();
  });
});

it.each([
  ["retry", false, false, false, false], ["generate_report", false, false, false, false],
  ["retry", true, false, false, false], ["generate_report", true, false, false, false],
  ["retry", true, true, false, false], ["generate_report", true, true, false, false],
  ["retry", true, false, true, false], ["generate_report", true, false, true, false],
  ["retry", true, false, false, true], ["generate_report", true, false, false, true],
] as const)("retains report gates on %s (task loses evidence=%s, quality rejects=%s, valid negative=%s, empty chapter=%s)", async (action, losesTaskEvidence, rejectQuality, validNegative, emptyChapter) => {
  const { GuidedResearchController } = await import("../../src/interface/controllers/guided-research.controller");
  const f = fixture(); await f.run("prepare_plan");
  const published = await f.run("generate_report", "outline");
  expect(published.completed).toBe(true);
  const healthy = published.sources[0]!;
  const affectedTask = losesTaskEvidence ? published.tasks.at(-1)!.id : healthy.taskId;
  const affectedSection = published.tasks.find(task => task.id === affectedTask)!.sectionId;
  const missingQuestions = reportQuestions(published.outline).filter(question => question.sectionId === affectedSection).map(question => question.id);
  const invalidSource = { ...healthy, id: "invalid-old-assessment", taskId: affectedTask, taskIds: [affectedTask], url: "https://example.org/invalid-old-assessment" };
  delete invalidSource.relevanceBasis;
  const existing = f.latest();
  f.set({ ...existing, sources: [...existing.sources.filter(source => !losesTaskEvidence || ![source.taskId, ...(source.taskIds ?? [])].includes(affectedTask)), invalidSource], ...(action === "retry" ? {
    completed: false, errorCode: "RESEARCH_SOURCE_RELEVANCE_INVALID", report: null, reportDraft: null, reportCheckpoint: null,
    generatedNodes: existing.generatedNodes.filter(node => node !== "report"), reportTimeline: [],
  } : {}) });
  const complete = f.model.complete.getMockImplementation()!;
  f.model.complete.mockClear();
  f.model.complete.mockImplementation(async input => {
    const context = JSON.parse(input.user);
    if (context.researchStage === "source_relevance" && context.chunks.some((chunk: { sourceId: string }) => chunk.sourceId === invalidSource.id)) return { text: validNegative ? JSON.stringify({ evaluations: context.chunks.map((chunk: { sourceId: string; chunkId: string }) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: true, matches: [] })) }) : "{}" };
    expect(input.user).not.toContain(invalidSource.id);
    const reply = await complete(input);
    const value = JSON.parse(reply.text);
    // Controlled remaining documents cannot answer the affected chapter. This
    // is independent extraction/review input, never a product coverage override.
    if (losesTaskEvidence && ["evidence", "evidence_revision"].includes(context.reportStage)) {
      for (const entry of value.evaluations) {
        entry.matches = entry.matches.flatMap((match: { questionId: string; relevance: string }) => !missingQuestions.includes(match.questionId) ? [match] : emptyChapter ? [] : [{ ...match, relevance: "context" }]);
        entry.irrelevant = entry.matches.length === 0;
      }
    }
    if (losesTaskEvidence && context.chapterOutputMode === "question_paragraphs") {
      for (const paragraph of value.paragraphs) if (missingQuestions.includes(paragraph.questionId)) paragraph.body += "证据缺口：当前保留资料不能确认该问题的结论；应查阅现行政策原文，核对适用范围、发布日期和审批责任后再作判断。";
    }
    if (losesTaskEvidence && context.reportStage === "quality") {
      for (const verdict of value.questions) if (context.evidenceByQuestion.some((question: { questionId: string; evidence: { relevance: string }[] }) => question.questionId === verdict.questionId && question.evidence.every(entry => entry.relevance === "context"))) { verdict.status = "gap"; verdict.rationale = "正文明确当前政策摘录仅提供背景，尚无该问题的直接证据，要求核对原文适用范围、发布日期与责任主体后再决策。"; }
    }
    if (rejectQuality && context.reportStage === "quality") Object.assign(value, { supported: false, analysisDepth: "shallow", issues: ["Controlled unsupported conclusion rejection"] });
    return { text: JSON.stringify(value) };
  });
  const controller = new GuidedResearchController({} as never, {} as never, {} as never, {} as never, {} as never, f.service);
  vi.spyOn(controller as never, "current" as never).mockResolvedValue(f.session as never);
  const frames: string[] = [];
  const response = { setHeader: vi.fn(), flushHeaders: vi.fn(), on: vi.fn(), off: vi.fn(), end: vi.fn(), write: (frame: string) => { frames.push(frame); return true; }, writableLength: 0, destroyed: false };
  await controller.streamRuntime(f.actor, f.session.sessionId, { requestId: `continue-${action}`, expectedVersion: f.latest().version, node: "report", action }, response as never, { headers: { accept: "application/x-ndjson" } } as never);
  const events = frames.filter(frame => frame.trim()).map(frame => JSON.parse(frame));
  if (validNegative) {
    expect(events.at(-1)).toMatchObject({ type: "failed", reasonCode: "RESEARCH_TASKS_INCOMPLETE" });
    expect(f.latest().completed).toBe(false);
    expect(f.latest().reportPartial).toBeFalsy();
    expect(f.model.complete.mock.calls.every(([input]) => !JSON.parse(input.user).reportStage)).toBe(true);
    return;
  }
  if (rejectQuality || emptyChapter) {
    expect(events.at(-1)).toMatchObject({ type: "failed", reasonCode: "RESEARCH_REPORT_QUALITY_INSUFFICIENT" });
    expect(events.some(event => event.type === "completed")).toBe(false);
    expect(f.latest().completed).toBe(false);
    expect(f.latest().reportQualityWarnings?.length).toBeGreaterThan(0);
    expect(f.latest().report).toBeNull();
    return;
  }
  expect(f.latest().errorCode, JSON.stringify({ warnings: f.latest().reportQualityWarnings, calls: f.model.complete.mock.calls.map(([input]) => { const context = JSON.parse(input.user); return { stage: context.reportStage, kind: context.reviewKind }; }) })).toBeNull();
  expect(events.at(-1).type).toBe("completed");
  expect(events.some(event => event.type === "failed")).toBe(false);
  expect(f.latest()).toMatchObject({ completed: true, errorCode: null, currentNode: "report", reportPartial: losesTaskEvidence });
  expect(f.latest().report).not.toBeNull();
  expect(f.latest().sources.every(source => source.id !== invalidSource.id)).toBe(true);
  expect(f.latest().reportTimeline?.every(step => step.status === "completed")).toBe(true);
  const readback = await f.service.get(f.actor, f.session);
  expect(readback.report).toEqual(f.latest().report);
  expect(readback.reportPartial).toBe(losesTaskEvidence);
  expect(readback.completed).toBe(true);
  if (losesTaskEvidence) {
    expect(readback.tasks.find(task => task.id === affectedTask)).toMatchObject({ status: "failed", errorCode: "RESEARCH_SEARCH_NO_RELEVANT_SOURCES" });
    expect(readback.report!.introduction).toContain("Search limitation:");
    expect(readback.report!.sections.find(section => section.sectionId === affectedSection)!.body).toContain("证据缺口：");
    const reviews = f.model.complete.mock.calls.map(([input]) => JSON.parse(input.user)).filter(input => input.reportStage === "quality");
    const reviewedQuestions = reviews.flatMap(input => input.evidenceByQuestion.map((question: { questionId: string; evidence: { relevance: string }[] }) => ({ questionId: question.questionId, directCount: question.evidence.filter(entry => entry.relevance === "direct").length, contextCount: question.evidence.filter(entry => entry.relevance === "context").length, hasRetrievalGap: "gap" in question })));
    for (const questionId of missingQuestions) expect(reviewedQuestions.some(question => question.questionId === questionId && question.directCount === 0 && question.contextCount > 0 && !question.hasRetrievalGap)).toBe(true);
  }
});
