import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { extractReportEvidence, reportQuestions, selectQuestionEvidence } from "../../src/application/research/guided-report-evidence";
import { ledgerBasis, ledgerQuestionKey, readQuestionLedger, reconcileEvidenceLedger, recordVerifiedEvidence } from "../../src/application/research/guided-evidence-ledger";
import { GuidedEvidenceLedger } from "../../src/application/research/guided-evidence-ledger-record";
import type { ResearchRuntime } from "../../src/application/research/guided-runtime-ports";
const hashWork = vi.hoisted(() => ({ fullBodies: 0 }));
vi.mock("node:crypto", async importOriginal => {
  const original = await importOriginal<typeof import("node:crypto")>();
  return { ...original, createHash: (...args: Parameters<typeof original.createHash>) => {
    const result = original.createHash(...args), update = result.update.bind(result);
    result.update = ((data: Parameters<typeof result.update>[0], ...rest: any[]) => {
      if (typeof data === "string" && data.length === 60000) hashWork.fullBodies++;
      return (update as any)(data, ...rest);
    }) as typeof result.update;
    return result;
  } };
});
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function state(): ResearchRuntime {
  const text = " ".repeat(6000) + "Exact original evidence supports this comparison.";
  return { sessionId: "ledger", version: 2, revision: 1, currentNode: "report", availableNodes: ["report"], brief: { topic: "Policy", goal: "Compare", region: "EU", focus: "Grid", timeRange: "2026" }, directions: [],
    outline: [{ id: "a", title: "A", order: 0, enabled: true, questions: ["What is established?", "What remains unknown?"] }, { id: "b", title: "B", order: 1, enabled: true, questions: ["What is established?"] }],
    tasks: [{ id: "task-a", sectionId: "a", query: "policy", status: "succeeded", attempts: 1, errorCode: null }],
    sources: [{ id: "source", taskId: "task-a", title: "Original", url: "https://example.org/original", content: "Discovery excerpt", decision: "accepted", retrievedAt: "now", document: { url: "https://example.org/original", text, contentHash: hash(text), contentKind: "text", truncated: false, retrievedAt: "now" } }], report: null, busy: false, completed: false, leaseUntil: null, errorCode: null, generatedNodes: [], modelCalls: [], messages: [], proposal: null };
}
const config = { provider: "controlled", id: "mock" };
async function extract(current: ResearchRuntime, relevance: "direct" | "context" = "direct") {
  return extractReportEvidence(current, config, async (input, validate) => {
    const context = JSON.parse(input.user);
    return validate(JSON.stringify({ evaluations: context.chunks.map((chunk: any) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: !chunk.quoteOptions.length,
      matches: chunk.quoteOptions.length ? [{ questionId: context.questions.find((q: any) => q.sectionId === "a").id, quoteRef: chunk.quoteOptions[0].quoteRef, insight: "Literal quote support", relevance }] : [] })) }));
  });
}
it("keeps whole characters in quoted spans across quote and chunk boundaries, including on cache hits", async () => {
  const current = state();
  const text = "文".repeat(599) + "🍊" + "字".repeat(5398) + "🚲末段";
  Object.assign(current.sources[0]!.document!, { text, contentHash: hash(text) });
  const audit = vi.fn(async (input: { user: string }, validate: (value: string) => unknown) => {
    const { chunks, questions } = JSON.parse(input.user);
    const options = chunks.flatMap((chunk: { quoteOptions: { text: string }[] }) => chunk.quoteOptions);
    expect(options.map((option: { text: string }) => option.text).join("")).toBe(text);
    for (const { text: quote } of options) {
      expect(Buffer.from(quote).toString()).toBe(quote);
      expect(quote.length).toBeLessThanOrEqual(600);
    }
    return validate(JSON.stringify({ evaluations: chunks.map((chunk: { sourceId: string; chunkId: string; quoteOptions: { quoteRef: string }[] }) => ({
      sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false,
      matches: [{ questionId: questions[0].id, quoteRef: chunk.quoteOptions[0]!.quoteRef, insight: "Verified", relevance: "direct" }],
    })) }));
  });
  const run = () => extractReportEvidence(current, config, audit, undefined, [], undefined, "same-model");
  await run();
  const records = readQuestionLedger(current, reportQuestions(current.outline)[0]!);
  expect(records.map(record => record.quote)).toEqual(["文".repeat(599), "🚲末段"]);
  expect(records[1]).toMatchObject({ chunkStart: 5999, quoteStart: 5999, quoteEnd: text.length });
  await run();
  expect(audit).toHaveBeenCalledTimes(1);
});

