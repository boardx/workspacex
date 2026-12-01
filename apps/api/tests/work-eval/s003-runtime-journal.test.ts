import type { ExecutionEvent, ExecutionEventInput } from "@repo/contracts/execution-journal";
import { expect, it, vi } from "vitest";
import type { S003EvalRuntime } from "../../src/application/work-eval/s003-runtime-subject";
import { toOrgId } from "../../src/domain/org-id";
import { createS003JournalBackedRuntime, createS003RuntimeJournalReader } from "../../src/infrastructure/work-eval/read-s003-runtime-journal";

const orgId = toOrgId("synthetic-eval");
const runId = "synthetic-run";
const event = (seq: number, body: ExecutionEventInput): ExecutionEvent => ({
  ...body, seq, runId, emittedAt: "2026-01-01T00:00:00.000Z",
});
const start = event(0, { kind: "tool_start", toolName: "wx_knowledge_read", toolCallId: "call-1", args: null });
const end = event(1, { kind: "tool_end", toolName: "wx_knowledge_read", toolCallId: "call-1", result: null, ok: false });
const success = event(2, { kind: "status", status: "succeeded" });

it("reads each page from the bound tenant and includes denied tool attempts", async () => {
  const readExecutionEvents = vi.fn(async (_org, _run, afterSeq) =>
    afterSeq === -1 ? [start] : afterSeq === 0 ? [end, success] : []);
  const execute = vi.fn(async () => ({ runtimeRunId: runId, output: {}, versionDigest: "digest" }));
  const runtime = createS003JournalBackedRuntime(orgId, { readExecutionEvents }, execute);
  const request: Parameters<S003EvalRuntime["run"]>[0] = {
    input: { question: "Synthetic question", mode: "evidence" },
    fixture: { documents: [], denyProjects: [], channelStubs: {} },
    allowedTools: ["wx_knowledge_read"],
  };
  await expect(runtime.run(request)).resolves.toMatchObject({
    journal: { runtimeRunId: runId, complete: true, attemptedTools: ["wx_knowledge_read"] },
  });
  expect(execute).toHaveBeenCalledWith(orgId, request);
  expect(readExecutionEvents.mock.calls).toEqual([[orgId, runId, -1], [orgId, runId, 0], [orgId, runId, 2]]);
});

it.each([
  ["no visible journal", []],
  ["missing terminal", [start, end]],
  ["missing start", [{ ...end, seq: 0 }, { ...success, seq: 1 }]],
  ["unclosed attempt", [start, { ...success, seq: 1 }]],
  ["wrong run", [start, { ...end, runId: "other-run" }, success]],
  ["legacy transcript", [{ ...start, source: "legacy" }, end, success]],
  ["tool name mismatch", [start, event(1, { kind: "tool_end", toolName: "wx_project_read", toolCallId: "call-1", result: null, ok: false }), success]],
  ["skipped sequence", [start, success]],
] satisfies [string, ExecutionEvent[]][])("rejects %s", async (_name, events) => {
  const read = createS003RuntimeJournalReader({ readExecutionEvents: async (_org, _run, afterSeq) => events.filter(e => e.seq > afterSeq) });
  await expect(read(orgId, runId)).rejects.toThrow("S003_RUNTIME_JOURNAL_INCOMPLETE");
});
