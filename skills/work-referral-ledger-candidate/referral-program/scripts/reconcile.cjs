"use strict";

function reconcile(input) {
  const seen = new Map();
  const repeats = new Set();
  const conflicts = new Set();
  for (const event of input.events) {
    const previous = seen.get(event.id);
    if (!previous) {
      seen.set(event.id, event);
      continue;
    }
    repeats.add(event.id);
    if (previous.referralCode !== event.referralCode ||
        previous.conversion !== event.conversion ||
        previous.evidenceRef !== event.evidenceRef) conflicts.add(event.id);
  }
  const events = [...seen.values()].map(({ id, referralCode, conversion, evidenceRef }) => {
    if (conflicts.has(id)) return { id, referralCode: null, status: "conflicting-record" };
    if (!evidenceRef || (conversion && !referralCode)) return { id, referralCode, status: "missing-evidence" };
    return { id, referralCode, status: conversion ? "attributed" : "not-converted" };
  });
  return { events, repeatedEventIds: [...repeats], humanReviewRequired: true };
}

module.exports = { reconcile };