it("records only decoder-validated exact original spans and leaves unmatched questions as gaps", async () => {
  const current = state(), result = await extract(current), q = reportQuestions(current.outline)[0]!;
  const entries = readQuestionLedger(current, q);
  expect(entries).toHaveLength(1); const record = entries[0]!;
  expect(record).toMatchObject({ taskId: "task-a", sourceId: "source", materialKind: "fetched_document", chunkStart: 6000, quoteStart: 6000, relevance: "direct" });
  expect(record.quoteEnd).toBe(6000 + "Exact original evidence supports this comparison.".length); expect(record.documentHash).toBe(hash(current.sources[0]!.document!.text));
  expect(record.quoteHash).toBe(hash(record.quote)); expect(record.questionKey).toBe(ledgerQuestionKey(q, ledgerBasis(current, q)));
  expect(current.sources[0]!.document!.text.slice(record.quoteStart, record.quoteEnd)).toBe(record.quote);
  expect(selectQuestionEvidence(result, current.outline[0]!)[1]!.gap).toBe(true);
});
it("keeps the same question identity on reorder and cannot borrow equal wording from another section", async () => {
  const current = state(); await extract(current); const initialQuestion = reportQuestions(current.outline)[0]!, basis = ledgerBasis(current, initialQuestion), old = readQuestionLedger(current, reportQuestions(current.outline)[0]!)[0]!;
  current.outline.reverse(); current.outline[0]!.order = 0; current.outline[1]!.order = 1; current.outline[1]!.questions.reverse();
  expect(ledgerBasis(current, initialQuestion)).toBe(basis);
  const questions = reportQuestions(current.outline), q = questions.find(q => q.sectionId === "a" && q.question === "What is established?")!;
  expect(readQuestionLedger(current, q)[0]?.evidenceId).toBe(old.evidenceId);
  expect(readQuestionLedger(current, questions.find(q => q.sectionId === "b")!)).toEqual([]);
});
it.each(["question", "body", "exclude", "policy", "span", "quote", "validator"])("rejects stale or tampered %s ledger facts without promoting them", async change => {
  const current = state(); await extract(current); const q = reportQuestions(current.outline)[0]!;
  if (change === "question") current.outline[0]!.questions[0] = "A changed question";
  if (change === "body") current.sources[0]!.document!.text += " Changed material";
  if (change === "exclude") current.sources[0]!.decision = "excluded";
  if (change === "policy") current.sourcePolicy = { mode: "restrict", domains: ["other.example.org"], internalSourceIds: [], revision: 1 };
  const record = current.privateLedger!.records[0]!;
  if (change === "span") record.quoteStart++;
  if (change === "quote") record.quote = "Fabricated quote";
  if (change === "validator") (record as any).validatorVersion = 99;
  expect(readQuestionLedger(current, q)).toEqual([]); expect(reconcileEvidenceLedger(current).records).toEqual([]);
});
it("retains context-only relevance and never labels legacy sources as verified without extraction", async () => {
  const current = state(), q = reportQuestions(current.outline)[0]!;
  expect(readQuestionLedger(current, q)).toEqual([]);
  const result = await extract(current, "context");
  expect(readQuestionLedger(current, q)[0]?.relevance).toBe("context");
  expect(selectQuestionEvidence(result, current.outline[0]!)[0]!.gap).toBe(true);
});
it("does not create ledger records from all-invalid model output", async () => {
  const current = state(), audit = vi.fn(async (_input, validate) => validate('{"evaluations":[]}'));
  await expect(extractReportEvidence(current, config, audit)).rejects.toThrow("RESEARCH_CONTENT_REFERENCE_INVALID");
  expect(current.privateLedger?.records ?? []).toEqual([]);
});

