import {PersistedResearchRuntimeSchema} from "../../src/application/research/guided-runtime-persistence";
import { tasksFromConfirmedQuestions } from "../../src/application/research/guided-task-pipeline";
import { reportQuestions, extractReportEvidence, selectQuestionEvidence } from "../../src/application/research/guided-report-evidence";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { research as C } from "@repo/contracts";
import * as relevanceModule from "../../src/application/research/guided-source-relevance";
import { screenResearchSources } from "../../src/application/research/guided-source-relevance";
import { GuidedRuntimeService, initialRuntime } from "../../src/application/research/guided-runtime-service";
import { ResearchRuntimeError, type ResearchRuntime, type GuidedRuntimeStore } from "../../src/application/research/guided-runtime-ports";
import { toOrgId } from "../../src/domain/org-id";
import { guidedResearchReply } from "../../scripts/loopback-guided-research";
import {NegativeSourceScreenCache} from "../../src/application/research/guided-negative-screen-cache";
import { ModelCallError } from "../../src/application/agent-run/ports";
import { prepareGeometry } from "./full-source-geometry-fixture";

const session = C.GuidedResearchSession.parse({ sessionId: "relevance-session", title: "王者荣耀", brief: { topic: "王者荣耀综合研究", goal: "市场地位与电竞生态", region: "中国", focus: "用户留存和电竞", timeRange: "2023–2027" }, stage: "brief", resumeStage: "brief", status: "active", progress: 0, sourceCount: 0, reportId: null, createdAt: "now", updatedAt: "now" });
function runtime() {
  const state = initialRuntime(session);
  state.currentNode = "research";
  state.availableNodes = ["brief", "directions", "outline", "research"];
  state.outline = [{ id: "esports", title: "电竞生态", questions: ["王者荣耀的电竞商业模式及竞品差异是什么？"], enabled: true, order: 0 }];
  state.tasks = [{ id: "task", sectionId: "esports", query: "王者荣耀 KPL 商业模式", status: "pending", attempts: 0, errorCode: null }];
  return state;
}
function source(id: string, content: string): ResearchRuntime["sources"][number] {
  return { id, taskId: "task", title: id, url: `https://example.org/${id}`, content, retrievedAt: "now", decision: "accepted" };
}
const direct = source("kpl", "王者荣耀职业联赛 KPL 的商业收入来自赛事赞助及版权。");
const context = source("competitor", "作为移动电竞对照，Mobile Legends 赛事采用地区联赛及赞助模式。");
const car = source("acura", "Search Inventory: Acura vehicles available at local dealers.");
type Input = { chunks: { sourceId: string; chunkId: string; taskId: string; questionIds: string[]; content?: string; quoteOptions: { text: string; quoteRef: string }[] }[]; questions: { id: string; sectionId: string }[] };
function chunkText(chunk: Input["chunks"][number]) { return chunk.content ?? chunk.quoteOptions.map((option) => option.text).join(" "); }
function evaluation(input: Input) {
  return { evaluations: input.chunks.map((chunk) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId,
    irrelevant: chunkText(chunk) === car.content, matches: chunkText(chunk) === car.content ? [] : [{ questionId: chunk.questionIds[0]!,
      quote: chunk.quoteOptions[0]!.text.slice(0, 300), insight: "控制模型夹具：摘录支持对应的电竞商业模式比较。", relevance: chunkText(chunk) === context.content ? "context" : "direct" }] })) };
}
function complete() {
  return vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => { const output = evaluation(input as Input); validate(output); return output; });
}

