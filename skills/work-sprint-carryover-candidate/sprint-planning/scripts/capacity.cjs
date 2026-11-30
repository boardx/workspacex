"use strict";

const dayMs = 86_400_000;

function day(value) {
  const millis = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 10) !== value) {
    throw new Error("INPUT_INVALID");
  }
  return millis;
}

function workingDates(startDate, endDate) {
  const start = day(startDate);
  const end = day(endDate);
  if (end < start || end - start >= 42 * dayMs) throw new Error("INPUT_INVALID");
  const dates = new Set();
  for (let current = start; current <= end; current += dayMs) {
    const instant = new Date(current);
    const weekday = instant.getUTCDay();
    if (weekday > 0 && weekday < 6) dates.add(instant.toISOString().slice(0, 10));
  }
  return dates;
}

function countWorkingDates(dates, working) {
  const unique = new Set(dates);
  for (const value of unique) day(value);
  return [...unique].filter(value => working.has(value)).length;
}

const carryoverReasons = new Set([
  "underestimated", "blocked-external", "blocked-internal", "interrupted", "scope-grew", "deprioritized-midsprint",
]);

function preflightCarryover(items, newMustItems, committedLoadLimit) {
  const seen = new Set(newMustItems.map(item => item.candidateId));
  const active = [];
  const deprioritized = [];
  const chronicCarryover = [];
  for (const item of items) {
    const { candidateId, carryReason, carryCount, estimateSource, remainingPersonDays, tier } = item;
    if (!carryReason) throw new Error("CARRYOVER_REASON_MISSING");
    if (seen.has(candidateId) || !carryoverReasons.has(carryReason) || estimateSource !== "carryover-remaining" ||
        !Number.isFinite(remainingPersonDays) || remainingPersonDays <= 0 || !Number.isInteger(carryCount) || carryCount < 1 ||
        !["must", "should", "wont"].includes(tier)) throw new Error("INPUT_INVALID");
    seen.add(candidateId);
    if (carryReason === "underestimated" && carryCount >= 2) {
      chronicCarryover.push({ candidateId, kind: "chronic-carryover", recommendation: "split-for-review" });
    }
    if (tier === "wont") deprioritized.push(candidateId);
    else active.push({ candidateId, tier, remainingPersonDays });
  }
  const remainingLoad = active.reduce((sum, item) => sum + item.remainingPersonDays, 0);
  return { active, deprioritized, chronicCarryover, remainingLoad,
    status: remainingLoad > committedLoadLimit + 1e-9 ? "carryover-alone-exceeds-limit" : "within-carryover-only-limit" };
}

function preflight(input) {
  if (input.syntheticOnly !== true) throw new Error("INPUT_INVALID");
  if (input.market !== "US") throw new Error("CALENDAR_UNRESOLVED");
  const days = workingDates(input.startDate, input.endDate);
  if (new Set(input.members.map(item => item.principalId)).size !== input.members.length ||
    new Set(input.mustItems.map(item => item.candidateId)).size !== input.mustItems.length) {
    throw new Error("INPUT_INVALID");
  }

  const people = input.members.map(member => {
    const ptoDays = countWorkingDates(member.ptoDates, days);
    const pto = new Set(member.ptoDates);
    const onCallDates = member.onCallDates.filter(value => !pto.has(value));
    const onCallDaysLost = countWorkingDates(onCallDates, days) * (input.onCallDrag ?? 0.5);
    const meetingDays = (input.ceremonyHours + member.recurringMeetingHoursPerWeek * days.size / 5) /
      (input.hoursPerDay ?? 8);
    return {
      principalId: member.principalId,
      workingDays: days.size,
      ptoDays,
      meetingDays,
      onCallDaysLost,
      allocation: member.allocation,
      availablePersonDays: Math.max(0, days.size - ptoDays - meetingDays - onCallDaysLost) * member.allocation,
      source: "declared-by-caller",
    };
  });

  const capacity = people.reduce((total, member) => total + member.availablePersonDays, 0);
  return {
    mode: "capacity-carryover-preflight",
    capacity: { basis: "cold-start", unit: "person-days", people, capacity, loadCeiling: 0.6, committedLoadLimit: capacity * 0.6 },
    carryover: preflightCarryover(input.carryover, input.mustItems, capacity * 0.6),
    assumptions: ["undeclared-us-holidays-not-deducted", "roster-declared-by-caller"],
    risks: ["no-velocity-baseline"],
    needsEstimate: input.mustItems.filter(item => item.estimateSource !== "team").map(item => item.candidateId),
  };
}

module.exports = { preflight };
