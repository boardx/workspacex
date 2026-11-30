import type { z } from "zod";
import type { ProcessInspectionInput } from "@repo/contracts/process-input-inspection";
import type { OrgId } from "../../domain/org-id";
import type { ProjectSourceReader } from "./project-source-reader";

const exactArtifactRef = /^artifact-version:([A-Za-z0-9_-]{1,160})$/;

export async function readProcessPilotEvidence(
  reader: ProjectSourceReader, orgId: OrgId, userId: string, projectId: string,
  pilots: NonNullable<z.infer<typeof ProcessInspectionInput>["pilotResults"]>,
) {
  const versionOf = (ref: string | undefined) => ref?.match(exactArtifactRef)?.[1];
  const references = pilots.map(pilot => ({
    pilotId: pilot.pilotId,
    metric: versionOf(pilot.metricSeriesRef),
    counterMetric: versionOf(pilot.counterMetricSeriesRef),
  }));
  const versions = [...new Set(references.flatMap(row => [row.metric, row.counterMetric]).filter(id => id !== undefined))];
  const files = versions.length
    ? await reader.read(orgId, userId, projectId, versions.map(versionId => ({ versionId })), { requireCurrentSources: true })
    : [];
  const byVersion = new Map(files.map(file => [file.versionId, file]));
  if (byVersion.size !== versions.length || versions.some(id => !byVersion.has(id))) {
    throw new Error("PROCESS_PILOT_EVIDENCE_UNAVAILABLE");
  }
  return references.map(row => ({
    pilotId: row.pilotId,
    metric: row.metric ? byVersion.get(row.metric)! : null,
    counterMetric: row.counterMetric ? byVersion.get(row.counterMetric)! : null,
  }));
}