describe("automatic research source relevance", () => {
  it("preserves whole quote options across screening boundaries and validates the original refusal hash", async () => {
    const state = runtime();
    const content = "文".repeat(5999) + "🍊末段";
    state.sources = [source("long", content)];
    const model = Object.assign(async (_system: string, input: unknown) => {
      const { chunks } = input as Input;
      expect(chunks.map(chunk => JSON.parse(chunk.chunkId)[2])).toEqual([0, 6000]);
      expect(chunks.map(chunk => chunk.quoteOptions.map(option => option.text).join("")))
        .toEqual(["文".repeat(5999), "🍊末段"]);
      throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy");
    }, { configurationIdentity: "stable" });
    await screenResearchSources(state, state.sources, model);
    expect(relevanceModule.sourceTaskContentRejected(state, "task")).toBe(true);
    state.sources[0]!.content = "字" + content.slice(1).replace("末段", "尾句");
    expect(relevanceModule.sourceTaskContentRejected(state, "task")).toBe(false);
  });
  it.each([0, 24000])("retains healthy chunks of one long source when request batch at %i is refused", async refusedOffset => {
    const state = runtime();
    const block = direct.content.padEnd(6000, "z");
    const text = block.repeat(8);
    const long = { ...direct, document: { url: direct.url, text, contentHash: createHash("sha256").update(text).digest("hex"), retrievedAt: "now", contentKind: "text" as const, truncated: false } };
    const before = structuredClone(long);
    let refused = 0;
    const model = Object.assign(vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const batch = input as Input;
      if (batch.chunks.some(chunk => JSON.parse(chunk.chunkId)[2] === refusedOffset)) {
        refused++; throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy");
      }
      const output = evaluation(batch); validate(output); return output;
    }), { configurationIdentity: "same-adapter" });
    const retained = await screenResearchSources(state, [long], model);
    expect(retained.map(item => item.id)).toEqual([long.id]);
    expect(retained[0]!.document).toEqual(before.document);
    expect(retained[0]!.taskIds).toEqual(["task"]);
    expect(state.sourceScreenRejections?.[0]?.chunks).toHaveLength(4);
    await screenResearchSources(state, [long], model);
    expect(refused).toBe(1);
    expect(model).toHaveBeenCalledTimes(3);
  });
  it("admits only the independently healthy task scope of a shared long source", async () => {
    const state = runtime(); state.tasks.push({ ...state.tasks[0]!, id: "task-healthy" });
    const text = direct.content.padEnd(6000, "z").repeat(4);
    const long = { ...direct, taskIds: ["task", "task-healthy"], document: { url: direct.url, text, contentHash: createHash("sha256").update(text).digest("hex"), retrievedAt: "now", contentKind: "text" as const, truncated: false } };
    const model = Object.assign(vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const batch = input as Input;
      if (batch.chunks.some(chunk => chunk.taskId === "task")) throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy");
      const output = evaluation(batch); validate(output); return output;
    }), { configurationIdentity: "task-scoped-adapter" });
    const retained = await screenResearchSources(state, [long], model);
    expect(retained).toHaveLength(1);
    expect(retained[0]!.taskId).toBe("task-healthy"); expect(retained[0]!.taskIds).toEqual(["task-healthy"]);
    expect(retained[0]!.document).toEqual(long.document);
    expect(state.sourceScreenRejections?.[0]?.chunks.every(chunk => JSON.parse(chunk.chunkId)[1] === "task")).toBe(true);
    expect(model).toHaveBeenCalledTimes(2);
  });
  it("clears only successfully rescreened chunk scopes after a new request identity", async () => {
    const state = runtime();
    const rejected = Object.assign(async () => { throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy"); }, { configurationIdentity: "old-adapter" });
    await screenResearchSources(state, [direct, context], rejected);
    expect(state.sourceScreenRejections?.[0]?.chunks).toHaveLength(2);
    const accepted = Object.assign(complete(), { configurationIdentity: "new-adapter" });
    expect(await screenResearchSources(state, [direct], accepted)).toHaveLength(1);
    expect(state.sourceScreenRejections?.[0]?.sourceIds).toEqual([context.id]);
    expect(state.sourceScreenRejections?.[0]?.chunks.map(chunk => chunk.sourceId)).toEqual([context.id]);
    expect(await screenResearchSources(state, [context], accepted)).toHaveLength(1);
    expect(state.sourceScreenRejections ?? []).toHaveLength(0);
  });
  it("retains the exact rejected-request tombstone after another basis completely clears active warnings", async () => {
    let state = runtime();
    const rejected = Object.assign(vi.fn(async () => { throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy"); }), { configurationIdentity: "rejected-adapter" });
    await screenResearchSources(state, [direct], rejected);
    const oldBasis = state.sourceScreenRejections![0]!.requestBasis;
    const accepted = Object.assign(complete(), { configurationIdentity: "successful-adapter" });
    expect(await screenResearchSources(state, [direct], accepted)).toHaveLength(1);
    expect(state.sourceScreenRejections ?? []).toHaveLength(0);
    state = PersistedResearchRuntimeSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(await screenResearchSources(state, [direct], rejected)).toEqual([]);
    expect(rejected).toHaveBeenCalledTimes(1);
    expect(state.sourceScreenRejections?.[0]?.requestBasis).toBe(oldBasis);
  });
  it.each(["omitted", "malformed"])("preserves active rejection scopes when new output is %s", async mode => {
    const state = runtime();
    await screenResearchSources(state, [direct, context], Object.assign(async () => { throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy"); }, { configurationIdentity: "old-adapter" }));
    const warnings = structuredClone(state.sourceScreenRejections);
    const invalid = Object.assign(vi.fn(async (_system: string, input: unknown, validate: (value: unknown) => void) => {
      const output = mode === "omitted" ? { evaluations: [] } : { evaluations: [{ arbitrary: true }] };
      validate(output); return output;
    }), { configurationIdentity: "new-adapter" });
    await expect(screenResearchSources(state, [direct], invalid)).rejects.toThrow("RESEARCH_SOURCE_RELEVANCE_INVALID");
    expect(state.sourceScreenRejections).toEqual(warnings);
    expect(state.privateSourceScreenRejectedRequests).toContain(warnings![0]!.requestBasis);
  });
  it("matches current rejection by exact task, source and content bytes", async () => {
    const state = runtime(); state.sources = [direct];
    await screenResearchSources(state, [direct], Object.assign(async () => { throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy"); }, { configurationIdentity: "old-adapter" }));
    expect(relevanceModule.sourceTaskContentRejected(state, "task")).toBe(true);
    expect(relevanceModule.sourceTaskContentRejected(state, "other-task")).toBe(false);
    state.sources = [{ ...direct, content: direct.content + " Changed." }];
    expect(relevanceModule.sourceTaskContentRejected(state, "task")).toBe(false);
  });
  it("clears an obsolete active provider warning on a strict semantic negative without admitting the source", async () => {
    const state = runtime();
    await screenResearchSources(state, [direct], Object.assign(async () => { throw new ModelCallError("MODEL_CALL_FAILED", "HTTP 400", undefined, undefined, "content-policy"); }, { configurationIdentity: "old-adapter" }));
    const negative = Object.assign(vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const output = { evaluations: (input as Input).chunks.map(chunk => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: true, matches: [] })) };
      validate(output); return output;
    }), { configurationIdentity: "new-adapter" });
    expect(await screenResearchSources(state, [direct], negative)).toEqual([]);
    expect(state.sourceScreenRejections ?? []).toHaveLength(0);
    expect(negative).toHaveBeenCalledTimes(1);
  });
  it("accepts a redundant taskId only when it exactly matches the trusted source chunk", async () => {
    const state = runtime();
    const model = vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const context = input as Input;
      const output = { evaluations: evaluation(context).evaluations.map((entry, index) => ({ ...entry, taskId: context.chunks[index]!.taskId })) };
      validate(output); return output;
    });
    expect((await screenResearchSources(state, [direct], model)).map(item => item.id)).toEqual([direct.id]);
    expect(model).toHaveBeenCalledTimes(1);
  });
  it.each([{ taskId: "another-task" }, { taskId: 42 }, { taskId: null }, { taskId: undefined },
    { arbitraryField: "unexpected" }, { taskId: "task", arbitraryField: "unexpected" }])("rejects untrusted extra evaluation fields %j", async extra => {
    const model = async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const output = { evaluations: evaluation(input as Input).evaluations.map(entry => ({ ...entry, ...extra })) };
      validate(output); return output;
    };
    await expect(screenResearchSources(runtime(), [direct], model)).rejects.toThrow("RESEARCH_SOURCE_RELEVANCE_INVALID");
  });
  it.each(["unknown-source", "unknown-chunk", "duplicate"])("retains identity and uniqueness checks with task echoes: %s", async invalid => {
    const model = async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const context = input as Input;
      const output = { evaluations: evaluation(context).evaluations.map(entry => ({ ...entry, taskId: "task" })) };
      if (invalid === "unknown-source") output.evaluations[0]!.sourceId = "unknown";
      if (invalid === "unknown-chunk") output.evaluations[0]!.chunkId = "unknown";
      if (invalid === "duplicate") output.evaluations.push(output.evaluations[0]!);
      validate(output); return output;
    };
    await expect(screenResearchSources(runtime(), [direct], model)).rejects.toThrow("RESEARCH_SOURCE_RELEVANCE_INVALID");
  });
  it("skips all 23 unchanged approvals across the complete task and outline geometry", async () => {
    const state = prepareGeometry(runtime());
    for (const item of state.sources) item.relevanceBasis = relevanceModule.sourceRelevanceBasis(state, item);
    const before = structuredClone(state.sources);
    const model = complete();
    expect(reportQuestions(state.outline)).toHaveLength(32);
    expect(state).not.toHaveProperty("planRevision");
    const screened = await screenResearchSources(state, state.sources, model);
    expect(model).not.toHaveBeenCalled();
    expect(screened).toEqual(before);
    expect(screened).toHaveLength(23);
    expect(state.reportPartial).toBe(false);
    // Genuine input changes invalidate only that approval, not the other 22.
    state.sources[0]!.title += " changed";
    await screenResearchSources(state, state.sources, model);
    expect(model).toHaveBeenCalledTimes(1);
  });
  it("records a rejected supplier batch without calling it irrelevant and keeps healthy sources", async () => {
    const state=runtime(); state.sources=Array.from({length:9},(_,i)=>source(`s${i}`,direct.content));
    let rejectedCalls=0;
    const model=Object.assign(async(_system:string,input:unknown,validate:(output:unknown)=>void)=>{
      const context=input as Input;
      if(context.chunks.some(chunk=>chunk.sourceId==='s0')){rejectedCalls++;throw new ModelCallError("MODEL_CALL_FAILED","HTTP 400",undefined,undefined,"content-policy");}
      const output=evaluation(context);validate(output);return output;
    },{configurationIdentity:"test-config"});
    const result=await screenResearchSources(state,state.sources,model);
    expect(result.map(source=>source.id)).toEqual(['s8']);
    expect(state.sourceScreenRejections?.[0]).toMatchObject({reason:"batch_provider_content_rejected",sourceIds:state.sources.slice(0,8).map(s=>s.id)});
    await screenResearchSources(state,state.sources,model);
    expect(rejectedCalls).toBe(1);
    expect(state.sourceScreenRejections).toHaveLength(1);
  });
  it("does not treat other model or persistence failures as supplier rejection", async()=>{
    const state=runtime();const error=new ModelCallError("MODEL_CALL_FAILED","HTTP 400");
    await expect(screenResearchSources(state,[direct],async()=>{throw error;})).rejects.toBe(error);
    expect(state.sourceScreenRejections).toBeUndefined();
  });
  it("does not approve rejected sources or cache them as validated irrelevant", async()=>{
    const state=runtime();state.sources=[direct];const negativeCache=new NegativeSourceScreenCache();vi.spyOn(negativeCache,"remember");
    const result=await screenResearchSources(state,state.sources,async()=>{throw new ModelCallError("MODEL_CALL_FAILED","HTTP 400",undefined,undefined,"content-policy");},{negativeCache});
    expect(result).toEqual([]);expect(negativeCache.remember).not.toHaveBeenCalled();
    expect(PersistedResearchRuntimeSchema.parse(JSON.parse(JSON.stringify(state))).sourceScreenRejections).toHaveLength(1);
  });
  it("caches the actual rejected repair payload without skipping the unrefused initial request", async()=>{
    const state=runtime();state.sources=[direct];let calls=0;
    const model=Object.assign(async(_system:string,input:unknown,validate:(output:unknown)=>void)=>{
      calls++;const context=input as Input & {repair?:unknown};
      if(context.repair) throw new ModelCallError("MODEL_CALL_FAILED","HTTP 400",undefined,undefined,"content-policy");
      const output=evaluation(context);output.evaluations[0]!.matches[0]!.quote="fabricated";
      validate(output);return output;
    },{configurationIdentity:"same"});
    expect(await screenResearchSources(state,state.sources,model)).toEqual([]);
    expect(await screenResearchSources(state,state.sources,model)).toEqual([]);
    expect(calls).toBe(3);
  });
  it("persists Chinese presentation without rewriting original evidence", async () => {
    const presentation = { title: "电竞商业模式", summary: "说明赛事赞助和版权收入。" };
    const result = await screenResearchSources(runtime(), [direct], async (_system, input, validate) => {
      const output = evaluation(input as Input);
      const localized = { evaluations: output.evaluations.map((entry) => ({ ...entry, presentation })) };
      validate(localized); return localized;
    });
    expect(result[0]).toMatchObject({ title: direct.title, content: direct.content, url: direct.url, presentation });
    expect(direct).not.toHaveProperty("presentation");
  });
  it("screens mixed results using the full-stack HTTP provider double's scoped response", async () => {
    const result = await screenResearchSources(runtime(), [direct, { ...car, content: "Controlled unrelated vehicle inventory: Acura cars available for sale." }], async (system, context, validate) => {
      const value = JSON.parse(guidedResearchReply(`You are a research assistant. ${system}`, JSON.stringify(context))!);
      validate(value); return value;
    });
    expect(result.map((source) => source.id)).toEqual([direct.id]);
  });
  it("keeps grounded direct and competitor context, removes unrelated results before publication", async () => {
    const state = runtime(); const model = complete();
    const result = await screenResearchSources(state, [direct, context, car], model);
    expect(result.map((item) => item.id)).toEqual(["kpl", "competitor"]);
    expect(result.every((item) => /^[a-f0-9]{64}$/.test(item.relevanceBasis!))).toBe(true);
    expect(model.mock.calls[0]![1]).toMatchObject({ researchStage: "source_relevance", brief: session.brief, tasks: [{ query: "王者荣耀 KPL 商业模式" }] });
    expect(direct).not.toHaveProperty("relevanceBasis");
    expect(state.sources).toEqual([]);
  });

  it("reuses persisted approval only for the same subject, outline and source content", async () => {
    const state = runtime(); const model = complete();
    const approved = await screenResearchSources(state, [direct], model);
    await screenResearchSources(state, approved, model);
    expect(model).toHaveBeenCalledTimes(1);
    const changed = { ...approved[0]!, content: car.content };
    expect(await screenResearchSources(state, [changed], model)).toEqual([]);
    state.brief = { ...state.brief, topic: "新主题" };
    await screenResearchSources(state, approved, model);
    state.outline[0]!.questions = ["新的研究问题？"];
    await screenResearchSources(state, approved, model);
    expect(model).toHaveBeenCalledTimes(4);
  });

  it("preserves explicit user additions and exclusions without silently resurrecting them", async () => {
    const model = complete();
    const sources = [{ ...car, addedByUser: true }, { ...direct, decision: "excluded" as const }];
    expect(await screenResearchSources(runtime(), sources, model)).toEqual(sources);
    expect(model).not.toHaveBeenCalled();
  });

  it.each(["quote", "question", "duplicate", "missing", "contradiction"])("fails closed after one bounded repair of invalid %s evaluations", async (kind) => {
    const state = runtime();
    const model = vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const output = evaluation(input as Input);
      const entry = output.evaluations[0]!;
      if (kind === "quote") entry.matches[0]!.quote = "not in source";
      if (kind === "question") entry.matches[0]!.questionId = "invented";
      if (kind === "duplicate") output.evaluations[1] = entry;
      if (kind === "missing") output.evaluations.pop();
      if (kind === "contradiction") entry.irrelevant = true;
      validate(output); return output;
    });
    await expect(screenResearchSources(state, [direct, context], model)).rejects.toMatchObject({ reasonCode: "RESEARCH_SOURCE_RELEVANCE_INVALID" });
    expect(model).toHaveBeenCalledTimes(2);
    expect(model.mock.calls[1]![1]).toHaveProperty("repair");
    expect(state.sources).toEqual([]);
  });

  it("does not retry provider/store failures even with the same public reason code", async () => {
    const model = vi.fn(async () => { throw new ResearchRuntimeError("RESEARCH_SOURCE_RELEVANCE_INVALID"); });
    await expect(screenResearchSources(runtime(), [direct], model)).rejects.toThrow();
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("evaluates later chunks and publishes nothing if a later batch fails", async () => {
    const state = runtime(); const long = source("long", "x".repeat(24000) + direct.content);
    const model = vi.fn(async (_system: string, input: unknown, validate: (output: unknown) => void) => {
      const batch = input as Input;
      if (chunkText(batch.chunks[0]!) === direct.content) throw new Error("provider unavailable");
      const output = evaluation(batch); validate(output); return output;
    });
    await expect(screenResearchSources(state, [long], model)).rejects.toThrow("provider unavailable");
    expect(model).toHaveBeenCalledTimes(2);
    expect(state.sources).toEqual([]);
    expect(long.relevanceBasis).toBeUndefined();
  });
});

function serviceFixture(hits: typeof direct[], malformed = false, seed = runtime(), rejectTask?: string) {
  let state = seed;
  const writes: ResearchRuntime[] = [];
  const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => { state.version++; return { state: structuredClone(state), replay: false }; }, write: async (_actor, _request, next) => { state = structuredClone(next); writes.push(structuredClone(next)); } };
  const model = { complete: vi.fn(async (input: { user: string }) => {
    const context = JSON.parse(input.user);
    if (context.researchStage !== "source_relevance") throw new Error("report provider unavailable");
    const output = evaluation(context);
    for (const entry of output.evaluations) if (context.chunks.find((chunk: Input["chunks"][number]) => chunk.chunkId === entry.chunkId)?.taskId === rejectTask) { entry.irrelevant = true; entry.matches = []; }
    return { text: JSON.stringify(malformed ? {} : output) };
  }) };
  const search = vi.fn(async (_query: string) => hits.map(({ title, url, content }) => ({ title, url, content })));
  const dispatchModel = { complete: (input: { user: string }) => {
    const context = JSON.parse(input.user);
    return context.researchStage === "search_recovery" ? Promise.resolve({ text: JSON.stringify({ queries: [context.task.query] }) }) : model.complete(input);
  } };
  const service = new GuidedRuntimeService(store, dispatchModel, { search }, { provider: "test", id: "test" });
  const actor = { orgId: toOrgId("relevance-org"), userId: "owner", sessionId: session.sessionId };
  return { model, search, writes,
    report: () => service.execute(actor, session, { node: "report", action: "generate", sessionId: session.sessionId, requestId: "report", expectedVersion: state.version }),
    run: (action: "start" | "retry" = "start") => service.execute(actor, session, { node: "research", action, sessionId: session.sessionId, requestId: action, expectedVersion: state.version }) };
}
describe("research runtime source publication", () => {
  it("does not attribute a different task's historical rejection to a current valid no-match", async () => {
    const seed = runtime(); seed.currentNode = "report"; seed.availableNodes.push("report");
    seed.tasks[0]!.id = "task-current"; seed.tasks[0]!.status = "succeeded";
    seed.sources = [{ ...direct, taskId: "task-current" }];
    seed.sourceScreenRejections = [{ batchIndex: 0, sourceIds: [direct.id], questionIds: ["old-question"], reason: "batch_provider_content_rejected", requestBasis: "a".repeat(64),
      chunks: [{ sourceId: direct.id, chunkId: JSON.stringify([direct.id, "task-old", 0]), contentHash: createHash("sha256").update(direct.content).digest("hex") }] }];
    const f = serviceFixture([], false, seed, "task-current");
    const result = await f.report();
    expect(result.tasks[0]!.status).toBe("failed");
    expect(result.tasks[0]!.errorCode).toBe("RESEARCH_SEARCH_NO_RELEVANT_SOURCES");
    expect(result.sourceScreenRejections?.[0]?.chunks[0]?.chunkId).toBe(JSON.stringify([direct.id, "task-old", 0]));
  });
  it("retries old succeeded tasks whose only source was rejected during migration", async () => {
    const seed = runtime(); seed.sources = [car]; seed.tasks[0]!.status = "succeeded";
    const f = serviceFixture([direct], false, seed); const result = await f.run();
    expect(f.search).toHaveBeenCalledTimes(1);
    expect(result.errorCode).toBeNull();
    expect(result.sources.map((item) => item.url)).toEqual([direct.url]);
    expect(f.writes.some((state) => state.tasks[0]!.status === "failed" && state.tasks[0]!.errorCode === "RESEARCH_SEARCH_NO_RELEVANT_SOURCES")).toBe(true);
  });
  it("preserves partial-report consent when legacy source review removes irrelevant material", async () => {
    const seed = runtime(); seed.currentNode = "report"; seed.availableNodes.push("report"); seed.reportPartial = true;
    seed.tasks[0]!.status = "succeeded";
    seed.tasks.push({ ...seed.tasks[0]!, id: "failed", status: "failed", errorCode: "RESEARCH_SEARCH_UNAVAILABLE" });
    seed.sources = [direct, car];
    const f = serviceFixture([], false, seed); const result = await f.report();
    expect(result.errorCode).not.toBe("RESEARCH_TASKS_INCOMPLETE");
    expect(result.reportPartial).toBe(true);
    expect(result.currentNode).toBe("report");
    expect(result.availableNodes).toContain("report");
    expect(f.writes.some((state) => state.sources.length === 1 && state.currentNode === "report" && state.reportPartial)).toBe(true);
    expect(result.sources.map((item) => item.id)).toEqual([direct.id]);
    expect(f.model.complete.mock.calls.some(([input]) => JSON.parse(input.user).reportStage === "evidence")).toBe(true);
  });
  it("never persists raw unrelated search hits as accepted", async () => {
    const f = serviceFixture([direct, car]); const result = await f.run();
    expect(result.errorCode).toBeNull();
    expect(result.sources.map((item) => item.url)).toEqual([direct.url]);
    expect(f.writes.every((state) => state.sources.every((item) => item.url !== car.url))).toBe(true);
  });
  it.each([false, true])("empty relevance or invalid assessment keeps the task retryable (invalid=%s)", async (malformed) => {
    const f = serviceFixture(malformed ? [direct] : [car], malformed); const result = await f.run();
    expect(result.errorCode).toBe("RESEARCH_SEARCH_PARTIAL_FAILURE");
    expect(result.tasks[0]).toMatchObject({ status: "failed", errorCode: malformed ? "RESEARCH_SOURCE_RELEVANCE_INVALID" : "RESEARCH_SEARCH_NO_RELEVANT_SOURCES" });
    expect(result.sources).toEqual([]);
    expect(f.writes.every((state) => state.sources.length === 0)).toBe(true);
  });
});

