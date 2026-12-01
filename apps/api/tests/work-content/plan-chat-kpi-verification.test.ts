import { describe, expect, it, vi } from "vitest";
import { planChatKpiVerification } from "../../src/application/work-content/plan-chat-kpi-verification";
import type { TenantSession } from "../../src/application/ports/database.port";
import { toOrgId } from "../../src/domain/org-id";
import { readChatKpiPlanPins } from "../../src/infrastructure/agent-run/read-chat-kpi-plan-pins";
import { NativeSessionController } from "../../src/interface/controllers/native-session.controller";

const context = { orgId: toOrgId("synthetic"), parentRunId: "run", attemptId: "run:1", leaseEpoch: 1 };
const design = { stableId: "S162", stableName: "kpi-design", contentDigest: "1".repeat(64) };
const recompute = { stableId: "S158", stableName: "data-validation", contentDigest: "2".repeat(64) };
const role = { roleRef: "D040", stableName: "analytics-fixture", instructionDigest: "fixture-digest",
  authoredSkillBindings: [design, recompute],
};
const versions = ([["design", design], ["recompute", recompute]] as const).map(([id, skill]) => ({
  id, stable_id: skill.stableId, stable_name: skill.stableName, content_digest: skill.contentDigest,
    gate_status: { stableId: skill.stableId, subjectVersionDigest: `sha256:${skill.contentDigest}`,
      evidenceReportPath: `evals/work-stack/${skill.stableId}/reports/example.json`,
      gates: ["G0", "G1", "G2", "G3", "G4", "G5"].map(gate => ({ gate, outcome: "pass", reasonCode: "OK", reason: "fixture" })),
      subjectPassed: 2, baselinePassed: 1, deterministicTotal: 2, decidedAt: "2026-11-30T00:00:00.000Z", scriptVersion: "fixture" },
}));

function fixture(runtimePins: string[], returned: unknown[] = versions) {
  const query = vi.fn()
    .mockResolvedValueOnce({ rows: [{ runtime_pins: runtimePins, role_pins: ["design", "recompute"], thread_id: "chat", requester_id: "current-member" }] })
    .mockResolvedValueOnce({ rows: returned });
  return { query, session: { query } as unknown as TenantSession };
}

