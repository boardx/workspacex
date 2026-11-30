import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AttributionCandidateInput, AttributionCandidateOutput } from "../src/attribution-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-attribution-candidate/attribution/scripts/allocate.cjs";
const { allocateAttribution } = require(script) as { allocateAttribution: (input: unknown) => unknown };
const scope = { projectId: "p", intent: "account-for-declared-conversion-touchpoints" };
const snapshot = { sourceId: "fixture", versionId: "v1", sha256: "a".repeat(64), anchor: "events", touchCoverage: "complete-fixture" };
const conversionWindow = { from: "2026-01-10T00:00:00.000Z", to: "2026-01-12T00:00:00.000Z" };
const conversion = { id: "conversion-a", journey: "fixture-1", at: conversionWindow.from };
const email = { id: "email", journey: "fixture-1", at: "2026-01-09T00:00:00.000Z", channel: "email" };
const direct = { id: "direct", journey: "fixture-1", at: "2026-01-09T20:00:00.000Z", channel: "direct" };
const input = {
  syntheticOnly: true, scope, snapshot, model: "last-touch", conversionWindow, lookbackHours: 24,
  conversions: [conversion], touches: [email, direct],
};
const run = (changes = {}) => AttributionCandidateOutput.parse(allocateAttribution(AttributionCandidateInput.parse({ ...input, ...changes })));

it("packs the tested allocation routine", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-attribution/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/allocate.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("selects one channel using either declared rule and includes the exact lookback boundary", () => {
  const result = run();
  expect(result).toMatchObject({
    credits: [{ channel: "direct", conversions: 1 }],
    ledger: [{ status: "credited", lastTouchIds: ["direct"], reason: null }],
    totals: { conversions: 1, credited: 1, unattributed: 0, held: 0 }, snapshot, humanReviewRequired: true,
  });
  expect(run({ model: "last-non-direct-touch" })).toMatchObject({
    credits: [{ channel: "email", conversions: 1 }],
    ledger: [{ status: "credited", lastTouchIds: ["email"] }],
  });
});

it("holds ambiguity rather than assigning to a guessed older channel", () => {
  expect(run({ touches: [email, { ...direct, channel: null }] })).toMatchObject({
    credits: [], ledger: [{ status: "held-for-review", reason: "latest-channel-unknown", lastTouchIds: ["direct"] }],
  });
  const tie = { ...direct, id: "search", channel: "search" };
  expect(run({ touches: [email, direct, tie] })).toMatchObject({
    ledger: [{ status: "held-for-review", reason: "ambiguous-latest-touch", lastTouchIds: ["direct", "search"] }],
  });
  expect(run({ touches: [email, { ...direct, at: conversion.at }] })).toMatchObject({
    ledger: [{ status: "held-for-review", reason: "touch-at-conversion-time" }],
  });
});

it("balances credits, no qualifying touch and partial fixture holds without leaking journey keys", () => {
  const withEmpty = { ...conversion, id: "conversion-b", journey: "fixture-2" };
  const result = run({ conversions: [conversion, withEmpty], touches: [email, { ...direct, id: "future", at: "2026-01-10T00:00:00.001Z" }] });
  expect(result).toMatchObject({
    credits: [{ channel: "email", conversions: 1 }],
    ledger: [{ status: "credited" }, { status: "no-qualifying-touch" }],
    totals: { conversions: 2, credited: 1, unattributed: 1, held: 0 },
  });
  expect(JSON.stringify(result)).not.toContain("fixture-2");
  expect(run({ snapshot: { ...snapshot, touchCoverage: "partial-fixture" } })).toMatchObject({
    ledger: [{ status: "held-for-review", reason: "partial-touch-coverage" }],
    totals: { conversions: 1, credited: 0, unattributed: 0, held: 1 },
  });
});

it("credits same-channel ties once and rejects outside window or duplicate IDs", () => {
  expect(run({ touches: [direct, { ...direct, id: "direct-alias" }] })).toMatchObject({
    credits: [{ channel: "direct", conversions: 1 }],
    ledger: [{ status: "credited", lastTouchIds: ["direct", "direct-alias"] }],
  });
  expect(() => run({ touches: [email, { ...direct, id: conversion.id }] })).toThrow("S058_DUPLICATE_EVENT");
  expect(() => run({ conversions: [{ ...conversion, at: conversionWindow.to }] })).toThrow("S058_CONVERSION_OUTSIDE_WINDOW");
});

it("does not accept personal IDs, provider calls or causal claims", () => {
  expect(() => run({ conversions: [{ ...conversion, journey: "real-user" }] })).toThrow();
  expect(() => run({ provider: "analytics" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(AttributionCandidateOutput.safeParse({ ...run(), incrementalEffect: 2 }).success).toBe(false);
});