function twoTasks() {
  const state = runtime();
  state.outline.push({ id: "retention", title: "留存", questions: ["王者荣耀玩家留存的证据是什么？"], enabled: true, order: 1 });
  state.tasks.push({ ...state.tasks[0]!, id: "b", sectionId: "retention", query: "王者荣耀 留存 数据", objective: "验证玩家留存" });
  return state;
}
describe("task-scoped relevance and cache", () => {
  it("rejects a model matching a different chapter even when that question exists", async () => {
    const state = twoTasks();
    const shared = { ...direct, taskIds: ["task", "b"] };
    const model = vi.fn(async (_system: string, input: unknown, validate: (value: unknown) => void) => {
      const context = input as Input; const output = evaluation(context);
      const other = context.chunks.find((chunk) => chunk.taskId === "b")!;
      output.evaluations.find((entry) => entry.chunkId === other.chunkId)!.matches[0]!.questionId = context.chunks.find((chunk) => chunk.taskId === "task")!.questionIds[0]!;
      validate(output); return output;
    });
    await expect(screenResearchSources(state, [shared], model)).rejects.toMatchObject({ reasonCode: "RESEARCH_SOURCE_RELEVANCE_INVALID" });
    expect(model).toHaveBeenCalledTimes(2);
  });
  it("cannot use a cached A result to complete B, and retries B without losing A", async () => {
    const f = serviceFixture([direct], false, twoTasks(), "b");
    const result = await f.run();
    expect(result.tasks.map((task) => task.status)).toEqual(["succeeded", "failed"]);
    expect(result.tasks[1]!.errorCode).toBe("RESEARCH_SEARCH_NO_RELEVANT_SOURCES");
    expect(result.sources[0]!.taskIds).toEqual(["task"]);
    expect(f.model.complete.mock.calls.map(([input]) => JSON.parse(input.user).chunks[0].taskId)).toEqual(["task", "b"]);
    const retried = await f.run("retry");
    expect(f.search.mock.calls.map(([query]) => query)).toEqual(["王者荣耀 KPL 商业模式", "王者荣耀 留存 数据"]);
    expect(retried.tasks.map((task) => task.status)).toEqual(["succeeded", "failed"]);
    expect(retried.sources[0]!.taskIds).toEqual(["task"]);
  });
  it("removes legacy B associations and primary taskId while retaining A and making B retryable", async () => {
    const seed = twoTasks(); seed.tasks.forEach((task) => { task.status = "succeeded"; });
    seed.sources = [{ ...direct, taskId: "b", taskIds: ["b", "task"] }];
    const f = serviceFixture([direct], false, seed, "b"); const result = await f.run();
    expect(result.sources[0]).toMatchObject({ taskId: "task", taskIds: ["task"] });
    expect(result.tasks.map((task) => task.status)).toEqual(["succeeded", "failed"]);
    expect(f.search).toHaveBeenCalledTimes(1);
    expect(f.writes.some((state) => state.sources.length === 1 && state.sources[0]!.taskId === "task" && state.tasks[1]!.status === "failed")).toBe(true);
  });
  it("rechecks changed task objectives even when the source and outline are unchanged", async () => {
    const state = runtime(); const model = complete(); const approved = await screenResearchSources(state, [direct], model);
    state.tasks[0]!.objective = "核对赞助收入的精确数据";
    await screenResearchSources(state, approved, model);
    expect(model).toHaveBeenCalledTimes(2);
  });
  it("does not turn manual or excluded sources into automatic proof for another task", async () => {
    const seed = twoTasks(); seed.tasks[0]!.status = "succeeded";
    seed.sources = [{ ...direct, addedByUser: true }];
    const f = serviceFixture([direct], false, seed, "b"); const result = await f.run();
    expect(result.tasks[1]!.status).toBe("failed");
    expect(result.sources[0]).toMatchObject({ addedByUser: true, taskId: "task" });
    expect(result.sources[0]!.taskIds ?? []).not.toContain("b");
    const excluded = runtime(); excluded.sources = [{ ...direct, decision: "excluded" }];
    const removed = serviceFixture([direct], false, excluded); const next = await removed.run();
    expect(next.sources[0]!.decision).toBe("excluded");
    expect(next.tasks[0]!.status).toBe("failed");
    expect(removed.model.complete).not.toHaveBeenCalled();
  });
});


