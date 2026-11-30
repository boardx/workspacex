"use strict";

function plan(input) {
  if (input.syntheticOnly !== true || input.scope !== "project") throw new Error("S163_PROJECT_DRAFT_REQUIRED");
  const ids = new Set();
  const versionsByMetric = new Map();
  for (const widget of input.widgets) {
    if (ids.has(widget.widgetId)) throw new Error("S163_DUPLICATE_WIDGET");
    ids.add(widget.widgetId);
    if (!widget.metric) continue;
    const { coordinate, versionId, sha256 } = widget.metric;
    const definitionId = coordinate.metricId;
    const versions = versionsByMetric.get(definitionId) ?? new Set();
    versions.add(JSON.stringify([coordinate.version, versionId, sha256, widget.metric.unit, widget.metric.grain]));
    versionsByMetric.set(definitionId, versions);
  }
  const widgets = input.widgets.map(widget => {
    const blockers = [];
    if (!widget.metric) blockers.push("missing-metric-definition");
    else {
      if (widget.metric.grain !== widget.displayGrain) blockers.push("grain-mismatch");
      if (widget.metric.unit !== widget.expectedUnit) blockers.push("unit-mismatch");
      if (versionsByMetric.get(widget.metric.coordinate.metricId).size > 1) blockers.push("mixed-metric-versions");
    }
    if (widget.metricReceipt?.status === "needs-input") blockers.push("metric-draft-needs-input");
    if (widget.maxAgeMinutes === null) blockers.push("missing-freshness-policy");
    return { ...widget, requiredAccess: "project-read", blockers };
  });
  return {
    intent: input.intent, scope: "dashboard-design-draft", projectId: input.projectId,
    reviewStatus: widgets.some(widget => widget.blockers.length) ? "needs-resolution" : "ready-for-review",
    requiresHumanReview: true, widgets,
  };
}

module.exports = { plan };
