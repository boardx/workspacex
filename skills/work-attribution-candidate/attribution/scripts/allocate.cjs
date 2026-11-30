"use strict";

function utc(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new Error("S058_INVALID_UTC");
  return time;
}

function allocateAttribution(input) {
  if (input.syntheticOnly !== true) throw new Error("S058_SYNTHETIC_INPUT_REQUIRED");
  const { scope, snapshot, model, conversionWindow, lookbackHours, conversions, touches } = input;
  const from = utc(conversionWindow.from);
  const to = utc(conversionWindow.to);
  if (from >= to) throw new Error("S058_INVALID_WINDOW");
  const ids = new Set([...conversions, ...touches].map(row => row.id));
  if (ids.size !== conversions.length + touches.length) throw new Error("S058_DUPLICATE_EVENT");

  const byJourney = new Map();
  for (const touch of touches) {
    const at = utc(touch.at);
    if (model === "last-non-direct-touch" && touch.channel === "direct") continue;
    const existing = byJourney.get(touch.journey) ?? [];
    existing.push({ ...touch, at });
    byJourney.set(touch.journey, existing);
  }
  const creditCounts = new Map();
  let held = 0;
  let unattributed = 0;
  const ledger = conversions.map(conversion => {
    const at = utc(conversion.at);
    if (at < from || at >= to) throw new Error("S058_CONVERSION_OUTSIDE_WINDOW");

    const finish = (status, selectedChannel, lastTouchIds, reason) => {
      if (status === "credited") creditCounts.set(selectedChannel, (creditCounts.get(selectedChannel) ?? 0) + 1);
      if (status === "held-for-review") held++;
      if (status === "no-qualifying-touch") unattributed++;
      return { conversionId: conversion.id, status, channel: selectedChannel, lastTouchIds, reason };
    };
    if (snapshot.touchCoverage === "partial-fixture") return finish("held-for-review", null, [], "partial-touch-coverage");
    const earliest = at - lookbackHours * 3_600_000;
    const eligible = (byJourney.get(conversion.journey) ?? []).filter(touch => touch.at >= earliest && touch.at <= at);
    if (!eligible.length) return finish("no-qualifying-touch", null, [], null);
    const latestAt = Math.max(...eligible.map(touch => touch.at));
    const latest = eligible.filter(touch => touch.at === latestAt);
    const lastTouchIds = latest.map(touch => touch.id).sort();
    if (latestAt === at) return finish("held-for-review", null, lastTouchIds, "touch-at-conversion-time");
    const labels = new Set(latest.map(touch => touch.channel));
    if (labels.size !== 1) return finish("held-for-review", null, lastTouchIds, "ambiguous-latest-touch");
    const label = latest[0].channel;
    if (label === null) return finish("held-for-review", null, lastTouchIds, "latest-channel-unknown");
    return finish("credited", label, lastTouchIds, null);
  });
  const credits = [...creditCounts].sort(([left], [right]) => left < right ? -1 : 1)
    .map(([channel, count]) => ({ channel, conversions: count }));

  return {
    summary: "Review the declared conversion attribution and unresolved touchpoint evidence.",
    scope, snapshot, model, conversionWindow, lookbackHours, credits, ledger,
    totals: { conversions: conversions.length, credited: conversions.length - held - unattributed, unattributed, held },
    assumptions: ["one-credit-per-conversion", "declared-lookback-is-inclusive"],
    validation: "balanced-conversion-ledger",
    riskFlags: ["source-authority-unverified", "attribution-is-not-causality"],
    recommendation: "review-unattributed-and-held-conversions",
    humanReviewRequired: true,
  };
}

module.exports = { allocateAttribution };