describe("actionable source output repair", () => {
  it.each(["json", "schema", "semantic"])("repairs %s output during a 43-source legacy review", async (kind) => {
    const seed = runtime(); seed.tasks[0]!.status = "succeeded";
    seed.sources = Array.from({ length: 43 }, (_, i) => source(`legacy-${i}`, direct.content));
    const f = serviceFixture([], false, seed);
    f.model.complete.mockImplementationOnce(async ({ user }) => {
      const value = evaluation(JSON.parse(user));
      if (kind === "json") return { text: '{"evaluations":[' };
      if (kind === "schema") return { text: JSON.stringify({ evaluations: value.evaluations.map(({ matches: _matches, ...entry }) => entry) }) };
      const entry = value.evaluations[0]!;
      entry.irrelevant = true;
      entry.matches[0]!.questionId = "wrong-chapter";
      entry.matches[0]!.quote = "fabricated quotation";
      return { text: JSON.stringify(value) };
    });
    const result = await f.run();
    expect(result.errorCode).toBeNull();
    expect(result.sources).toHaveLength(43);
    expect(result.sources.every((item) => item.relevanceBasis)).toBe(true);
    expect(f.search).not.toHaveBeenCalled();
    const repair = f.model.complete.mock.calls.map(([input]) => JSON.parse(input.user).repair).find(Boolean);
    expect(repair.previousOutput).toBeTruthy();
    if (kind === "json") expect(repair.issues).toContainEqual(expect.objectContaining({ code: "invalid_json" }));
    if (kind === "schema") expect(repair.issues).toContainEqual(expect.objectContaining({ path: ["evaluations", 0, "matches"] }));
    if (kind === "semantic") expect(repair.issues.map((issue: { code: string }) => issue.code)).toEqual(expect.arrayContaining(["task_question", "verbatim_quote", "contradiction"]));
    expect(f.model.complete).toHaveBeenCalledTimes(7); // six batches plus exactly one repair
  });

  it("repairs malformed evaluation of new search hits without repeating search", async () => {
    const f = serviceFixture([direct, car]);
    f.model.complete.mockImplementationOnce(async () => ({ text: '{"evaluations":[' }));
    const result = await f.run();
    expect(result.errorCode).toBeNull();
    expect(f.search).toHaveBeenCalledTimes(1);
    expect(f.model.complete).toHaveBeenCalledTimes(2);
    expect(result.sources.map((source) => source.url)).toEqual([direct.url]);
    expect(result.tasks[0]!.status).toBe("succeeded");
  });

  it("discards exhausted invalid legacy sources and continues their task recovery", async () => {
    const seed = runtime(); seed.sources = [direct]; seed.tasks[0]!.status = "succeeded";
    const f = serviceFixture([], false, seed);
    f.model.complete.mockImplementation(async () => ({ text: '{"evaluations":[' }));
    const result = await f.run();
    expect(result.errorCode).toBe("RESEARCH_SEARCH_PARTIAL_FAILURE");
    expect(f.model.complete).toHaveBeenCalledTimes(2);
    expect(f.search).toHaveBeenCalledTimes(1);
    expect(result.sources).toEqual([]);
    expect(f.writes.every((item) => item.sources.every((source) => !source.relevanceBasis))).toBe(true);
  });

  it("bounds diagnostic feedback for oversized untrusted output keys", async () => {
    const seed = runtime(); seed.sources = [direct]; seed.tasks[0]!.status = "succeeded";
    const f = serviceFixture([], false, seed);
    f.model.complete.mockImplementationOnce(async () => ({ text: JSON.stringify({ ["x".repeat(50000)]: true }) }));
    const result = await f.run();
    expect(result.errorCode).toBeNull();
    const repair = f.model.complete.mock.calls.map(([input]) => JSON.parse(input.user).repair).find(Boolean);
    expect(JSON.stringify(repair.issues).length).toBeLessThan(16000);
    expect(repair.issues.every((issue: { message: string }) => issue.message.length <= 320)).toBe(true);
    expect(repair.previousOutput.length).toBeLessThanOrEqual(24000);
  });

  it("continues a legacy-source retry with validated batches when a later batch exhausts repair", async () => {
    const seed = runtime(); seed.tasks[0]!.status = "succeeded";
    seed.sources = Array.from({ length: 9 }, (_, i) => source(`legacy-${i}`, direct.content));
    const f = serviceFixture([], false, seed);
    f.model.complete.mockImplementation(async ({ user }) => {
      const context = JSON.parse(user);
      return { text: context.chunks.some((chunk: Input["chunks"][number]) => chunk.sourceId === "legacy-8") ? '{"evaluations":[' : JSON.stringify(evaluation(context)) };
    });
    const result = await f.run();
    expect(result.errorCode).toBeNull();
    expect(f.model.complete).toHaveBeenCalledTimes(3);
    expect(f.search).not.toHaveBeenCalled();
    expect(result.sources.map(item => item.id)).toEqual(seed.sources.slice(0, 8).map(item => item.id));
    expect(result.sources.every(item => item.relevanceBasis)).toBe(true);
    expect(f.writes.some(state => state.sources.length === 8 && state.sources.every(item => item.relevanceBasis))).toBe(true);
    const resumed = serviceFixture([], false, result);
    expect((await resumed.run("retry")).errorCode).toBeNull();
    expect(resumed.model.complete).not.toHaveBeenCalled();
  });

  it("does not treat provider SyntaxError as malformed model output", async () => {
    const seed = runtime(); seed.sources = [direct]; seed.tasks[0]!.status = "succeeded";
    const f = serviceFixture([], false, seed);
    f.model.complete.mockImplementation(async () => { throw new SyntaxError("provider failure"); });
    const result = await f.run();
    expect(result.errorCode).toBe("RESEARCH_WORKFLOW_UNAVAILABLE");
    expect(f.model.complete).toHaveBeenCalledTimes(1);
    expect(f.search).not.toHaveBeenCalled();
  });
});

it("reevaluates retrieved facts against replacement chapter questions instead of deleting unexamined sources (#5081)", async () => {
  const state = runtime(); state.outline[0]!.id = "replacement";
  const model = complete(); const excluded = { ...context, decision: "excluded" as const };
  const result = await screenResearchSources(state, [direct, car, excluded], model);
  expect(model).toHaveBeenCalled();
  expect(result.map((item) => item.id)).toEqual([direct.id, excluded.id]);
  const input = model.mock.calls[0]![1] as Input;
  expect(input.chunks.every((chunk) => chunk.questionIds.length > 0)).toBe(true);
  expect(input.questions.every((question) => question.sectionId === "replacement")).toBe(true);
  expect(result[0]!.content).toBe(direct.content);
});


