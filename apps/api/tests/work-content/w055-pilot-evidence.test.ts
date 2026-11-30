import { expect, it, vi } from "vitest";
import { readProcessPilotEvidence } from "../../src/application/work-content/read-process-pilot-evidence";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";

const org = toOrgId("synthetic-w055");
const file = { versionId: "v1", artifactId: "a1", contentHash: "1".repeat(64), sizeBytes: 14 };
const stale = new ProjectSourceVersionStale();

it("resolves only exact artifacts within authenticated project context and deduplicates reads", async () => {
  const read = vi.fn(async () => [file]);
  const result = await readProcessPilotEvidence({ read }, org, "actor", "project", [
    { pilotId: "one", metricSeriesRef: "artifact-version:v1", counterMetricSeriesRef: "legacy-analytics-ref" },
    { pilotId: "two", metricSeriesRef: "artifact-version:v1" },
  ]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(org, "actor", "project", [{ versionId: "v1" }], { requireCurrentSources: true });
  expect(result).toEqual([{ pilotId: "one", metric: file, counterMetric: null }, { pilotId: "two", metric: file, counterMetric: null }]);
});

it("keeps opaque references unresolved while propagating access and freshness failures on exact artifacts", async () => {
  const read = vi.fn(async () => { throw stale; });
  expect(await readProcessPilotEvidence({ read }, org, "actor", "project", [
    { pilotId: "one", metricSeriesRef: "opaque" },
  ])).toEqual([{ pilotId: "one", metric: null, counterMetric: null }]);
  expect(read).not.toHaveBeenCalled();
  await expect(readProcessPilotEvidence({ read }, org, "actor", "project", [
    { pilotId: "one", metricSeriesRef: "opaque", counterMetricSeriesRef: "artifact-version:v1" },
  ])).rejects.toBe(stale);
  await expect(readProcessPilotEvidence({ read: async () => [] }, org, "actor", "project", [
    { pilotId: "one", metricSeriesRef: "artifact-version:v1" },
  ])).rejects.toThrow("PROCESS_PILOT_EVIDENCE_UNAVAILABLE");
});