it("never promotes search excerpts or a mismatched document hash into verified records", async () => {
  for (const missing of [true, false]) {
    const current = state();
    if (missing) delete current.sources[0]!.document;
    else current.sources[0]!.document!.contentHash = "0".repeat(64);
    await extract(current);
    expect(current.privateLedger?.records).toEqual([]);
    expect(readQuestionLedger(current, reportQuestions(current.outline)[0]!)).toEqual([]);
  }
});
it("does not invalidate existing facts solely because another source was added", async () => {
  const current = state(); await extract(current); const q = reportQuestions(current.outline)[0]!, record = readQuestionLedger(current, q)[0]!;
  current.sources.push({ ...current.sources[0]!, id: "new", url: "https://example.org/new" });
  expect(readQuestionLedger(current, q)[0]?.evidenceId).toBe(record.evidenceId);
});
it("keeps one validated original span for repeated text across chunks without borrowing another source", async () => {
  const current = state(); current.sources[0]!.document!.text = Array.from({ length: 10 }, () => "Exact original evidence supports this comparison.".padEnd(6000, " ")).join("");
  current.sources[0]!.document!.contentHash = hash(current.sources[0]!.document!.text);
  await extract(current); const q = reportQuestions(current.outline)[0]!;
  const records = readQuestionLedger(current, q); expect(records).toHaveLength(1);
  expect(records[0]!.quoteStart).toBe(0);
  current.privateLedger!.records[0]!.chunkId = "source:other/chunk:0";
  expect(readQuestionLedger(current, q)).toEqual([]);
});

it("rejects an unknown ledger envelope and does not restamp surviving facts on execution changes", async () => {
  const current = state(); await extract(current); const q = reportQuestions(current.outline)[0]!;
  const old = readQuestionLedger(current, q)[0]!;
  current.version++; current.revision++; current.busy = true;
  expect(reconcileEvidenceLedger(current).records[0]).toEqual(old);
  (current.privateLedger as any).validatorVersion = 99;
  expect(readQuestionLedger(current, q)).toEqual([]);
  expect(reconcileEvidenceLedger(current).records).toEqual([]);
});
it("preserves independently verified questions outside a partial section extraction", async () => {
  const current = state();
  const audit = async (input: any, validate: any) => {
    const c = JSON.parse(input.user);
    return validate(JSON.stringify({ evaluations: c.chunks.map((chunk: any) => ({ sourceId: chunk.sourceId, chunkId: chunk.chunkId,
      irrelevant: !chunk.quoteOptions.length, matches: chunk.quoteOptions.length ? c.questions.map((q: any) => ({ questionId: q.id,
        quoteRef: chunk.quoteOptions[0].quoteRef, insight: "Literal quote support", relevance: "direct" })) : [] })) }));
  };
  await extractReportEvidence(current, config, audit);
  const b = reportQuestions(current.outline).find(q => q.sectionId === "b")!;
  const before = readQuestionLedger(current, b);
  expect(before).toHaveLength(1);
  await extractReportEvidence(current, config, audit, new Set(["a"]));
  expect(readQuestionLedger(current, b)).toEqual(before);
});

