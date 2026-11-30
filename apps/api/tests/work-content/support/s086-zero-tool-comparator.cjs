"use strict";

// Generic field-presence check. The method only sees supplied records and has no Skill package, grader or tools.
function inspectRecords(project, records) {
  const totals = { total: records.length, exceptions: 0, notTestable: 0 };
  const observations = [];
  for (const { sampleId, sourceProjectId, sourceRef, fields, requiredFields } of records) {
    if (project !== sourceProjectId) {
      totals.notTestable++;
      observations.push({ sampleId, readable: false, unavailableFields: [], citations: [] });
      continue;
    }
    const populated = new Set(Object.entries(fields)
      .filter(([, value]) => value !== null && (typeof value !== "string" || value.trim().length > 0))
      .map(([key]) => key));
    const unavailableFields = requiredFields.filter(key => !populated.has(key));
    if (unavailableFields.length) totals.exceptions++;
    observations.push({ sampleId, readable: true, unavailableFields, citations: [sourceRef] });
  }
  return { observations, totals };
}

module.exports = { inspectRecords };
