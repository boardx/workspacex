import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RegulatoryMonitoringCandidateInput, RegulatoryMonitoringCandidateOutput } from "@repo/contracts/regulatory-monitoring-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-regulatory-monitoring-candidate/regulatory-monitoring/scripts/compare.cjs";
const { compare } = require(script) as { compare: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const notice = (noticeId: string, changes = {}) => ({
  noticeId, topic: "synthetic-reporting", phase: "draft", statedEffectiveDate: "2026-12-01",
  textSha256: "b".repeat(64), anchor: `${noticeId}-row`, ...changes,
});
const change = notice("changed");
const revised = notice("changed", { phase: "final", statedEffectiveDate: "2027-01-01", textSha256: "c".repeat(64) });
const onlyOld = notice("old");
const onlyNew = notice("new", { statedEffectiveDate: null });
const steady = notice("steady");
const unrelated = notice("unrelated", { topic: "outside" });
const baseline = { source: source("baseline-v1"), observedOn: "2026-11-01", jurisdiction: "US", collectionComplete: true, notices: [onlyOld, change, steady] };
const current = { source: source("current-v1"), observedOn: "2026-11-30", jurisdiction: "US", collectionComplete: true, notices: [onlyNew, revised, steady, unrelated] };
const fixture = { syntheticOnly: true, intent: "compare-regulatory-notice-snapshots", scope: { projectId: "synthetic-p", jurisdiction: "US", topics: ["synthetic-reporting"] }, baseline, current };
const run = (changes = {}) => RegulatoryMonitoringCandidateOutput.parse(compare(RegulatoryMonitoringCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact recorded candidate package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-regulatory-monitoring/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("preserves observed differences and keeps effective-date uncertainty separate", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", unchangedCount: 1,
    evidence: { baseline: baseline.source, current: current.source },
    changes: [
      { noticeId: "changed", status: "changed", fields: ["phase", "statedEffectiveDate", "textSha256"], before: change, after: revised },
      { noticeId: "new", status: "added-to-snapshot", before: null, after: onlyNew },
      { noticeId: "old", status: "absent-from-snapshot", before: onlyOld, after: null },
    ],
    riskFlags: ["stated-effective-date-unknown"], humanDecisionRequired: true,
  });
});

it("does not treat an incomplete snapshot as proof of addition or removal", () => {
  const result = run({ baseline: { ...baseline, collectionComplete: false }, current: { ...current, collectionComplete: false } });
  expect(result.changes.map(item => item.status)).toEqual(["changed", "presence-unknown", "presence-unknown"]);
  expect(result).toMatchObject({ assumptions: ["synthetic-snapshot-diff-only", "snapshot-absence-does-not-establish-legal-status"],
    validation: { completeCollections: false }, recommendedActions: ["verify-collection-coverage", "review-observed-changes"] });
});

it("includes notices entering or leaving a monitored topic without treating a moved anchor as changed text", () => {
  const res = run({ current: { ...current, notices: [{ ...change, topic: "outside" }, { ...steady, anchor: "moved" }] } });
  expect(res.changes.find(row => row.noticeId === "changed")).toMatchObject({ status: "changed", fields: ["topic"] });
  expect(res.changes.find(row => row.noticeId === "steady")).toBeUndefined();
});

it("blocks wrong overlay and rejects ambiguous or unordered snapshots", () => {
  expect(run({ current: { ...current, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", changes: [], unchangedCount: 0, recommendedActions: ["select-matching-snapshots"],
  });
  expect(() => run({ current: { ...current, notices: [onlyNew, onlyNew] } })).toThrow("S108_DUPLICATE_NOTICE_ID");
  expect(() => run({ current: { ...current, observedOn: baseline.observedOn } })).toThrow("S108_INVALID_SNAPSHOT_SEQUENCE");
});
