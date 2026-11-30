import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { getAttachmentContent } from "../../src/application/chat/get-attachment-content";
import { prepareKpiRecompute, type KpiRecomputePreparationDeps } from "../../src/application/work-content/prepare-kpi-recompute";
import { toOrgId } from "../../src/domain/org-id";

vi.mock("../../src/application/chat/get-attachment-content", () => ({ getAttachmentContent: vi.fn() }));

const actor = { orgId: toOrgId("org"), userId: "member", threadId: "authorized-chat" };
const window = ["2026-01-01T00:00:00Z", "2026-01-08T00:00:00Z"];
const node = (id: string) => ({ kpiId: id, name: id, unit: "items", grain: "week", intent: "count" });
const nodes = [node("total"), node("north"), node("south")];
const data = {
  design: { mode: "design-new", objective: "Review count", reviewCadence: "weekly", nodes,
    decompositionChecks: [{ checkId: "check", parent: "total", children: ["north", "south"], relation: "sum", tolerance: 0 }],
    definitionRequests: nodes.map(({ kpiId, grain, intent }) => ({ kpiId, grain, intent, ambiguities: ["window"] })),
    handoff: "definitions-and-observations-required" },
  definition: { kind: "synthetic-kpi-definition", ref: "definition-ref", metricId: "total",
    groups: ["north", "south"], unit: "items", window },
  observations: { kind: "synthetic-kpi-observations", ref: "observations-ref", definitionRef: "definition-ref",
    unit: "items", window, rows: [["north", 7], ["south", 11]] },
};
const bytes = Object.fromEntries(Object.entries(data).map(([name, value]) => [name, Buffer.from(JSON.stringify(value))]));
const attach = (name: keyof typeof data) => ({
  attachmentId: name, sha256: createHash("sha256").update(bytes[name]!).digest("hex"),
});
const request = { designRunId: "saved-s162", designSha256: attach("design").sha256, checkId: "check",
  designAttachment: attach("design"), definition: attach("definition"), observations: attach("observations"), claimedValue: 19 };

function fixture() {
  const read = vi.mocked(getAttachmentContent).mockClear().mockImplementation(async (_deps, scope) => {
    if (scope.threadId !== actor.threadId || scope.userId !== actor.userId) throw Error("unavailable");
    const fileBytes = bytes[scope.attachmentId];
    if (!fileBytes) throw Error("unavailable");
    return { bytes: fileBytes, filename: `${scope.attachmentId}.json`, mime: "application/json" };
  });
  const findForActor = vi.fn().mockResolvedValue({ id: request.designRunId, actorId: actor.userId, versionId: "design-v1",
    status: "succeeded", artifacts: [{ name: "kpi-design.json", objectKey: "true-design-artifact" }] });
  const get = vi.fn().mockResolvedValue(bytes.design);
  return { read, deps: { attachments: {} as KpiRecomputePreparationDeps["attachments"], trials: { findForActor },
    objects: { get }, designVersionId: "design-v1" }, get, findForActor };
}

it("requires the current Chat attachment and the original execution artifact to match independently", async () => {
  const f = fixture();
  const result = await prepareKpiRecompute(f.deps, actor, request);
  expect(result.sources.designAttachment).toEqual(request.designAttachment);
  expect(result.input.snapshot?.rows).toEqual([["north", 7], ["south", 11]]);
  expect(f.read.mock.calls[0]?.[1]).toEqual({ ...actor, attachmentId: "design" });
  expect(f.get).toHaveBeenCalledWith("true-design-artifact");

  f.get.mockResolvedValueOnce(Buffer.from("{}"));
  await expect(prepareKpiRecompute(f.deps, actor, request)).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
});

it("rejects a same-owner run in another Chat or a relabelled attachment before looking up the trial", async () => {
  const f = fixture();
  await expect(prepareKpiRecompute(f.deps, { ...actor, threadId: "different-chat" }, request)).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  await expect(prepareKpiRecompute(f.deps, actor, { ...request, designAttachment: attach("definition") }))
    .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  await expect(prepareKpiRecompute(f.deps, actor, {
    ...request, designAttachment: { ...request.designAttachment, attachmentId: "observations" },
  })).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
  expect(f.findForActor).not.toHaveBeenCalled();
});
