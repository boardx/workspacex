import { expect, it, vi } from "vitest";
import { checkProcessPilotSeries } from "../../src/application/work-content/check-process-pilot-series";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic"), userId: "author", projectId: "project" };
const coordinate = { processKey: "process", planInstanceRef: "plan", pilotId: "pilot", role: "metric" as const };
const file = { versionId: "version", artifactId: "artifact", contentHash: "1".repeat(64), sizeBytes: 300 };
const points = [{ at: "2026-02-01T01:00:00Z", value: 0 }, { at: "2026-02-01T02:00:00Z", value: -1 }];
const payload = { kind: "w055-pilot-series-v1", ...coordinate, points };
const readerFor = (body: unknown) => ({ readCurrentBytes: vi.fn(async () => ({
  metadata: file, bytes: Buffer.from(JSON.stringify(body)),
})) });

it("reads current authorized bytes under the selected digest and returns only the review summary", async () => {
  const reader = readerFor(payload);
  await expect(checkProcessPilotSeries(reader, actor, coordinate, file)).resolves.toEqual({ status: "shape-verified", pointCount: 2 });
  expect(reader.readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, actor.projectId, {
    versionId: file.versionId, expectedSha256: file.contentHash,
  });
});

it("rejects another plan or pilot, wrong series role, repeated time and invalid structure", async () => {
  for (const candidate of [
    { ...payload, planInstanceRef: "old-plan" }, { ...payload, planInstanceRef: undefined },
    { ...payload, pilotId: "other" }, { ...payload, role: "counter-metric" },
    { ...payload, points: [points[0], { ...points[1], at: "2026-02-01T02:00:00+01:00" }] },
    { ...payload, points: [{ ...points[0], value: "1" }] },
  ]) {
    await expect(checkProcessPilotSeries(readerFor(candidate), actor, coordinate, file))
      .resolves.toEqual({ status: "invalid-series", pointCount: null });
  }
});

it("does not convert expiry or denial into a content summary", async () => {
  const stale = new ProjectSourceVersionStale();
  await expect(checkProcessPilotSeries({ readCurrentBytes: async () => { throw stale; } }, actor, coordinate, file)).rejects.toBe(stale);
});