describe("bounded source screening batch work", () => {
  const batches = () => Array.from({ length: 4 }, (_, i) => source(`batch-${i}`, String(i).repeat(24000)));
  it("computes the same four batches with peak two and two waves of fixed work", async () => {
    vi.useFakeTimers();
    try {
      let active = 0, peak = 0, calls = 0;
      const model = async (_system: string, input: unknown, validate: (value: unknown) => void) => {
        calls++; active++; peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 40));
        const value = evaluation(input as Input); validate(value); active--; return value;
      };
      const start = Date.now();
      const operation = screenResearchSources(runtime(), batches(), model);
      await vi.runAllTimersAsync();
      const concurrent = await operation;
      expect(concurrent).toHaveLength(4);
      expect(calls).toBe(4); expect(peak).toBe(2); expect(Date.now() - start).toBe(80);
      // Equal-work serial provider control: same four inputs, validator and outputs.
      active = 0; peak = 0; calls = 0;
      let lane = Promise.resolve(); const serialStart = Date.now();
      const serialOperation = screenResearchSources(runtime(), batches(), (system, input, validate) => {
        const next = lane.then(() => model(system, input, validate));
        lane = next.then(() => undefined); return next;
      });
      await vi.runAllTimersAsync();
      expect(await serialOperation).toEqual(concurrent);
      expect(calls).toBe(4); expect(peak).toBe(1); expect(Date.now() - serialStart).toBe(160);
    } finally { vi.useRealTimers(); }
  });
  it("merges reverse completions in original batch order including shared-source task identities and presentation", async () => {
    vi.useFakeTimers();
    try {
      const state = runtime(); state.tasks.push({ ...state.tasks[0]!, id: "task2" });
      const shared = { ...source("shared", "x".repeat(24000)), taskIds: ["task", "task2"] };
      const result = screenResearchSources(state, [shared], async (_system, input, validate) => {
        const batch = input as Input; const first = batch.chunks[0]!.taskId === "task";
        await new Promise(resolve => setTimeout(resolve, first ? 40 : 10));
        const value = { evaluations: evaluation(batch).evaluations.map(entry => ({ ...entry, presentation: { title: first ? "first" : "second", summary: "valid summary" } })) };
        validate(value); return value;
      });
      await vi.runAllTimersAsync();
      expect((await result)[0]).toMatchObject({ taskId: "task", taskIds: ["task", "task2"], presentation: { title: "first" } });
    } finally { vi.useRealTimers(); }
  });
  it("stops dispatch and partner repair on terminal failure, drains the active callback and preserves error identity", async () => {
    vi.useFakeTimers();
    try {
      const failure = new Error("original transport failure");
      const sources = batches(); const before = structuredClone(sources); let calls = 0, active = 0;
      const operation = screenResearchSources(runtime(), sources, async (_system, input, validate) => {
        const index = calls++; active++;
        await new Promise(resolve => setTimeout(resolve, index === 0 ? 10 : 40));
        active--;
        if (index === 0) throw failure;
        validate({}); return {};
      });
      const settled = operation.then(() => ({ error: null }), error => ({ error }));
      await vi.advanceTimersByTimeAsync(10);
      expect(active).toBe(1);
      let returned = false; void settled.then(() => { returned = true; }); await Promise.resolve(); expect(returned).toBe(false);
      await vi.runAllTimersAsync();
      expect((await settled).error).toBe(failure); expect(calls).toBe(2); expect(active).toBe(0); expect(sources).toEqual(before);
    } finally { vi.useRealTimers(); }
  });
  it("serializes service attempt admission writes while two source models are in flight", async () => {
    vi.useFakeTimers();
    try {
      const state = runtime(); state.sources = batches(); state.tasks[0]!.status = "succeeded";
      let writing = 0, peakWrites = 0, active = 0, peakModels = 0; const snapshots: ResearchRuntime[] = [];
      const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => ({ state: structuredClone(state), replay: false }), write: async (_actor, _id, value) => {
        writing++; peakWrites = Math.max(peakWrites, writing); await new Promise(resolve => setTimeout(resolve, 5)); snapshots.push(structuredClone(value)); writing--;
      } };
      const model = { complete: async (input: { user: string }) => {
        const context = JSON.parse(input.user); if (context.researchStage !== "source_relevance") throw new Error("stop after screening");
        active++; peakModels = Math.max(peakModels, active); await new Promise(resolve => setTimeout(resolve, 40)); active--;
        return { text: JSON.stringify(evaluation(context)) };
      } };
      const service = new GuidedRuntimeService(store, model, { search: async () => [] }, { provider: "test", id: "test" });
      const operation = service.execute({ sessionId: session.sessionId, orgId: toOrgId("org"), userId: "user" }, session,
        { sessionId: session.sessionId, requestId: "concurrent", node: "research", action: "complete", expectedVersion: 0 });
      await vi.runAllTimersAsync(); await operation;
      expect(peakWrites).toBe(1); expect(peakModels).toBe(2); expect(active).toBe(0);
      expect(snapshots.some(snapshot => snapshot.modelCalls.length >= 2)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("does not repair a slow malformed first batch after its partner fatally fails", async () => {
    vi.useFakeTimers();
    try {
      const failure = new Error("partner fatal"); let calls = 0;
      const operation = screenResearchSources(runtime(), batches(), async (_system, _input, validate) => {
        const index = calls++; await new Promise(resolve => setTimeout(resolve, index === 0 ? 40 : 10));
        if (index === 1) throw failure;
        validate({}); return {};
      });
      const outcome = operation.catch(error => error); await vi.runAllTimersAsync();
      expect(await outcome).toBe(failure); expect(calls).toBe(2);
    } finally { vi.useRealTimers(); }
  });
  it("does not start either provider when serialized pre-call persistence fails", async () => {
    const state = runtime(); state.sources = batches(); state.tasks[0]!.status = "succeeded";
    const failure = new Error("attempt persistence failed"); let writes = 0;
    const model = { complete: vi.fn(async () => ({ text: "{}" })) };
    const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => ({ state: structuredClone(state), replay: false }),
      write: async () => { if (++writes === 1) throw failure; } };
    const service = new GuidedRuntimeService(store, model, { search: async () => [] }, { provider: "test", id: "test" });
    const result = await service.execute({ sessionId: session.sessionId, orgId: toOrgId("org"), userId: "user" }, session,
      { sessionId: session.sessionId, requestId: "write-failure", node: "research", action: "complete", expectedVersion: 0 });
    expect(result.errorCode).toBe("RESEARCH_WORKFLOW_UNAVAILABLE"); expect(model.complete).not.toHaveBeenCalled();
    expect(result.sources).toEqual(state.sources); expect(result.modelCalls).toHaveLength(1);
  });
  it("bounds each report preparation model call, stops queued calls, and ignores late pure provider results", async () => {
    vi.useFakeTimers();
    try {
      const state = runtime(); state.currentNode = "report"; state.availableNodes.push("report"); state.sources = batches(); state.tasks[0]!.status = "succeeded";
      const late: (() => void)[] = []; const signals: AbortSignal[] = [];
      const model = { complete: vi.fn(async (input: { user: string; signal?: AbortSignal }) => {
        signals.push(input.signal!); const context = JSON.parse(input.user);
        return new Promise<{ text: string }>(resolve => late.push(() => resolve({ text: JSON.stringify(evaluation(context)) })));
      }) };
      const snapshots: ResearchRuntime[] = [];
      const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => ({ state: structuredClone(state), replay: false }), write: async (_actor, _id, value) => { snapshots.push(structuredClone(value)); } };
      const service = new GuidedRuntimeService(store, model, { search: async () => [] }, { provider: "test", id: "test" });
      const operation = service.execute({ sessionId: session.sessionId, orgId: toOrgId("org"), userId: "user" }, session,
        { sessionId: session.sessionId, requestId: "budget", node: "report", action: "generate", expectedVersion: 0 });
      await vi.advanceTimersByTimeAsync(90000); const result = await operation;
      expect(result.errorCode).toBe("RESEARCH_REPORT_MODEL_TIME_BUDGET_EXCEEDED"); expect(result.busy).toBe(false);
      expect(model.complete).toHaveBeenCalledTimes(2); expect(signals.every(signal => signal.aborted)).toBe(true);
      const writes = snapshots.length, before = structuredClone(result); late.forEach(resolve => resolve()); await vi.runAllTimersAsync();
      expect(snapshots).toHaveLength(writes); expect(result).toEqual(before); expect(result.sources).toEqual(state.sources);
    } finally { vi.useRealTimers(); }
  });
  it("finishes source preparation after more than 600s of individually bounded relevance calls", async () => {
    vi.useFakeTimers();
    try {
      const state = runtime(); state.currentNode = "report"; state.availableNodes.push("report"); state.tasks[0]!.status = "succeeded";
      state.sources = Array.from({ length: 24 }, (_, index) => source(`long-${index}`, `${index} evidence `.repeat(2000)));
      const inputs: Record<string, unknown>[] = [], writes: ResearchRuntime[] = [];
      const model = { complete: async (input: { user: string }) => {
        const context = JSON.parse(input.user); inputs.push(context);
        if (context.researchStage !== "source_relevance") throw new ResearchRuntimeError("RESEARCH_REPORT_EVIDENCE_INVALID");
        await new Promise(resolve => setTimeout(resolve, 60000)); return { text: JSON.stringify(evaluation(context)) };
      } };
      const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => ({ state: structuredClone(state), replay: false }), write: async (_a, _r, next) => { writes.push(structuredClone(next)); } };
      const service = new GuidedRuntimeService(store, model, { search: async () => [], read: async url => ({ text: state.sources.find(source => source.url === url)!.content, contentKind: "text", truncated: false }) }, { provider: "test", id: "test" });
      const started = Date.now(), operation = service.execute({ sessionId: session.sessionId, orgId: toOrgId("org"), userId: "user" }, session,
        { sessionId: session.sessionId, requestId: "long-preparation", node: "report", action: "generate", expectedVersion: 0 });
      await vi.runAllTimersAsync(); const result = await operation;
      expect(Date.now() - started).toBeGreaterThan(600000);
      expect(result.errorCode).not.toBe("RESEARCH_REPORT_PREPARATION_TIME_BUDGET_EXCEEDED");
      expect(writes.some(write => write.activity?.some(event => event.stage === "reading" && event.status === "succeeded"))).toBe(true);
      expect(inputs.some(input => input.reportStage === "evidence")).toBe(true);
      expect(result.completed).toBe(false); // Controlled evidence failure still cannot promote a report.
    } finally { vi.useRealTimers(); }
  });

  it("keeps report preparation alive while admission persistence exceeds the old round deadline", async () => {
    vi.useFakeTimers();
    try {
      const state = runtime(); state.currentNode = "report"; state.availableNodes.push("report"); state.sources = batches(); state.tasks[0]!.status = "succeeded";
      let writes = 0;
      const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => ({ state: structuredClone(state), replay: false }), write: async () => { if (++writes === 2) await new Promise(resolve => setTimeout(resolve, 200000)); } };
      const model = { complete: vi.fn(async () => ({ text: "{}" })) };
      const service = new GuidedRuntimeService(store, model, { search: async () => [] }, { provider: "test", id: "test" });
      const operation = service.execute({ sessionId: session.sessionId, orgId: toOrgId("org"), userId: "user" }, session,
        { sessionId: session.sessionId, requestId: "admission-budget", node: "report", action: "generate", expectedVersion: 0 });
      await vi.runAllTimersAsync(); const result = await operation;
      expect(result.errorCode).toBe("RESEARCH_TASKS_INCOMPLETE"); expect(result.sources).toEqual([]); expect(model.complete).toHaveBeenCalled();
      expect(result.modelCalls.length).toBeGreaterThan(0); const savedWrites = writes; await vi.runAllTimersAsync(); expect(writes).toBe(savedWrites);
    } finally { vi.useRealTimers(); }
  });

  it("does not parse or mark a late valid provider success after its partner terminally fails", async () => {
    vi.useFakeTimers();
    const parser = vi.spyOn(relevanceModule, "parseSourceRelevanceJson");
    try {
      const state = runtime(); state.sources = batches(); state.tasks[0]!.status = "succeeded";
      let calls = 0;
      const model = { complete: async (input: { user: string }) => {
        const index = calls++; await new Promise(resolve => setTimeout(resolve, index === 0 ? 10 : 40));
        if (index === 0) throw new ResearchRuntimeError("RESEARCH_SEARCH_UNAVAILABLE");
        return { text: JSON.stringify(evaluation(JSON.parse(input.user))) };
      } };
      const snapshots: ResearchRuntime[] = [];
      const store: GuidedRuntimeStore = { read: async () => structuredClone(state), claim: async () => ({ state: structuredClone(state), replay: false }),
        write: async (_actor, _id, value) => { snapshots.push(structuredClone(value)); } };
      const service = new GuidedRuntimeService(store, model, { search: async () => [] }, { provider: "test", id: "test" });
      const operation = service.execute({ sessionId: session.sessionId, orgId: toOrgId("org"), userId: "user" }, session,
        { sessionId: session.sessionId, requestId: "late-valid", node: "research", action: "complete", expectedVersion: 0 });
      await vi.runAllTimersAsync(); const result = await operation;
      expect(result.errorCode).toBe("RESEARCH_SEARCH_UNAVAILABLE"); expect(calls).toBe(2);
      expect(parser).not.toHaveBeenCalled();
      expect(result.modelCalls.map(call => call.status)).toEqual(["failed", "failed"]);
      expect(result.sources).toEqual(state.sources); const writes = snapshots.length; await vi.runAllTimersAsync(); expect(snapshots).toHaveLength(writes);
    } finally { parser.mockRestore(); vi.useRealTimers(); }
  });

});

