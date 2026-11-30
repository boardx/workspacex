"use strict";

function reviewProspects(input) {
  if (input.syntheticOnly !== true) throw new Error("S024_SYNTHETIC_INPUT_REQUIRED");
  const { criteria, rows } = input;
  if (new Set(rows.map(row => row.rowRef)).size !== rows.length) throw new Error("S024_DUPLICATE_SOURCE_ROW");
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.domain)) groups.set(row.domain, []);
    groups.get(row.domain).push(row);
  }
  const companies = [...groups].map(([domain, records]) => {
    const sectors = [...new Set(records.map(row => row.sector).filter(value => value !== null))];
    const regions = [...new Set(records.map(row => row.region).filter(value => value !== null))];
    const suppression = [...new Set(records.map(row => row.suppression))].sort();
    const sector = sectors.length === 1 ? sectors[0] : null;
    const region = regions.length === 1 ? regions[0] : null;
    let status = "review-candidate";
    if (suppression.some(flag => flag !== "clear" && flag !== "unchecked")) status = "suppressed";
    else if (sectors.length > 1 || regions.length > 1) status = "conflicting-evidence";
    else if (suppression.includes("unchecked") || !sector || !region) status = "coverage-gap";
    else if (sector !== criteria.sector || region !== criteria.region) status = "criteria-mismatch";
    return { domain, sourceRowRefs: records.map(row => row.rowRef), sector, region, suppression, status };
  });
  return {
    summary: "Review synthetic company matches, explicit exclusions and unknown records.",
    criteria, companies,
    assumptions: ["synthetic-company-records-only"], riskFlags: ["proposed-review-only"],
    validation: "matched-company-criteria-and-checked-suppression",
    recommendation: "review-coverage-gaps-with-authorized-records", humanReviewRequired: true,
  };
}
module.exports = { reviewProspects };
