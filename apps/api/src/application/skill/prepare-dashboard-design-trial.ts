import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  BoundDashboardDesignInput, DashboardDesignSourceRequest, DashboardMetricFieldCatalog,
} from "@repo/contracts/dashboard-design-candidate";
import { MetricDefinitionCandidateInput, MetricDefinitionCandidateOutput } from "@repo/contracts/metric-definition-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import type { SkillTrialRunStore } from "./trial-run-async-ports";

const metricDigest = "46d65512047fdb758f64cc942c1ce3b58d4541f553e05e1b1d3065c6c667e379";
const dashboardDigest = "40882417bec3d9e83e4ed873fcb3eb32c9ac7fca189173df98554926bc4ac236";
type MetricInput = z.infer<typeof MetricDefinitionCandidateInput>;

function matches(skill: PinnedSkillContent, name: string, digest: string) {
  const pkg = skill.package;
  return skill.stableName === name && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === digest;
}

export function isExactDashboardDesignSourceCandidate(skill: PinnedSkillContent) {
  return matches(skill, "dashboard-design", dashboardDigest);
}

function expectedUnit({ fields, calculation }: MetricInput): string | null {
  const index = new Map(fields.map(field => [field.key, field]));
  if (index.size !== fields.length) throw Error("Duplicate source field");
  if (calculation.kind === "distinct-count") {
    const key = index.get(calculation.key);
    if (key && key.kind !== "identifier") throw Error("Invalid count field type");
    return key ? "count" : null;
  }
  if (calculation.kind === "ratio" && calculation.numerator === calculation.denominator) throw Error("Ratio fields must differ");
  const keys = calculation.kind === "sum" ? [calculation.field] : [calculation.numerator, calculation.denominator];
  const inputs = keys.map(key => index.get(key));
  if (inputs.some(value => value && value.kind !== "integer")) throw Error("Invalid numeric field type");
  const units = inputs.map(value => value?.unit);
  if (units.some(unit => !unit)) return null;
  if (calculation.kind === "ratio") {
    if (units[0] !== units[1]) throw Error("Invalid ratio units");
    return "ratio";
  }
  return units[0] ?? null;
}

export async function prepareDashboardDesignTrial(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<SkillTrialRunStore, "findForActor">;
    runs: Pick<AgentRunStore, "readPinnedSkills">;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundDashboardDesignInput> | null> {
  try {
    const { projectId, widgets, intent } = DashboardDesignSourceRequest.parse(JSON.parse(sampleInput));
    if (!widgets.some(widget => widget.metricTrial !== null)) return null;
    const resolved = await Promise.all(widgets.map(async ({ metricTrial, ...widget }) => {
      if (!metricTrial) return { ...widget, metric: null, metricReceipt: null };
      const { trialRunId, versionId, sha256 } = metricTrial;
      const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: trialRunId });
      if (!row || row.id !== trialRunId || row.actorId !== actor.userId || row.versionId !== versionId ||
          row.status !== "succeeded" || row.artifacts.length !== 1) throw Error("Metric receipt unavailable");
      const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [versionId]);
      if (!skill || skill.versionId !== versionId || !matches(skill, "metric-definition", metricDigest)) throw Error("Metric version mismatch");
      const [artifact] = row.artifacts;
      const name = "metric-definition-draft.json";
      if (artifact?.name !== name || artifact.objectKey !== `skill-trial-runs/${trialRunId}/${name}`) throw Error("Metric artifact mismatch");
      const bytes = await deps.objects.get(artifact.objectKey);
      if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
          createHash("sha256").update(bytes).digest("hex") !== sha256) throw Error("Metric receipt bytes mismatch");
      const decode = (data: Uint8Array) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)) as unknown;
      const report = MetricDefinitionCandidateOutput.parse(decode(bytes));
      const input = MetricDefinitionCandidateInput.parse(JSON.parse(row.sampleInput));
      const { scope, coordinate, evidence, calculation, window, ownerRef } = input;
      const { definition } = report;
      if (scope.projectId !== projectId || !isDeepStrictEqual(
        { scope, coordinate, evidence, calculation, window, ownerRef },
        { scope: definition.scope, coordinate: definition.coordinate, evidence: definition.evidence,
          calculation: definition.calculation, window: definition.window, ownerRef: definition.ownerRef },
      )) throw Error("Metric project or definition mismatch");

      const upstream = await deps.sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: evidence.versionId, expectedSha256: evidence.sha256,
      });
      const { metadata } = upstream;
      if (upstream.bytes.length > 262144 || upstream.bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== evidence.versionId || metadata.artifactId !== evidence.sourceId ||
          metadata.contentHash !== evidence.sha256 || versionContentHash([computeContentHash(upstream.bytes)]) !== evidence.sha256) {
        throw Error("Metric source mismatch");
      }
      const catalog = DashboardMetricFieldCatalog.parse(decode(upstream.bytes));
      if (catalog.anchor !== evidence.anchor || !isDeepStrictEqual(catalog.scope, scope) || !isDeepStrictEqual(catalog.fields, input.fields)) {
        throw Error("Metric source declarations incomplete");
      }
      const unit = expectedUnit(input);
      if (unit !== definition.outputUnit || report.status !== (unit === null || ownerRef === null ? "needs-input" : "pending-review")) {
        throw Error("Metric interpretation mismatch");
      }
      return {
        ...widget,
        metric: unit === null ? null : { coordinate, versionId, sha256, unit, grain: window === "utc-day" ? "day" : "week" },
        metricReceipt: { ...metricTrial, evidence, status: report.status, requiresReview: true },
      };
    }));
    return BoundDashboardDesignInput.parse({ syntheticOnly: true, scope: "project", intent, projectId, widgets: resolved });
  } catch {
    return null;
  }
}

export function dashboardDesignTrialScript(input: z.infer<typeof BoundDashboardDesignInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'dashboard-design-draft.json'), JSON.stringify(plan(input)));",
    "console.log('Dashboard plan prepared for human review.');",
    "```",
  ].join("\n");
}
