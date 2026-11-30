import { act, renderHook } from "@testing-library/react";
import type { AbstractAgent } from "@ag-ui/client";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { afterEach, expect, it, vi } from "vitest";
import { traceEntries } from "@/lib/chat-workbench/run-trace";
import { useRunTrace } from "@/lib/chat-workbench/use-run-trace";

const agent = { subscribe: () => ({ unsubscribe: vi.fn() }) } as unknown as AbstractAgent;
const base = { runId: "persisted-run", emittedAt: "2026-11-30T00:00:00Z" };
const predecessor = { skillStableName: "design", skillVersion: "design-v1", toolCallId: "producer",
  outputSha256: "b".repeat(64), inputSchemaSha256: "c".repeat(64) };
const handoff: ExecutionEvent = {
  ...base, kind: "skill_activity", seq: 2, attemptId: "attempt-1", fact: {
    contractVersion: 1, stage: "model_handoff_used", factId: "handoff-id", skillId: "validate",
    skillStableName: "validate", skillVersion: "verify-v2", packageDigest: "a".repeat(64), toolCallId: "consumer",
    predecessor,
  },
};

afterEach(() => vi.unstubAllGlobals());

it("cold-hydrates authorized persisted handoff exactly once from its own execution journal pages", async () => {
  const fetchPage = vi.fn(async (raw: string, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer member-session");
    const url = new URL(raw);
    expect(url.pathname).toBe("/agent-runs/persisted-run/execution-events");
    if (url.searchParams.get("afterSeq") === "-1") {
      return Response.json({ events: [{ ...base, seq: 0, kind: "status", status: "running" }], nextSeq: 0 });
    }
    if (url.searchParams.get("afterSeq") === "0") {
      const foreign = { ...handoff, runId: "foreign-run", seq: 631 };
      return Response.json({ events: [handoff, foreign], nextSeq: 631 });
    }
    expect(url.searchParams.get("afterSeq")).toBe("2");
    return Response.json({ events: [handoff], nextSeq: null });
  });
  vi.stubGlobal("fetch", fetchPage);
  const { result } = renderHook(() => useRunTrace(agent, "thread"));
  expect(result.current.events).toEqual({});
  await act(async () => result.current.hydrate([{ id: "persisted-answer", agentRunId: base.runId }], "member-session"));
  expect(result.current.messageRuns).toEqual({ "persisted-answer": base.runId });
  expect(result.current.events["foreign-run"]).toBeUndefined();
  expect(traceEntries(result.current.events[base.runId]!)).toEqual([
    expect.objectContaining({ activityStage: "model_handoff_used", status: "observed", text: "design → validate",
      args: expect.objectContaining({ predecessor }) }),
  ]);
  expect(fetchPage).toHaveBeenCalledTimes(3);
});

it("cold-hydrates no handoff when the existing journal endpoint denies access", async () => {
  const fetchPage = vi.fn(async () => Response.json({ code: "RUN_NOT_FOUND" }, { status: 404 }));
  vi.stubGlobal("fetch", fetchPage);
  const { result } = renderHook(() => useRunTrace(agent, "thread"));
  await act(async () => result.current.hydrate([{ id: "other-answer", agentRunId: base.runId }], "other-member"));
  expect(result.current.events).toEqual({});
  expect(fetchPage).toHaveBeenCalledOnce();
});