it.each([false, true])("rejects evidence that answers only a sibling of the task's confirmed question (adaptive=%s)", async (adaptive) => {
  const state = runtime(); state.outline[0]!.questions = ["赛事收入来自哪里？", "玩家留存如何？"];
  const questions = reportQuestions(state.outline);
  state.tasks = questions.map((question, index) => ({ ...state.tasks[0]!, id: `precise-${index}`, sectionId: question.sectionId, questionId: question.id, objective: question.question }));
  const candidate = { ...direct, taskId: state.tasks[0]!.id };
  const model = vi.fn(async (_system: string, input: unknown, validate: (value: unknown) => void) => {
    const context = input as Input;
    const output = evaluation(context);
    output.evaluations[0]!.matches[0]!.questionId = questions[1]!.id;
    validate(output); return output;
  });
  await expect(screenResearchSources(state, [candidate], model, { adaptive })).rejects.toMatchObject({ reasonCode: "RESEARCH_SOURCE_RELEVANCE_INVALID" });
  expect(state.tasks.map(task => task.questionId)).toEqual(questions.map(question => question.id));
  expect(model).toHaveBeenCalledTimes(2);
});

it("preserves question identity when task scheduling order differs from outline array order", async () => {
  const state = runtime(); state.outline[0]!.order = 1;
  state.outline.push({ id: "first", title: "优先章节", questions: ["优先问题？"], enabled: true, order: 0 });
  const questions = reportQuestions(state.outline);
  state.tasks = tasksFromConfirmedQuestions(state);
  expect(state.tasks.map(task => task.sectionId)).toEqual(["first", "esports"]);
  for (const task of state.tasks) expect(task).not.toHaveProperty("questionId");
  expect(reportQuestions(state.outline)).toEqual(questions);
  const sources = state.tasks.map((task, index) => ({ ...direct, id: `source-${index}`, taskId: task.id }));
  const result = await screenResearchSources(state, sources, complete());
  expect(result.map(source => source.id)).toEqual(sources.map(source => source.id));
});

