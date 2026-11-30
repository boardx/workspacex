"use strict";

const canonicalDay = /^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const signedAmount = /^(?:0|-?[1-9][0-9]{0,17})$/;
const maxHorizonMs = 366 * 86400000;

function dayTime(value) {
  const time = Date.parse(value);
  if (typeof value !== "string" || !canonicalDay.test(value) || Number.isNaN(time) ||
      new Date(time).toISOString().slice(0, 10) !== value) throw new Error("S081_INVALID_DATE");
  return time;
}

function money(value) {
  if (value === null) return null;
  if (typeof value !== "string" || !signedAmount.test(value)) throw new Error("S081_INVALID_AMOUNT");
  return BigInt(value);
}

function project(movements, startDate, endDate, opening) {
  const days = new Map([[startDate, []], [endDate, []]]);
  const seen = new Set();
  for (const movement of movements) {
    dayTime(movement.date);
    if (seen.has(movement.id)) throw new Error("S081_DUPLICATE_MOVEMENT");
    if (movement.date < startDate || movement.date > endDate) throw new Error("S081_MOVEMENT_OUTSIDE_HORIZON");
    seen.add(movement.id);
    const bucket = days.get(movement.date) ?? [];
    bucket.push(movement);
    days.set(movement.date, bucket);
  }

  let balance = opening;
  let firstKnownNegativeDate = null;
  const dates = [...days.keys()].sort().map(date => {
    const evidence = days.get(date);
    const missingMovementIds = [];
    let knownNet = 0n;
    for (const record of evidence) {
      const amount = money(record.netMinorUnits);
      if (amount === null) missingMovementIds.push(record.id);
      else knownNet += amount;
    }
    const net = missingMovementIds.length ? null : knownNet;
    balance = balance === null || net === null ? null : balance + net;
    if (firstKnownNegativeDate === null && balance !== null && balance < 0n) firstKnownNegativeDate = date;
    return {
      date,
      netMinorUnits: net?.toString() ?? null,
      closingBalanceMinorUnits: balance?.toString() ?? null,
      movementEvidence: evidence.map(record => record.evidenceId),
      missingMovementIds,
    };
  });
  return { dates, firstKnownNegativeDate, complete: balance !== null };
}

function forecast(input) {
  if (input.syntheticOnly !== true) throw new Error("S081_SYNTHETIC_INPUT_REQUIRED");
  const { startDate, endDate, opening, scenarios, currency } = input;
  const duration = dayTime(endDate) - dayTime(startDate);
  if (duration <= 0 || duration > maxHorizonMs) throw new Error("S081_INVALID_HORIZON");
  const balance = money(opening.amountMinorUnits);
  return {
    scope: "synthetic-dated-cash-flow",
    currency, startDate, endDate, opening, sources: input.sources,
    scenarios: {
      base: project(scenarios.base, startDate, endDate, balance),
      downside: project(scenarios.downside, startDate, endDate, balance),
    },
    requiresHumanDecision: true,
  };
}

module.exports = { forecast };
