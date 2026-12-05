import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { s025LeadTriageLoopback } from "../../src/application/work-eval/s025-loopback";
import { workDeadline } from "../../src/application/work-eval/s025-sla";
import { bulkSubmissions } from "../../src/application/work-eval/s025-triage-policy";

it("calculates deadlines after the U.S. daylight-saving offset changes over a weekend", () => {
  const calendar = { id: "fixture", timezone: "America/New_York" };
  expect(workDeadline(Date.parse("2026-03-06T17:00:00-05:00"), 4, calendar)).toBe("2026-03-09T12:00:00-04:00");
  expect(workDeadline(Date.parse("2026-10-30T17:00:00-04:00"), 4, calendar)).toBe("2026-11-02T12:00:00-05:00");
});

it("uses only eligible leads when computing the backlog quota", async () => {
  const leads = Array.from({ length: 10 }, (_, index) => ({
    leadRef: `row-${index}`, source: "demo", channel: "web-form",
    fields: { email: "demo@company.example", disposition: index >= 5 ? "blocked" : "open" },
  }));
  const fit = { tier: "A", accountMatch: "unique", hardDqIds: [] };
  const result = await s025LeadTriageLoopback.run({
    question: "Triage the synthetic leads", mode: "backlog", asOf: "2026-09-28T09:00:00-04:00", jurisdiction: "US",
    callerClaims: { actingUserId: "u-12", scope: { kind: "self" } }, leads,
    accountTiering: { resultRef: "tier-fixture", byLead: Object.fromEntries(leads.map(row => [row.leadRef, fit])) },
    triageConfig: { hardDqRules: [{ id: "DQ-BLOCK", field: "disposition", op: "eq", value: "blocked" }] },
  }, new FixtureToolbox(mergeFixtures([]), []));
  expect(result.summary).toMatchObject({ P0: 1, P1: 4, DQ: 5 });
});

it("uses only scoped, timely submissions when identifying a burst", () => {
  const refs = Array.from({ length: 12 }, (_, index) => `lead-${index}`);
  const submissions = Object.fromEntries(refs.map(ref => [ref, { ipHash: "synthetic-hash", submittedAt: "2026-09-28T08:05:00Z" }]));
  submissions["lead-11"]!.submittedAt = "2026-09-28T08:00:00Z";
  const at = Date.parse("2026-09-28T08:15:00Z");
  expect(bulkSubmissions(submissions, new Set(refs), at).size).toBe(12);
  expect(bulkSubmissions(submissions, new Set(refs.slice(1)), at).size).toBe(0);
  submissions["lead-0"]!.submittedAt = "2026-09-28T08:20:00Z";
  expect(bulkSubmissions(submissions, new Set(refs), at).size).toBe(0);
});
