"use strict";

const unsignedAmount = /^(?:0|[1-9][0-9]{0,17})$/;
function money(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !unsignedAmount.test(value)) throw new Error("S092_INVALID_AMOUNT");
  return BigInt(value);
}

function assess(resources, target) {
  const headroom = resources === null || target === null ? null : resources - target;
  return { status: headroom === null ? "unverifiable" : headroom >= 0n ? "covered" : "shortfall",
    headroomMinorUnits: headroom?.toString() ?? null };
}

function reserve(input) {
  if (input.syntheticOnly !== true) throw new Error("S092_SYNTHETIC_INPUT_REQUIRED");
  const seen = new Set();
  const periods = input.periods.map(evidence => {
    if (seen.has(evidence.month)) throw new Error("S092_DUPLICATE_MONTH");
    seen.add(evidence.month);
    const cash = money(evidence.unrestrictedCash.minorUnits);
    const target = money(evidence.reserveTarget.minorUnits);
    const reportedFacility = money(evidence.facility.minorUnits);
    const facility = evidence.facility.access === "available" ? reportedFacility : evidence.facility.access === "unavailable" ? 0n : null;
    return {
      evidence,
      cashOnly: assess(cash, target),
      knownAvailableFacilityMinorUnits: facility?.toString() ?? null,
      cashPlusFacility: assess(cash === null || facility === null ? null : cash + facility, target),
    };
  });
  return { scope: "synthetic-reserve-coverage-draft", currency: input.currency, source: input.source, periods, requiresHumanReview: true };
}

module.exports = { reserve };
