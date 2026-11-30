"use strict";

const fields = ["unitVolume", "unitPrice", "variableCostPerUnit", "fixedCost"];
const amount = /^(?:0|[1-9][0-9]{0,17})$/;
const volume = /^(?:0|[1-9][0-9]{0,8})$/;

function readValue(input, pattern) {
  if (input === null) return null;
  if (typeof input !== "string" || !pattern.test(input)) throw new Error("S079_INVALID_DRIVER");
  return BigInt(input);
}

function forecast(input) {
  if (input.syntheticOnly !== true) throw new Error("S079_SYNTHETIC_INPUT_REQUIRED");
  const rows = [];
  const seen = new Set();
  for (const drivers of input.drivers) {
    const key = JSON.stringify([drivers.month, drivers.scenario]);
    if (seen.has(key)) throw new Error("S079_DUPLICATE_SCENARIO_MONTH");
    seen.add(key);
    const units = readValue(drivers.unitVolume.value, volume);
    const price = readValue(drivers.unitPrice.value, amount);
    const variable = readValue(drivers.variableCostPerUnit.value, amount);
    const fixed = readValue(drivers.fixedCost.value, amount);
    const revenue = units === null || price === null ? null : units * price;
    const cost = units === null || variable === null ? null : units * variable;
    const result = revenue === null || cost === null || fixed === null ? null : revenue - cost - fixed;
    rows.push({
      drivers,
      revenueMinorUnits: revenue?.toString() ?? null,
      totalVariableCostMinorUnits: cost?.toString() ?? null,
      operatingResultMinorUnits: result?.toString() ?? null,
      status: result === null ? "unverifiable" : result > 0n ? "profit" : result < 0n ? "loss" : "break-even",
      missingDrivers: fields.filter(field => drivers[field].value === null),
    });
  }
  return { scope: "synthetic-operating-forecast", currency: input.currency, source: input.source, rows, requiresHumanReview: true };
}

module.exports = { forecast };