describe("private D040 Chat plan eligibility", () => {
  it("keeps the current catalog closed without a signed D040 role", async () => {
    const { query, session } = fixture(["design", "recompute"]);
    expect(await readChatKpiPlanPins(session, context)).toBeNull();
    expect(query).not.toHaveBeenCalled();
    expect(planChatKpiVerification(null, "design-and-verify")).toEqual({ status: "unavailable" });
  });

  it("denies verified catalog entries when the exact version report is absent, stale or failed", async () => {
    const first = versions[0]!;
    const second = versions[1]!;
    for (const gate_status of [null,
      { ...second.gate_status, evidenceReportPath: null },
      { ...second.gate_status, subjectVersionDigest: first.gate_status.subjectVersionDigest },
      { ...second.gate_status, gates: second.gate_status.gates.map(gate => gate.gate === "G5" ? { ...gate, outcome: "fail" } : gate) },
    ]) {
      const { session } = fixture(["design", "recompute"], [first, { ...second, gate_status }]);
      expect(await readChatKpiPlanPins(session, context, role)).toBeNull();
    }
  });

  it("uses exact signed contents and distinguishes both approved structured intents", async () => {
    const both = fixture(["design", "recompute"]);
    const allowed = await readChatKpiPlanPins(both.session, context, role);
    expect(both.query).toHaveBeenNthCalledWith(1, expect.stringContaining("r.skill_scope='agent_pins'"),
      [context.orgId, context.parentRunId, role.stableName, role.instructionDigest]);
    expect(both.query).toHaveBeenNthCalledWith(2, expect.stringContaining("e.channel='verified'"),
      [context.orgId, ["S162", "S158"], [design.contentDigest, recompute.contentDigest]]);
    expect(planChatKpiVerification(allowed, "design-and-verify")).toMatchObject({
      status: "planned", steps: [{ skill: "S162", versionId: "design" }, { skill: "S158", versionId: "recompute" }],
      designSource: "new-run", handoff: "persisted-current-invocation-design",
    });
    const one = fixture(["recompute", "other-design"]);
    const verify = await readChatKpiPlanPins(one.session, context, role);
    expect(planChatKpiVerification(verify, "verify-existing")).toMatchObject({
      status: "planned", steps: [{ skill: "S158", versionId: "recompute" }], expectedDesignVersionId: "design",
      designSource: "saved-run", handoff: "exact-saved-design-and-current-chat-attachment",
    });
    expect(planChatKpiVerification(verify, "design-and-verify")).toEqual({ status: "unavailable" });
    const swapped = fixture(["design", "recompute"], [{ ...versions[0]!, content_digest: recompute.contentDigest }, versions[1]!]);
    expect(await readChatKpiPlanPins(swapped.session, context, role)).toBeNull();
  });

  it("uses authenticated native-session context and refuses caller-supplied versions or unauthorized absence", async () => {
    vi.stubEnv("DEEP_AGENT_SERVICE_INTERNAL_KEY", "controlled-key");
    try {
      const readKpiPlanPins = vi.fn().mockResolvedValue(null);
      const controller = new NativeSessionController({
        resolve: vi.fn(), provision: vi.fn(), releaseForRun: vi.fn(), release: vi.fn(), readKpiPlanPins,
      });
      const binding = "11111111-1111-4111-8111-111111111111";
      const request = { orgId: "synthetic", runId: "run", attemptId: "run:1", leaseEpoch: 1, intent: "verify-existing" };
      await expect(controller.planKpi(undefined, binding, request)).rejects.toMatchObject({ status: 401 });
      await expect(controller.planKpi("controlled-key", binding, { ...request, versionId: "self-selected" }))
        .rejects.toMatchObject({ status: 400 });
      await expect(controller.planKpi("controlled-key", binding, request)).resolves.toEqual({ status: "unavailable" });
      expect(readKpiPlanPins).toHaveBeenCalledTimes(1);
      expect(readKpiPlanPins).toHaveBeenCalledWith(binding, context);
      readKpiPlanPins.mockResolvedValue({ designVersionId: "design", recomputeVersionId: "recompute", runPinnedVersionIds: ["recompute"] });
      await expect(controller.planKpi("controlled-key", binding, request)).resolves.toMatchObject({
        status: "planned", steps: [{ skill: "S158", versionId: "recompute" }],
      });
    } finally { vi.unstubAllEnvs(); }
  });
  it("requires the exact saved design attachment and passes no caller-supplied Chat identity", async () => {
    vi.stubEnv("DEEP_AGENT_SERVICE_INTERNAL_KEY", "controlled-key");
    try {
      const prepareSavedKpiHandoff = vi.fn().mockResolvedValue(null);
      const controller = new NativeSessionController({
        resolve: vi.fn(), provision: vi.fn(), releaseForRun: vi.fn(), release: vi.fn(), prepareSavedKpiHandoff,
      });
      const binding = "11111111-1111-4111-8111-111111111111";
      const attachment = { attachmentId: "visible-chat-source", sha256: "a".repeat(64) };
      const handoff = { designRunId: "earlier-design", designSha256: attachment.sha256, checkId: "exact-check",
        claimedValue: 18, designAttachment: attachment, definition: attachment, observations: attachment };
      const input = { orgId: "synthetic", runId: "run", attemptId: "run:1", leaseEpoch: 1, handoff };
      await expect(controller.prepareSavedKpiHandoff(undefined, binding, input)).rejects.toMatchObject({ status: 401 });
      const { designAttachment: _, ...incomplete } = handoff;
      await expect(controller.prepareSavedKpiHandoff("controlled-key", binding, { ...input, handoff: incomplete }))
        .rejects.toMatchObject({ status: 400 });
      await expect(controller.prepareSavedKpiHandoff("controlled-key", binding, { ...input, threadId: "model-owned" }))
        .rejects.toMatchObject({ status: 400 });
      expect(prepareSavedKpiHandoff).not.toHaveBeenCalled();
      await expect(controller.prepareSavedKpiHandoff("controlled-key", binding, input)).resolves.toEqual({ status: "unavailable" });
      expect(prepareSavedKpiHandoff).toHaveBeenCalledWith(binding, context, handoff);
    } finally { vi.unstubAllEnvs(); }
  });

});