it.each(["sourceUrl", "documentUrl", "sourceRetrievedAt", "documentRetrievedAt", "objective", "analysisApproach", "expectedOutput"])("invalidates changed provenance or confirmation %s", async change => {
  const current = state(); await extract(current); const q = reportQuestions(current.outline)[0]!;
  if (change === "sourceUrl") current.sources[0]!.url = "https://other.example.org/original";
  if (change === "documentUrl") current.sources[0]!.document!.url = "https://other.example.org/document";
  if (change === "sourceRetrievedAt") current.sources[0]!.retrievedAt = "later-source-fetch";
  if (change === "documentRetrievedAt") current.sources[0]!.document!.retrievedAt = "later-document-fetch";
  if (change === "objective") current.outline[0]!.objective = "Another decision objective";
  if (change === "analysisApproach") current.outline[0]!.analysisApproach = "Different comparative approach";
  if (change === "expectedOutput") current.outline[0]!.expectedOutput = "Another expected output";
  expect(readQuestionLedger(current, q)).toEqual([]);
  expect(reconcileEvidenceLedger(current).records).toEqual([]);
});

it("reconciles 128 questions and 256 records with one original-body hash per source", () => {
  const current = state(); current.outline = Array.from({ length: 4 }, (_, section) => ({ ...current.outline[0]!, id: `section-${section}`, order: section, questions: Array.from({ length: 32 }, (_, i) => `Question ${section * 32 + i}?`) }));
  const text = "Exact original evidence supports this comparison.".padEnd(60000, " ");
  current.sources = ["source", "second"].map(id => ({ ...current.sources[0]!, id, url: `https://example.org/${id}`,
    document: { ...current.sources[0]!.document!, url: `https://example.org/${id}`, text, contentHash: hash(text) } }));
  const records = reportQuestions(current.outline).flatMap(question => current.sources.map(source => recordVerifiedEvidence(current, question,
    { sourceId: source.id, quote: text.trim(), insight: "Literal validated support", relevance: "direct" },
    { chunkId: `source:${source.id}/chunk:0`, start: 0, content: text.slice(0, 6000) })!));
  current.privateLedger = { validatorVersion: 1, records };
  hashWork.fullBodies = 0;
  const parse = vi.spyOn(GuidedEvidenceLedger, "safeParse");
  try {
    expect(reconcileEvidenceLedger(current).records).toHaveLength(256);
    expect(hashWork.fullBodies).toBe(2);
    expect(parse).toHaveBeenCalledTimes(1);
    current.outline.forEach(section => { section.objective = "A changed confirmed decision"; });
    hashWork.fullBodies = 0;
    expect(reconcileEvidenceLedger(current).records).toEqual([]);
    expect(hashWork.fullBodies).toBe(0);
  } finally { parse.mockRestore(); }
});

it("retains the selected later identical quote option within one chunk", async () => {
  const current = state();
  const text = "E".repeat(6000);
  current.sources[0]!.document = { ...current.sources[0]!.document!, text, contentHash: hash(text) };
  await extractReportEvidence(current, config, async (input, validate) => {
    const c = JSON.parse(input.user) as any;
    return validate(JSON.stringify({ evaluations: c.chunks.map((chunk: any) => {
      const option = chunk.quoteOptions[1];
      expect(option.text).toBe(chunk.quoteOptions[0].text);
      return { sourceId: chunk.sourceId, chunkId: chunk.chunkId, irrelevant: false,
        matches: [{ questionId: c.questions.find((q: any) => q.sectionId === "a").id, quoteRef: option.quoteRef, insight: "Literal validated evidence", relevance: "direct" }] };
    }) }));
  });
  const record = current.privateLedger!.records[0]!;
  expect(record.quoteStart).toBe(record.quote.length);
  expect(record.quoteEnd).toBe(record.quoteStart + record.quote.length);
  expect(readQuestionLedger(current, reportQuestions(current.outline)[0]!)[0]?.evidenceId).toBe(record.evidenceId);
  expect(reconcileEvidenceLedger(current).records).toEqual([record]);
});
