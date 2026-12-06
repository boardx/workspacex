import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { TokenUsageMeterPort, TokenUsageRecord } from "../../src/application/agent-run/ports";
import { toOrgId, type OrgId } from "../../src/domain/org-id";
import { DurableCreditUsageMeter } from "../../src/infrastructure/billing/durable-credit-usage";

const org = toOrgId("desktop-credit-receipts-test");
const profiles: string[] = [];

async function profile() {
  const directory = await mkdtemp(join(tmpdir(), "desktop-credit-profile-"));
  profiles.push(directory);
  return join(directory, "credit-receipts");
}

function start(requestId: string) {
  return {
    requestId, userId: "user", runId: null, modelProvider: "ollama", modelId: "local-chat",
    startedAt: "2026-12-06T00:00:00Z", executionAttemptId: null, projectId: null,
  };
}

function usage(eventId: string): TokenUsageRecord {
  return {
    eventId, userId: "user", runId: null, modelProvider: "ollama", modelId: "local-chat",
    tokensTotal: 11, promptTokens: 10, completionTokens: 1, outcome: "succeeded", totalSource: "reported",
  };
}

function meterFor(directory: string, delegate: TokenUsageMeterPort) {
  return new DurableCreditUsageMeter(delegate, { directory, maxPending: 1, storage: "sqlite" });
}

afterEach(async () => {
  await Promise.all(profiles.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

it("reopens a desktop profile and settles the original receipt after a lost database acknowledgement", async () => {
  const directory = await profile();
  const dispatch = vi.fn(async () => {});
  const settlements = new Set<string | undefined>();
  const record = vi.fn(async (_org: OrgId, receipt: TokenUsageRecord) => {
    settlements.add(receipt.eventId);
    if (record.mock.calls.length === 1) throw new Error("lost_acknowledgement");
  });
  const delegate = { startRequest: dispatch, record };
  const first = meterFor(directory, delegate);

  await first.startRequest(org, start("voice"));
  await expect(first.record(org, usage("voice"))).rejects.toThrow("lost_acknowledgement");
  expect(await readdir(directory)).toContain("journal.sqlite");

  const reopened = meterFor(directory, delegate);
  await expect(reopened.startRequest(org, start("another"))).rejects.toMatchObject({ code: "credit_accounting_unavailable" });
  expect(await reopened.replayPending()).toEqual({ settled: 1, pending: 0 });
  expect(await reopened.replayPending()).toEqual({ settled: 0, pending: 0 });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(settlements).toEqual(new Set(["voice"]));
  expect(record).toHaveBeenLastCalledWith(org, usage("voice"));
  await reopened.prepareStart(org, start("another"));
});

it("keeps a newly enriched version while acknowledging the earlier snapshot", async () => {
  const directory = await profile();
  const record = vi.fn<TokenUsageMeterPort["record"]>(async () => {});
  const meter = meterFor(directory, { record });
  await meter.prepareStart(org, start("voice"));
  await meter.record(org, { ...usage("voice"), promptTokens: null, completionTokens: null });
  let entered!: () => void;
  let resume!: () => void;
  const replayStarted = new Promise<void>(resolve => { entered = resolve; });
  const finishReplay = new Promise<void>(resolve => { resume = resolve; });
  record.mockImplementationOnce(async () => {
    entered();
    await finishReplay;
  });
  const replay = meter.replayPending();
  await replayStarted;
  try {
    await meter.record(org, usage("voice"));
  } finally {
    resume();
  }
  expect(await replay).toEqual({ settled: 1, pending: 0 });
  expect(await meter.replayPending()).toEqual({ settled: 1, pending: 0 });
  expect(record).toHaveBeenLastCalledWith(org, usage("voice"));
  expect(await meter.replayPending()).toEqual({ settled: 0, pending: 0 });
});

it.runIf(process.platform === "win32")("refuses an existing directory with inherited access rules", async () => {
  const directory = await profile();
  await mkdir(directory);
  const startRequest = vi.fn(async () => {});
  const meter = meterFor(directory, { startRequest, record: vi.fn(async () => {}) });
  await expect(meter.startRequest(org, start("voice"))).rejects.toMatchObject({ code: "credit_accounting_unavailable" });
  expect(startRequest).not.toHaveBeenCalled();
  expect(await readdir(directory)).toEqual([]);
});
