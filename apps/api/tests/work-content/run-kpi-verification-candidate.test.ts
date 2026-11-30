import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { prepareKpiRecompute } from "../../src/application/work-content/prepare-kpi-recompute";
import { runKpiVerificationCandidate } from "../../src/application/work-content/run-kpi-verification-candidate";

vi.mock("../../src/application/work-content/prepare-kpi-recompute", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/application/work-content/prepare-kpi-recompute")>(),
  prepareKpiRecompute: vi.fn(),
}));

const actor = { orgId: toOrgId("workspace-a"), userId: "member", threadId: "authorized-thread" };
const sha256 = "a".repeat(64);
const node = (kpiId: string) => ({ kpiId, name: kpiId, unit: "items", grain: "week", intent: "Count accepted items" });
const parent = node("all");
const children = [node("north"), node("south")];
const common = {
  claimedValue: 18, definition: { attachmentId: "definition", sha256 }, observations: { attachmentId: "observation", sha256 },
};
const newDesign = {
  ...common, intent: "design-and-verify",
  designInput: { syntheticOnly: true, mode: "design-new", objective: "Review count", reviewCadence: "weekly", parent, children, tolerance: 0 },
};
const existingDesign = { ...common, intent: "verify-existing", designRunId: "design-run", designSha256: sha256, checkId: "check", designAttachment: { attachmentId: "design", sha256 } };

function fixture() {
  const executeTrial = vi.fn<Parameters<typeof runKpiVerificationCandidate>[0]["executeTrial"]>();
  return {
    executeTrial, designVersionId: "design-pin", recomputeVersionId: "recompute-pin",
    attachments: {} as Parameters<typeof prepareKpiRecompute>[0]["attachments"],
    objects: { get: vi.fn() }, trials: { findForActor: vi.fn() },
  };
}

it("rejects unauthorized pins or request-supplied actor/version before execution", async () => {
  const deps = fixture();
  const prepare = vi.mocked(prepareKpiRecompute).mockClear();
  await expect(runKpiVerificationCandidate(deps, actor, ["recompute-pin"], newDesign)).rejects.toThrow("KPI_PLAN_UNAVAILABLE");
  await expect(runKpiVerificationCandidate(deps, actor, ["design-pin"], existingDesign)).rejects.toThrow("KPI_PLAN_UNAVAILABLE");
  await expect(runKpiVerificationCandidate(deps, actor, ["recompute-pin"], { ...existingDesign, threadId: "another" })).rejects.toThrow();
  await expect(runKpiVerificationCandidate(deps, actor, ["recompute-pin"], { ...existingDesign, versionId: "another" })).rejects.toThrow();
  const { designAttachment: _, ...unattached } = existingDesign;
  await expect(runKpiVerificationCandidate(deps, actor, ["recompute-pin"], unattached)).rejects.toThrow();
  expect(deps.executeTrial).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});

it("stops before recompute when the normal exact source resolver denies the saved design", async () => {
  const deps = fixture();
  const prepare = vi.mocked(prepareKpiRecompute).mockClear().mockRejectedValueOnce(new Error("KPI_INPUT_UNAVAILABLE"));
  await expect(runKpiVerificationCandidate(deps, actor, ["recompute-pin"], existingDesign)).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  expect(prepare).toHaveBeenCalledWith(deps, actor, expect.objectContaining({
    checkId: "check", designRunId: "design-run", designSha256: sha256, designAttachment: existingDesign.designAttachment,
  }));
  expect(deps.executeTrial).not.toHaveBeenCalled();
});

it("stops when the executor returns a different version for a newly designed KPI", async () => {
  const deps = fixture();
  const prepare = vi.mocked(prepareKpiRecompute).mockClear();
  deps.executeTrial.mockResolvedValueOnce({ runId: "run", versionId: "stale", sha256, output: {} });
  await expect(runKpiVerificationCandidate(deps, actor, ["design-pin", "recompute-pin"], newDesign))
    .rejects.toThrow("KPI_PLAN_UNAVAILABLE");
  expect(deps.executeTrial).toHaveBeenCalledTimes(1);
  expect(deps.executeTrial).toHaveBeenCalledWith(actor, { versionId: "design-pin", input: newDesign.designInput });
  expect(prepare).not.toHaveBeenCalled();
});

it("dispatches the persisted design and recompute in order with the same trusted actor", async () => {
  const deps = fixture();
  const window: [string, string] = ["2026-01-01T00:00:00Z", "2026-01-08T00:00:00Z"];
  const input = {
    syntheticOnly: true as const,
    claim: { definitionRef: "definition-ref", value: 18, unit: "items", window },
    definition: { status: "missing" as const },
    snapshot: null,
  };
  const sources = {
    designRunId: "design-run", designVersionId: "design-pin", designSha256: sha256, threadId: actor.threadId,
    definition: common.definition, observations: common.observations,
  };
  const prepare = vi.mocked(prepareKpiRecompute).mockClear().mockResolvedValueOnce({ input, checkId: "check", sources });
  const output = {
    status: "unverifiable", reason: "definition-missing", definitionRef: "definition-ref",
    snapshotRef: null, snapshotSha256: null, claimedValue: 18, recomputedValue: null, difference: null,
  };
  deps.executeTrial.mockResolvedValueOnce({
    runId: "design-run", versionId: "design-pin", sha256,
    output: {
      mode: "design-new", objective: "Review count", reviewCadence: "weekly", nodes: [parent, ...children],
      decompositionChecks: [{ checkId: "check", parent: "all", children: ["north", "south"], relation: "sum", tolerance: 0 }],
      definitionRequests: [parent, ...children].map(({ kpiId, grain, intent }) => ({ kpiId, grain, intent, ambiguities: ["Window"] })),
      handoff: "definitions-and-observations-required",
    },
  });
  deps.executeTrial.mockResolvedValueOnce({ runId: "result-run", versionId: "recompute-pin", sha256, output });
  const result = await runKpiVerificationCandidate(deps, actor, ["design-pin", "recompute-pin"], newDesign);
  expect(prepare).toHaveBeenCalledWith(deps, actor, expect.objectContaining({ designRunId: "design-run", checkId: "check" }));
  expect(deps.executeTrial.mock.calls).toEqual([
    [actor, { versionId: "design-pin", input: newDesign.designInput }],
    [actor, { versionId: "recompute-pin", input }],
  ]);
  expect(result).toMatchObject({ checkId: "check", sources, output, execution: { runId: "result-run", versionId: "recompute-pin" } });
});
