import { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes, ProjectSourceMetadata } from "./project-source-reader";

const fixtureSeries = z.object({
  kind: z.literal("w055-pilot-series-v1"),
  processKey: z.string().min(1).max(160),
  planInstanceRef: z.string().min(1).max(160),
  pilotId: z.string().min(1).max(160),
  role: z.enum(["metric", "counter-metric"]),
  points: z.array(z.object({ at: z.string().datetime({ offset: true }), value: z.number().finite() }).strict()).min(1).max(500),
}).strict();

export async function checkProcessPilotSeries(
  reader: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  coordinate: { processKey: string; planInstanceRef: string; pilotId: string; role: "metric" | "counter-metric" },
  file: ProjectSourceMetadata,
) {
  const { bytes } = await reader.readCurrentBytes(actor.orgId, actor.userId, actor.projectId,
    { versionId: file.versionId, expectedSha256: file.contentHash });

  try {
    const parsed = fixtureSeries.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (parsed.success && parsed.data.processKey === coordinate.processKey &&
        parsed.data.planInstanceRef === coordinate.planInstanceRef &&
        parsed.data.pilotId === coordinate.pilotId && parsed.data.role === coordinate.role) {
      const times = parsed.data.points.map(point => Date.parse(point.at));
      if (times.every((time, index) => Number.isFinite(time) && (index === 0 || time > times[index - 1]!))) {
        return { status: "shape-verified" as const, pointCount: times.length };
      }
    }
  } catch {
    // Project uploads are untrusted. Malformed bytes carry no metric evidence.
  }
  return { status: "invalid-series" as const, pointCount: null };
}
