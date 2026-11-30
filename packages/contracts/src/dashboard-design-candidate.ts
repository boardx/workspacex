import { z } from "zod";
import { MetricDefinitionCandidateInput, MetricDefinitionCandidateOutput } from "./metric-definition-candidate";

const id = z.string().min(1).max(100);
const grain = z.enum(["day", "week", "month"]);
const dashboardMetricRef = z.object({
  coordinate: MetricDefinitionCandidateOutput.shape.definition.shape.coordinate,
  versionId: id,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  unit: id,
  grain,
}).strict();
const widget = z.object({
  widgetId: id,
  title: z.string().min(1).max(120),
  view: z.enum(["trend", "snapshot"]),
  displayGrain: grain,
  expectedUnit: id,
  metric: dashboardMetricRef.nullable(),
  maxAgeMinutes: z.number().int().min(1).max(43_200).nullable(),
}).strict();
export const DashboardDesignInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.string().min(1).max(200),
  scope: z.literal("project"),
  widgets: z.array(widget).min(1).max(12),
}).strict();

const blocker = z.enum(["missing-metric-definition", "grain-mismatch", "unit-mismatch", "missing-freshness-policy", "mixed-metric-versions"]);
export const DashboardDesignOutput = z.object({
  scope: z.literal("dashboard-design-draft"),
  intent: DashboardDesignInput.shape.intent,
  reviewStatus: z.enum(["ready-for-review", "needs-resolution"]),
  requiresHumanReview: z.literal(true),
  widgets: z.array(widget.extend({
    requiredAccess: z.literal("project-read"),
    blockers: z.array(blocker).max(5),
  })).min(1).max(12),
}).strict();

const trialRef = z.object({
  trialRunId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const widgetRequest = widget.omit({ metric: true }).extend({ metricTrial: trialRef.nullable() });
export const DashboardDesignSourceRequest = z.object({
  compatibility: z.literal("S163-metric-receipts-v1"),
  projectId: id,
  intent: DashboardDesignInput.shape.intent,
  widgets: z.array(widgetRequest).min(1).max(12),
}).strict();

export const DashboardMetricFieldCatalog = z.object({
  syntheticOnly: z.literal(true),
  kind: z.literal("metric-field-catalog"),
  scope: MetricDefinitionCandidateOutput.shape.definition.shape.scope,
  anchor: id,
  fields: MetricDefinitionCandidateInput.shape.fields,
}).strict();

const metricReceipt = trialRef.extend({
  evidence: MetricDefinitionCandidateOutput.shape.definition.shape.evidence,
  status: MetricDefinitionCandidateOutput.shape.status,
  requiresReview: z.literal(true),
});
const boundWidget = widget.extend({ metricReceipt: metricReceipt.nullable() });
export const BoundDashboardDesignInput = DashboardDesignInput.extend({
  projectId: id,
  widgets: z.array(boundWidget).min(1).max(12),
});
export const BoundDashboardDesignOutput = DashboardDesignOutput.extend({
  projectId: id,
  widgets: z.array(boundWidget.extend({
    requiredAccess: z.literal("project-read"),
    blockers: z.array(z.union([blocker, z.literal("metric-draft-needs-input")])).max(6),
  })).min(1).max(12),
});
