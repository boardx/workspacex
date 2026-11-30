import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { InventoryPlanningCandidateInput, InventoryPlanningCandidateOutput } from "../src/inventory-planning-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-inventory-planning-candidate/inventory-planning/scripts/project.cjs";
const { projectInventory } = require(script) as { projectInventory: (input: unknown) => unknown };
const stockEvidence = { sourceId: "stock", versionId: "v1", sha256: "a".repeat(64), anchor: "sku" };
const planEvidence = { sourceId: "plan", versionId: "v2", sha256: "b".repeat(64), anchor: "demand" };
const item = {
  sku: "synthetic-sku", unit: "each", stock: { onHand: 10, reserved: 3, evidence: stockEvidence }, planEvidence,
  demand: [{ day: 1, units: 4 }, { day: 2, units: 4 }, { day: 3, units: 0 }],
  receipts: [
    { receiptId: "not-yet-confirmed", day: 2, units: 20, state: "proposed" },
    { receiptId: "confirmed-transfer", day: 3, units: 2, state: "confirmed" },
  ],
};
const input = { syntheticOnly: true, scope: { projectId: "p", locationId: "warehouse", intent: "review-stock-coverage" }, horizonDays: 3, items: [item] };
const run = (changes = {}) => InventoryPlanningCandidateOutput.parse(projectInventory(InventoryPlanningCandidateInput.parse({ ...input, ...changes })));

it("packages the exact tested script and retains the starting semantic version", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-inventory-planning/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/project.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("projects a shortfall without unconfirmed replenishment and reports later recovery from confirmed inbound", () => {
  expect(run()).toMatchObject({
    items: [{
      openingAvailable: 7, stockEvidence, planEvidence, firstKnownShortfallDay: 2, firstUnknownDay: null,
      days: [
        { day: 1, projectedClosing: 3 },
        { day: 2, confirmedReceipts: 0, proposedReceiptsExcluded: 20, projectedClosing: -1 },
        { day: 3, demand: 0, confirmedReceipts: 2, projectedClosing: 1 },
      ], finding: "known-shortfall", proposedAction: "review-shortfall",
    }],
    humanReviewRequired: true,
  });
});

it("keeps missing demand and opening stock unknown without turning known zero into a gap", () => {
  expect(run({ items: [{ ...item, demand: [item.demand[0], item.demand[2]] }] })).toMatchObject({
    items: [{ firstUnknownDay: 2, finding: "insufficient-evidence",
      days: [{ projectedClosing: 3 }, { demand: null, projectedClosing: null }, { demand: 0, projectedClosing: null }] }],
  });
  expect(run({ items: [{ ...item, stock: { ...item.stock, onHand: null } }] })).toMatchObject({
    items: [{ openingAvailable: null, firstUnknownDay: 1, firstKnownShortfallDay: null }],
  });
});

it("preserves a known shortfall before missing future data", () => {
  expect(run({ items: [{ ...item, demand: item.demand.slice(0, 2) }] })).toMatchObject({
    items: [{ firstKnownShortfallDay: 2, firstUnknownDay: 3, finding: "known-shortfall" }],
  });
});

it.each([
  [{ items: [item, item] }, "S151_DUPLICATE_SKU"],
  [{ items: [{ ...item, demand: [item.demand[0], item.demand[0]] }] }, "S151_DUPLICATE_DEMAND_DAY"],
  [{ items: [{ ...item, receipts: [item.receipts[0], item.receipts[0]] }] }, "S151_DUPLICATE_RECEIPT"],
  [{ horizonDays: 2 }, "S151_OUTSIDE_HORIZON"],
])("refuses duplicate identities and out-of-horizon values (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects write commands, caller authority and invalid stock", () => {
  expect(() => run({ orderNow: true })).toThrow();
  expect(() => run({ authorized: true })).toThrow();
  expect(() => run({ items: [{ ...item, stock: { ...item.stock, onHand: -1 } }] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
