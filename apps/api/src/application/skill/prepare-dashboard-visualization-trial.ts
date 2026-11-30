import { isDeepStrictEqual } from "node:util";
import { DashboardVisualizationInput, DashboardVisualizationOutput } from "@repo/contracts/dashboard-visualization-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { TrialRunRow } from "./trial-run-async-ports";

const requestSchema = z.object({
  compatibility: z.literal("S164-project-visualization-v1"),
  versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const fixtureSchema = DashboardVisualizationInput.omit({ validationGate: true }).extend({ syntheticOnly: z.literal(true) }).strict();
const candidateBytesDigest = "0d9d4bfcb0e243e5440512be275378f57aa561c7aef0739ba7b84db73160c54a";

export function requestsDashboardVisualizationTrial(sampleInput: string): boolean {
  try { return JSON.parse(sampleInput)?.compatibility === "S164-project-visualization-v1"; } catch { return false; }
}

export function isExactDashboardVisualizationCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "data-visualization" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateBytesDigest;
}

export async function prepareDashboardVisualizationTrial(
  policy: SyntheticTrialProject | undefined,
  reader: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  request: unknown,
) {
  try {
    const parsed = requestSchema.safeParse(typeof request === "string" ? JSON.parse(request) : request);
    if (!parsed.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;
    const { versionId, sha256 } = parsed.data;
    const { metadata, bytes } = await reader.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId, expectedSha256: sha256,
    });
    if (metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== sha256) return null;
    const { syntheticOnly: _, ...input } = fixtureSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return {
      input,
      source: { artifactId: metadata.artifactId, versionId, sha256 },
    };
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareDashboardVisualizationTrial>>>;
export const DASHBOARD_VISUALIZATION_DRAFT = "chart-spec.json";

export function dashboardVisualizationTrialScript(prepared: Prepared) {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "const fs = require('node:fs'), path = require('node:path');",
    "const {dashboardSpec} = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/dashboard-spec.cjs'));",
    `const {input, source} = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${DASHBOARD_VISUALIZATION_DRAFT}'), JSON.stringify({source, draft: dashboardSpec(input)}));`,
  ].join("\n");
}

export function readDashboardVisualizationDraft(prepared: Prepared, files: readonly { name: string; contentBase64: string }[]) {
  if (files.length !== 1 || files[0]?.name !== DASHBOARD_VISUALIZATION_DRAFT) return null;
  try {
    const bytes = Buffer.from(files[0].contentBase64, "base64");
    if (bytes.byteLength > 262_144) return null;
    const result = z.object({ source: z.unknown(), draft: DashboardVisualizationOutput }).strict()
      .parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!isDeepStrictEqual(result.source, prepared.source)) return null;
    const { draft } = result;
    if (draft.status === "partial") {
      const dataset = prepared.input.dataset;
      if (draft.inputSha256Recomputed !== dataset.sha256) return null;
      const chart = draft.charts[0]!;
      const points = new Map(dataset.rows.map(row => [JSON.stringify([row.series, row.x]), row.y]));
      const matches = (series: string, x: string, y: string | null) => points.get(JSON.stringify([series, x])) === y;
      if (points.size !== dataset.rows.length || chart.dataTable.length !== points.size ||
          chart.reconciliation.points.length !== points.size || chart.reconciliation.pointsChecked !== points.size ||
          new Set(chart.dataTable.map(row => JSON.stringify([row.series, row.x]))).size !== points.size ||
          new Set(chart.reconciliation.points.map(point => JSON.stringify([point.seriesKey, point.xKey]))).size !== points.size ||
          chart.dataTable.some(row => !matches(row.series, row.x, row.y)) ||
          chart.reconciliation.points.some(point => point.plotted !== point.source || !matches(point.seriesKey, point.xKey, point.source))) return null;
    }
    return { source: prepared.source, draft };
  } catch {
    return null;
  }
}

/** The caller must have obtained this trial through the existing actor-scoped store. */
export async function readSavedDashboardVisualizationDraft(
  deps: {
    policy: SyntheticTrialProject | undefined;
    reader: CurrentProjectSourceBytes;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  row: TrialRunRow,
  pinned: PinnedSkillContent,
) {
  if (row.status !== "succeeded" || row.actorId !== actor.userId ||
      row.versionId !== pinned.versionId || !isExactDashboardVisualizationCandidate(pinned) ||
      row.artifacts.length !== 1) return null;
  const [file] = row.artifacts;
  if (!file || file.name !== DASHBOARD_VISUALIZATION_DRAFT || file.sizeBytes < 1 || file.sizeBytes > 262_144 ||
      file.objectKey !== `skill-trial-runs/${row.id}/${DASHBOARD_VISUALIZATION_DRAFT}`) return null;

  const current = await prepareDashboardVisualizationTrial(deps.policy, deps.reader, actor, row.sampleInput);
  if (!current) return null;
  try {
    const bytes = await deps.objects.get(file.objectKey);
    if (!bytes || bytes.byteLength !== file.sizeBytes) return null;
    return readDashboardVisualizationDraft(current, [{ name: file.name, contentBase64: Buffer.from(bytes).toString("base64") }]);
  } catch {
    return null;
  }
}
