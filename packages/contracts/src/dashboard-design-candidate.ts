import { z } from "zod";
import { MetricDefinitionCandidateOutput } from "./metric-definition-candidate";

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