describe("pipeline-only adaptive source evidence", () => {
  const block = (text: string) => text + "\n\n" + "z".repeat(6000 - text.length - 2);
  const document = (texts: string[]) => {
    const text = texts.map(block).join("");
    return { ...source("adaptive", "Original search excerpt remains intact."), document: { url: "https://example.org/adaptive", text, contentHash: createHash("sha256").update(text).digest("hex"), retrievedAt: "now", contentKind: "text" as const, truncated: false } };
  };
  const controlled = (accept: (chunk: Input["chunks"][number]) => boolean) => vi.fn(async (_system: string, input: unknown, validate: (value: unknown) => void, check?: () => void) => {
    check?.(); const batch = input as Input;
    const output = { evaluations: batch.chunks.map(chunk => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: !accept(chunk),
      matches: accept(chunk) ? [{ questionId: chunk.questionIds[0]!, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Controlled task-specific evidence.", relevance: "direct" }] : [] })) };
    validate(output); return output;
  });
  it("prioritizes useful original chunks and stops after strict positive evidence without changing document bytes", async () => {
    const texts = Array.from({ length: 10 }, () => "Unrelated filler paragraph."); texts[7] = direct.content;
    const long = document(texts), before = structuredClone(long), model = controlled(chunk => chunkText(chunk).includes("KPL"));
    const result = await screenResearchSources(runtime(), [long], model, { adaptive: true });
    expect(model).toHaveBeenCalledTimes(1);
    expect(JSON.parse((model.mock.calls[0]![1] as Input).chunks[0]!.chunkId)[2]).toBe(42000);
    expect(result[0]!.document).toEqual(before.document); expect(result[0]!.content).toBe(before.content);
    expect(long).toEqual(before);
    expect((model.mock.calls[0]![1] as Input).chunks.every(chunk => long.document.text.includes(chunk.quoteOptions[0]!.text))).toBe(true);
  });
  it("continues the stable original-order fallback to a late positive with its original offset", async () => {
    const texts = Array.from({ length: 10 }, () => "Unrelated filler paragraph."); texts[9] = "FINAL_POSITIVE is supported by this actual excerpt.";
    const long = document(texts), model = controlled(chunk => chunkText(chunk).includes("FINAL_POSITIVE"));
    const result = await screenResearchSources(runtime(), [long], model, { adaptive: true });
    expect(model).toHaveBeenCalledTimes(4); expect(result).toHaveLength(1);
    const last = (model.mock.calls.at(-1)![1] as Input).chunks.find(chunk => chunkText(chunk).includes("FINAL_POSITIVE"))!;
    expect(JSON.parse(last.chunkId)[2]).toBe(54000); expect(long.document.text.includes(last.quoteOptions[0]!.text)).toBe(true);
  });
  it("scans every unmatched chunk before dropping a source and leaves full mode unchanged", async () => {
    const long = document(Array.from({ length: 10 }, () => "Unrelated filler paragraph."));
    const none = controlled(() => false);
    expect(await screenResearchSources(runtime(), [long], none, { adaptive: true })).toEqual([]);
    expect(none.mock.calls.flatMap(call => (call[1] as Input).chunks)).toHaveLength(10);
    const full = controlled(() => true);
    expect(await screenResearchSources(runtime(), [long], full)).toHaveLength(1);
    expect(full).toHaveBeenCalledTimes(3); expect(full.mock.calls.flatMap(call => (call[1] as Input).chunks)).toHaveLength(10);
  });
  it("does not stop another task scope after one task matches a shared source", async () => {
    const state = runtime(); state.tasks.push({ ...state.tasks[0]!, id: "task2", query: "Other task query" });
    const texts = Array.from({ length: 10 }, () => "Unrelated filler paragraph."); texts[0] = "EARLY_A evidence."; texts[9] = "LATE_B evidence.";
    const long = { ...document(texts), taskIds: ["task", "task2"] };
    const model = controlled(chunk => chunkText(chunk).includes(chunk.taskId === "task" ? "EARLY_A" : "LATE_B"));
    const result = await screenResearchSources(state, [long], model, { adaptive: true });
    expect(new Set(result[0]!.taskIds)).toEqual(new Set(["task", "task2"]));
    const seen = model.mock.calls.flatMap(call => (call[1] as Input).chunks);
    expect(seen.filter(chunk => chunk.taskId === "task").length).toBeLessThan(10);
    expect(seen.some(chunk => chunk.taskId === "task2" && JSON.parse(chunk.chunkId)[2] === 54000)).toBe(true);
  });
  it("round-robins sources and fully evaluates an unmatched source rather than publishing raw acceptance", async () => {
    const good = { ...document([direct.content, ...Array.from({ length: 9 }, () => "Unrelated filler paragraph.")]), id: "matched" };
    const bad = { ...document(Array.from({ length: 10 }, () => "Unrelated filler paragraph.")), id: "unmatched" };
    const model = controlled(chunk => chunkText(chunk).includes("KPL"));
    const result = await screenResearchSources(runtime(), [good, bad], model, { adaptive: true });
    expect(result.map(source => source.id)).toEqual(["matched"]);
    expect((model.mock.calls[0]![1] as Input).chunks.slice(0, 2).map(chunk => chunk.sourceId)).toEqual(["matched", "unmatched"]);
    expect(model.mock.calls.flatMap(call => (call[1] as Input).chunks).filter(chunk => chunk.sourceId === "unmatched")).toHaveLength(10);
    expect(bad.decision).toBe("accepted"); // Input intent is immutable; no false user exclusion.
  });
  it("runs at most one local adaptive batch while all-negative scopes continue", async () => {
    const long = document(Array.from({ length: 10 }, () => "Unrelated filler paragraph."));
    const base = controlled(() => false); let active = 0, peak = 0;
    const model = vi.fn(async (...args: Parameters<typeof base>) => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, 2));
      try { return await base(...args); } finally { active--; }
    });
    expect(await screenResearchSources(runtime(), [long], model, { adaptive: true })).toEqual([]);
    expect(model).toHaveBeenCalledTimes(4); expect(peak).toBe(1);
  });
  it.each([false, true])("keeps exact-quote repair bounded to two attempts (permanent=%s)", async permanent => {
    const long = document([direct.content, ...Array.from({ length: 9 }, () => "Unrelated filler paragraph.")]);
    let calls = 0;
    const model = vi.fn(async (_system: string, input: unknown, validate: (value: unknown) => void) => {
      const output = evaluation(input as Input);
      if (++calls === 1 || permanent) output.evaluations[0]!.matches[0]!.quote = "invented text absent from every excerpt";
      validate(output); return output;
    });
    const operation = screenResearchSources(runtime(), [long], model, { adaptive: true });
    if (permanent) await expect(operation).rejects.toMatchObject({ reasonCode: "RESEARCH_SOURCE_RELEVANCE_INVALID" });
    else expect(await operation).toHaveLength(1);
    expect(model).toHaveBeenCalledTimes(2); expect(model.mock.calls[1]![1]).toHaveProperty("repair");
    expect(long).not.toHaveProperty("relevanceBasis");
  });
  it("keeps cached positives unchanged and does not admit another batch after cancellation", async () => {
    const state = runtime(), long = document([direct.content, ...Array.from({ length: 9 }, () => "Unrelated filler paragraph.")]);
    const positive = controlled(chunk => chunkText(chunk).includes("KPL"));
    const approved = await screenResearchSources(state, [long], positive, { adaptive: true });
    expect(await screenResearchSources(state, approved, positive, { adaptive: true })).toEqual(approved);
    expect(positive).toHaveBeenCalledTimes(1);
    const abort = new AbortController(), reason = new Error("cancelled");
    const base = controlled(() => false); let lateReads = 0;
    const cancelled = vi.fn(async (...args: Parameters<typeof base>) => {
      const value = await base(...args); abort.abort(reason);
      return { get evaluations() { lateReads++; return value.evaluations; } };
    });
    await expect(screenResearchSources(state, [long], cancelled, { adaptive: true, signal: abort.signal })).rejects.toBe(reason);
    expect(cancelled).toHaveBeenCalledTimes(1); expect(lateReads).toBe(0);
    expect(state.sources).toEqual([]); expect(long).not.toHaveProperty("relevanceBasis");
  });

  it("admits relevance without claiming complete answers or absence of later contradictory/excluded material", async () => {
    const state = runtime(); state.outline[0]!.questions.push("赛事版权收入是否持续增长？");
    const before = structuredClone(state);
    const long = document([direct.content, ...Array.from({ length: 8 }, () => "Unrelated filler paragraph."), "LATER_CONTRADICTION: sponsorship revenue declined; this material does not answer the allowed question."]);
    const adaptive = controlled(chunk => chunkText(chunk).includes("KPL"));
    const full = controlled(chunk => chunkText(chunk).includes("KPL"));
    const admitted = await screenResearchSources(state, [long], adaptive, { adaptive: true });
    const fullyScreened = await screenResearchSources(state, [long], full);
    expect(admitted).toEqual(fullyScreened); // Existing full gate does not revoke an earlier positive on a later negative chunk.
    expect(adaptive).toHaveBeenCalledTimes(1); expect(full).toHaveBeenCalledTimes(3);
    expect(full.mock.calls.flatMap(call => (call[1] as Input).chunks).some(chunk => chunkText(chunk).includes("LATER_CONTRADICTION"))).toBe(true);
    expect((adaptive.mock.calls[0]![1] as Input).questions).toHaveLength(2);
    expect(admitted[0]).not.toHaveProperty("questionEvidence"); expect(admitted[0]).not.toHaveProperty("coverage");
    expect(state).toEqual(before); // One quote for question 1 never marks question 2 answered, nor changes user exclusions.
    const excluded = { ...long, decision: "excluded" as const };
    expect(await screenResearchSources(state, [excluded], adaptive, { adaptive: true })).toEqual([excluded]);
    expect(adaptive).toHaveBeenCalledTimes(1);
  });
  it("invalidates a cached positive when full document bytes/hash change and cannot reuse its old quote", async () => {
    const state = runtime(), long = document([direct.content, ...Array.from({ length: 9 }, () => "Unrelated filler paragraph.")]);
    const positive = controlled(chunk => chunkText(chunk).includes("KPL"));
    const approved = await screenResearchSources(state, [long], positive, { adaptive: true });
    const changedBody = document(Array.from({ length: 10 }, () => "Changed unrelated document body."));
    const changed = { ...approved[0]!, document: changedBody.document };
    expect(changed.document.contentHash).not.toBe(approved[0]!.document!.contentHash);
    const none = controlled(() => false);
    expect(await screenResearchSources(state, [changed], none, { adaptive: true })).toEqual([]);
    expect(none).toHaveBeenCalledTimes(4);
    expect(none.mock.calls.flatMap(call => (call[1] as Input).chunks)).toHaveLength(10);
    expect(approved[0]!.document).toEqual(long.document);
  });

  it("passes the untouched tail into real report extraction and leaves an unanswered question as a gap", async () => {
    const state = runtime(); state.outline[0]!.questions.push("赛事版权收入是否持续增长？");
    const long = document([direct.content, ...Array.from({ length: 8 }, () => "Unrelated filler paragraph."), "REPORT_TAIL_UNANSWERED: there is no supported answer for the second research question here."]);
    const admission = controlled(chunk => chunkText(chunk).includes("KPL"));
    state.sources = await screenResearchSources(state, [long], admission, { adaptive: true });
    expect(admission).toHaveBeenCalledTimes(1);
    const seen: Input["chunks"] = [];
    const extracted = await extractReportEvidence(state, { provider: "controlled", id: "mock" }, async (input, validate) => {
      const batch = JSON.parse(input.user) as Input; seen.push(...batch.chunks);
      const output = { evaluations: batch.chunks.map(chunk => {
        const positive = chunkText(chunk).includes("KPL");
        return { sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: !positive,
          matches: positive ? [{ questionId: batch.questions[0]!.id, quoteRef: chunk.quoteOptions[0]!.quoteRef,
            insight: "Actual excerpt supports the first question only.", relevance: "direct" }] : [] };
      }) };
      return validate(JSON.stringify(output));
    });
    expect(seen).toHaveLength(10);
    expect(seen.some(chunk => chunk.chunkId.endsWith("/chunk:9") && chunkText(chunk).includes("REPORT_TAIL_UNANSWERED"))).toBe(true);
    expect(state.sources[0]!.document).toEqual(long.document);
    const evidence = selectQuestionEvidence(extracted, state.outline[0]!);
    expect(evidence[0]).toMatchObject({ gap: false });
    expect(evidence[1]).toMatchObject({ gap: true, evidence: [] });
  });


  it("probes one highest-ranked original chunk before expanding a negative scope to two then four", async () => {
    const texts = Array.from({ length: 10 }, () => "Unrelated filler paragraph."); texts[7] = direct.content;
    const long = document(texts), positive = controlled(chunk => chunkText(chunk).includes("KPL"));
    await screenResearchSources(runtime(), [long], positive, { adaptive: true });
    expect((positive.mock.calls[0]![1] as Input).chunks).toHaveLength(1);
    expect(JSON.parse((positive.mock.calls[0]![1] as Input).chunks[0]!.chunkId)[2]).toBe(42000);
    const none = controlled(() => false);
    expect(await screenResearchSources(runtime(), [long], none, { adaptive: true })).toEqual([]);
    const batches = none.mock.calls.map(call => (call[1] as Input).chunks);
    expect(batches.map(batch => batch.length)).toEqual([1, 2, 4, 3]);
    expect(new Set(batches.flat().map(chunk => chunk.chunkId)).size).toBe(10);
    expect(batches.every(batch => batch.length <= 8 && batch.reduce((n, chunk) => n + long.document.text.slice(JSON.parse(chunk.chunkId)[2], JSON.parse(chunk.chunkId)[2] + 6000).length, 0) <= 24000)).toBe(true);
  });

  it("keeps first probes fair across more scopes than fit a batch and scans negative scopes without duplicates", async () => {
    const sources = Array.from({ length: 6 }, (_, index) => ({ ...document([direct.content, ...Array.from({ length: 9 }, () => "Unrelated filler paragraph.")]), id: `scope-${index}` }));
    const model = controlled(chunk => chunk.sourceId !== "scope-5" && chunkText(chunk).includes("KPL"));
    const result = await screenResearchSources(runtime(), sources, model, { adaptive: true });
    expect(result.map(source => source.id)).toEqual(sources.slice(0, 5).map(source => source.id));
    const batches = model.mock.calls.map(call => (call[1] as Input).chunks);
    expect(batches[0]!.map(chunk => chunk.sourceId)).toEqual(["scope-0", "scope-1", "scope-2", "scope-3"]);
    expect(batches[1]!.slice(0, 2).map(chunk => chunk.sourceId)).toEqual(["scope-4", "scope-5"]);
    for (const source of sources.slice(0, 5)) expect(batches.flat().filter(chunk => chunk.sourceId === source.id)).toHaveLength(1);
    const negative = batches.flat().filter(chunk => chunk.sourceId === "scope-5");
    expect(negative).toHaveLength(10); expect(new Set(negative.map(chunk => chunk.chunkId)).size).toBe(10);
    expect(sources[5]).not.toHaveProperty("relevanceBasis");
  });

});


describe("initial chapter-shared search tasks", () => {
  function planned() {
    const state = runtime(); state.tasks = [];
    state.outline = Array.from({ length: 5 }, (_, i) => ({ id: `section-${i}`, title: `External scope ${i}`, objective: `Compare public practices for scope ${i}`, questions: Array.from({ length: 3 }, (_, q) => `Core ${i}/${q}?`),
      subsections: Array.from({ length: 3 }, (_, sub) => ({ id: `sub-${i}-${sub}`, title: `Dimension ${sub}`, questions: Array.from({ length: 3 }, (_, q) => `Detail ${i}/${sub}/${q}?`) })), order: i, enabled: true }));
    return state;
  }
  it("derives five chapter tasks without changing the sixty confirmed evidence questions", () => {
    const state = planned(); const before = structuredClone(state.outline); const questions = reportQuestions(state.outline);
    state.tasks = tasksFromConfirmedQuestions(state);
    expect(state.tasks).toHaveLength(5); expect(state.outline).toEqual(before); expect(reportQuestions(state.outline)).toEqual(questions); expect(questions).toHaveLength(60);
    for (const task of state.tasks) {
      const section = state.outline.find(section => section.id === task.sectionId)!;
      expect(task).not.toHaveProperty("questionId"); expect(task.objective).toBe(section.objective);
      expect(task.query).toContain(state.brief.topic); expect(task.query).toContain(state.brief.region); expect(task.query).toContain(section.title);
    }
  });
  it("screens each chapter against all twelve exact question IDs rather than declaring whole-chapter coverage", async () => {
    const state = planned(); state.tasks = tasksFromConfirmedQuestions(state); const questions = reportQuestions(state.outline);
    const seen: Input[] = [];
    const candidates = state.tasks.map((task, index) => ({ ...direct, id: `shared-${index}`, taskId: task.id }));
    const retained = await screenResearchSources(state, candidates, async (_system, value, validate) => {
      const input = value as Input; seen.push(input);
      for (const chunk of input.chunks) {
        const task = state.tasks.find(task => task.id === chunk.taskId)!;
        expect(chunk.questionIds).toEqual(questions.filter(question => question.sectionId === task.sectionId).map(question => question.id));
        expect(chunk.questionIds).toHaveLength(12);
      }
      const output = evaluation(input); validate(output); return output;
    });
    expect(retained).toHaveLength(5); expect(new Set(seen.flatMap(input => input.chunks.flatMap(chunk => chunk.questionIds))).size).toBe(60);
    state.sources = retained;
    const extracted = await extractReportEvidence(state, { provider: "controlled", id: "mock" }, async (input, validate) => {
      const batch = JSON.parse(input.user) as Input;
      return validate(JSON.stringify({ evaluations: batch.chunks.map(chunk => {
        const source = state.sources.find(source => source.id === chunk.sourceId)!;
        const task = state.tasks.find(task => task.id === source.taskId)!;
        return { sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false, matches: [{ questionId: questions.find(question => question.sectionId === task.sectionId)!.id,
          quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "This actual excerpt answers one question only.", relevance: "direct" }] };
      }) }));
    });
    const coverage = selectQuestionEvidence(extracted, state.outline[0]!);
    expect(coverage).toHaveLength(12); expect(coverage.filter(question => !question.gap)).toHaveLength(1); expect(coverage.filter(question => question.gap)).toHaveLength(11);
  });
  it.each(["foreign-question", "foreign-reference"] as const)("retains strict rejection for %s in a chapter-shared scope", async mode => {
    const state = planned(); state.tasks = tasksFromConfirmedQuestions(state);
    const model = vi.fn(async (_system: string, value: unknown, validate: (output: unknown) => void) => {
      const input = value as Input; const chunk = input.chunks[0]!;
      const output = { evaluations: [{ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false, matches: [{ questionId: mode === "foreign-question" ? "chapter:1/question:0" : chunk.questionIds[0], quoteRef: mode === "foreign-reference" ? "foreign-chunk#quote:0" : chunk.quoteOptions[0]!.quoteRef, insight: "Controlled evidence", relevance: "direct" }] }] };
      validate(output); return output;
    });
    await expect(screenResearchSources(state, [{ ...direct, taskId: state.tasks[0]!.id }], model)).rejects.toMatchObject({ reasonCode: "RESEARCH_SOURCE_RELEVANCE_INVALID" });
    expect(model).toHaveBeenCalledTimes(2); expect(state.sources).toEqual([]);
  });
});

// User-directed continuation: invalid model output discards only its batch.
describe("invalid relevance batch isolation", () => {
  it.each([false, true])("retains validated batches when another exhausts repair (adaptive=%s)", async adaptive => {
    const state = runtime();
    const candidates = Array.from({ length: 9 }, (_, index) => source(`isolate-${index}`, direct.content));
    const model = vi.fn(async (_system: string, input: unknown, validate: (value: unknown) => void) => {
      const context = input as Input;
      const output = context.chunks.some(chunk => chunk.sourceId === "isolate-0") ? {} : evaluation(context);
      validate(output); return output;
    });
    const retained = await screenResearchSources(state, candidates, model, { adaptive, invalidOutput: "discard-batch" });
    expect(retained.length).toBeGreaterThan(0);
    expect(retained.every(item => item.id !== "isolate-0" && item.relevanceBasis)).toBe(true);
    expect(candidates.every(item => item.relevanceBasis === undefined)).toBe(true);
    expect(state.sourceScreenRejections).toBeUndefined();
  });
  it("does not swallow provider errors in discard mode", async () => {
    const failure = new Error("provider unavailable");
    await expect(screenResearchSources(runtime(), [direct], async () => { throw failure; }, { invalidOutput: "discard-batch" })).rejects.toBe(failure);
  });
});


it("continues report preparation past an invalid legacy batch using only healthy documents", async () => {
  const seed = runtime(); seed.currentNode = "report"; seed.availableNodes.push("report"); seed.tasks[0]!.status = "succeeded";
  seed.sources = Array.from({ length: 9 }, (_, index) => {
    const item = source(`report-isolate-${index}`, direct.content);
    return { ...item, document: { url: item.url, text: item.content, contentHash: createHash("sha256").update(item.content).digest("hex"), retrievedAt: "now", contentKind: "text" as const, truncated: false } };
  });
  const f = serviceFixture([], false, seed);
  let evidenceReached = false;
  f.model.complete.mockImplementation(async ({ user }) => {
    const input = JSON.parse(user);
    if (input.researchStage === "source_relevance") return { text: input.chunks.some((chunk: Input["chunks"][number]) => chunk.sourceId === "report-isolate-8") ? "{}" : JSON.stringify(evaluation(input)) };
    evidenceReached = input.reportStage === "evidence";
    expect(JSON.stringify(input)).not.toContain("report-isolate-8");
    throw new Error("Controlled stop after reaching the unchanged evidence gate");
  });
  const result = await f.report();
  expect(evidenceReached).toBe(true);
  expect(result.errorCode).toBe("RESEARCH_WORKFLOW_UNAVAILABLE"); // Deliberate downstream model stop, not relevance failure.
  expect(result.sources).toHaveLength(8);
  expect(result.sources.every(item => item.id !== "report-isolate-8" && item.relevanceBasis && item.document)).toBe(true);
  expect(f.search).not.toHaveBeenCalled();
});

it("never negative-caches invalid output or swallows cancellation in discard mode", async () => {
  const state = runtime(); const negativeCache = new NegativeSourceScreenCache();
  const invalid = vi.fn(async (_system: string, _context: unknown, validate: (value: unknown) => void) => { validate({}); return {}; });
  expect(await screenResearchSources(state, [direct], invalid, { invalidOutput: "discard-batch", negativeCache })).toEqual([]);
  expect(invalid).toHaveBeenCalledTimes(2); expect(negativeCache.size).toBe(0);
  expect(await screenResearchSources(state, [direct], complete(), { invalidOutput: "discard-batch", negativeCache })).toHaveLength(1);
  const abort = new AbortController(); const reason = new Error("cancelled");
  await expect(screenResearchSources(runtime(), [direct], async (_system, _context, validate) => { abort.abort(reason); validate({}); return {}; }, { signal: abort.signal, invalidOutput: "discard-batch" })).rejects.toBe(reason);
});
