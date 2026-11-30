import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import * as attachmentContent from "../../src/application/chat/get-attachment-content";
import { prepareNativeKpiRecompute } from "../../src/application/work-content/prepare-kpi-recompute";
import { toOrgId } from "../../src/domain/org-id";
import { NativeSessionController } from "../../src/interface/controllers/native-session.controller";
import { ObjectExistsError } from "../../src/application/artifact/ports";
import { persistNativeKpiDesign, readPersistedNativeKpiDesign } from "../../src/application/work-content/persist-native-kpi-design";

const sessionId = "11111111-1111-4111-8111-111111111111";
const executionId = "22222222-2222-4222-8222-222222222222";
const scope = { orgId: "org", requesterId: "actor", threadId: "thread", runId: "run", attemptId: "run:1", sessionId };
const method = { stableName: "kpi-design", versionId: "exact-design", methodId: "design-kpi",
  packageSha256: "a".repeat(64), scriptSha256: "b".repeat(64), inputSha256: "c".repeat(64) };
const request = { executionId, method, proof: "controlled." + "A".repeat(43) };
const nodes = ["total", "east", "west"].map(kpiId => ({ kpiId, name: kpiId, unit: "orders", grain: "daily", intent: "count" }));
const design = { mode: "design-new", objective: "count", reviewCadence: "daily", nodes,
  decompositionChecks: [{ checkId: "check", parent: "total", children: ["east", "west"], relation: "sum", tolerance: 0 }],
  definitionRequests: nodes.map(({ kpiId, grain, intent }) => ({ kpiId, grain, intent, ambiguities: ["Confirm source"] })),
  handoff: "definitions-and-observations-required",
};
const result = { executionId, exitCode: 0, output: JSON.stringify(design), timedOut: false, cancelled: false,
  truncated: false, method: { ...method, executionId } };
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

function fixture() {
  const bytes = new Map<string, Uint8Array>();
  return { bytes, store: {
    get: vi.fn(async (key: string) => bytes.get(key) ?? null),
    putOnce: vi.fn(async (key: string, value: Uint8Array) => {
      if (bytes.has(key)) throw new ObjectExistsError(key);
      bytes.set(key, value);
    }),
  } };
}

describe("executor-bound native S162 receipt persistence", () => {
  it("stores the authorized bytes once and reads them back only within the exact invocation scope", async () => {
    const { store, bytes } = fixture();
    const expected = { executionId, versionId: method.versionId, sha256: digest(result.output) };
    await expect(persistNativeKpiDesign(store, scope, request, result)).resolves.toEqual(expected);
    await expect(persistNativeKpiDesign(store, scope, request, result)).resolves.toEqual(expected);
    expect(bytes.size).toBe(1);
    expect(Buffer.from([...bytes.values()][0]!).toString("utf8")).not.toContain(request.proof);
    await expect(readPersistedNativeKpiDesign(store, scope, expected)).resolves.toEqual(design);
    for (const altered of [{ ...scope, requesterId: "other" }, { ...scope, attemptId: "run:2" }, { ...scope, threadId: "other" }]) {
      await expect(readPersistedNativeKpiDesign(store, altered, expected)).rejects.toThrow("KPI_NATIVE_RESULT_UNAVAILABLE");
    }
    await expect(persistNativeKpiDesign(store, scope, request, { ...result, output: JSON.stringify({ ...design, objective: "different" }) }))
      .rejects.toThrow("KPI_NATIVE_RESULT_UNAVAILABLE");
  });

  it("never writes failed, incomplete, wrong-input or invalid design results", async () => {
    const { store } = fixture();
    for (const found of [
      { ...result, exitCode: 1 }, { ...result, truncated: true }, { ...result, output: "{}" },
      { ...result, method: { ...result.method, inputSha256: "f".repeat(64) } },
    ]) await expect(persistNativeKpiDesign(store, scope, request, found)).rejects.toThrow();
    expect(store.putOnce).not.toHaveBeenCalled();
  });
  it("private receipt action never accepts caller-supplied output bytes", async () => {
    vi.stubEnv("DEEP_AGENT_SERVICE_INTERNAL_KEY", "controlled-key");
    try {
      const persistKpiDesign = vi.fn().mockResolvedValue(null);
      const controller = new NativeSessionController({
        resolve: vi.fn(), provision: vi.fn(), releaseForRun: vi.fn(), release: vi.fn(), persistKpiDesign,
      });
      const context = { orgId: "org", runId: "run", attemptId: "run:1", leaseEpoch: 1, receipt: request };
      await expect(controller.persistKpiDesign(undefined, sessionId, context)).rejects.toMatchObject({ status: 401 });
      await expect(controller.persistKpiDesign("controlled-key", sessionId,
        { ...context, receipt: { ...request, output: result.output } })).rejects.toMatchObject({ status: 400 });
      expect(persistKpiDesign).not.toHaveBeenCalled();
      await expect(controller.persistKpiDesign("controlled-key", sessionId, context))
        .resolves.toEqual({ status: "unavailable" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reuses the exact persisted design and current authorized attachment inputs without creating a trial", async () => {
    const { store } = fixture();
    const receipt = await persistNativeKpiDesign(store, scope, request, result);
    const readDesign = await readPersistedNativeKpiDesign(store, scope, receipt);
    const window = ["2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"];
    const definition = { kind: "synthetic-kpi-definition", ref: "definition", metricId: "total",
      groups: ["east", "west"], unit: "orders", window };
    const observations = { kind: "synthetic-kpi-observations", ref: "observed", definitionRef: definition.ref,
      unit: "orders", window, rows: [["east", 7], ["west", 11]] };
    const bytes = [Buffer.from(JSON.stringify(definition)), Buffer.from(JSON.stringify(observations))];
    const read = vi.spyOn(attachmentContent, "getAttachmentContent")
      .mockResolvedValueOnce({ filename: "definition", mime: "application/json", bytes: bytes[0]! })
      .mockResolvedValueOnce({ filename: "observations", mime: "application/json", bytes: bytes[1]! });
    try {
      const context = { orgId: toOrgId("org"), userId: "actor", threadId: "thread" };
      const handoff = { receipt, claimedValue: 19,
        definition: { attachmentId: "definition", sha256: digest(bytes[0]!) },
        observations: { attachmentId: "observations", sha256: digest(bytes[1]!) } };
      const deps = {} as attachmentContent.GetAttachmentContentDeps;
      const prepared = await prepareNativeKpiRecompute(deps, context, handoff, readDesign);
      expect(prepared).toMatchObject({
        checkId: "check", sources: { receipt, threadId: "thread" },
        input: { claim: { value: 19 }, snapshot: { rows: [["east", 7], ["west", 11]] } },
      });
      expect(read).toHaveBeenCalledWith(deps, { ...context, attachmentId: "definition" });
      expect(read).toHaveBeenCalledWith(deps, { ...context, attachmentId: "observations" });
      read.mockRejectedValueOnce(new Error("not visible"));
      await expect(prepareNativeKpiRecompute(deps, context, handoff, readDesign)).rejects.toThrow("not visible");
    } finally {
      read.mockRestore();
    }
  });

});
