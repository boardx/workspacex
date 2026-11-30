import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { TrendAlignmentCandidateOutput } from "@repo/contracts/trend-alignment-candidate";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { isExactTrendAlignmentCandidate, prepareTrendAlignmentTrial } from "../../src/application/skill/prepare-trend-alignment-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { alignTrend } = require("../../../../skills/work-trend-alignment-candidate/trend-analysis/scripts/align.cjs") as {
  alignTrend(input: unknown): unknown;
};
const actor = { orgId: toOrgId("synthetic-o"), userId: "member" };
const projectId = "synthetic-p";
const policy = { resolveProject: async () => projectId };
const marker = { syntheticOnly: true, projectId };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const monthly = Array.from({ length: 36 }, (_, index) => ({
  period: `${2023 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}`,
  value: index % 12 + (index < 12 ? 0 : 100),
}));
const observationData = {
  ...marker, kind: "monthly-observations", question: "Align months for review",
  series: { seriesId: "metric", measure: "requests", unit: "count", aggregation: "sum", frequency: "monthly", timezone: "UTC", anchor: "series-data" },
  window: { from: "2023-01", to: "2025-12" }, monthly,
};
const observations = source("raw", observationData);
const ledgerData = {
  ...marker, kind: "definition-break-ledger", observations: observations.ref,
  seriesId: "metric", breaks: [{ effectiveFrom: "2024-01", kind: "definition-change", anchor: "boundary-date" }],
};
const ledger = source("ledger", ledgerData);
const request = {
  ...marker, compatibility: "S168-project-monthly-alignment-v1", observations: observations.ref, definitionLedger: ledger.ref,
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
  .mockResolvedValueOnce(observations.snapshot).mockResolvedValueOnce(ledger.snapshot);
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareTrendAlignmentTrial(policy, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("selects only the exact unchanged S168 1.0.1 package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-trend-alignment/0.1.0.json", import.meta.url), "utf8"));
  const candidate = {
    versionId: "local-s168", name: "Trend Alignment", content: "", stableName: "trend-analysis",
    package: TrustedSkillPackage.parse({ skillId: "s168", versionId: "local-s168", files: pack.skills[0].files }),
  };
  expect(isExactTrendAlignmentCandidate(candidate)).toBe(true);
  expect(isExactTrendAlignmentCandidate({ ...candidate, versionId: "other" })).toBe(false);
  expect(isExactTrendAlignmentCandidate({
    ...candidate, package: { ...candidate.package, files: candidate.package.files.filter(file => file.path === "SKILL.md") },
  })).toBe(false);
});

it("uses the same authorized actor for both sources and aligns only the documented definition segment", async () => {
  const read = reader();
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([observations, ledger].map(({ ref }) => [
    actor.orgId, actor.userId, projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
  expect(prepared?.sources).toEqual({ observations: observations.ref, definitionLedger: ledger.ref });
  const report = TrendAlignmentCandidateOutput.parse(alignTrend(prepared?.input));
  expect(report.comparableSegment).toMatchObject({ from: "2024-01", expectedPeriods: 24 });
  expect(report.comparisons).toHaveLength(12);
  expect(report.comparisons.every(item => item.delta === 0)).toBe(true);
  expect(report.series.evidence).toMatchObject({ sourceId: "raw", sha256: observations.ref.sha256, anchor: "series-data" });
  expect(report.definitionBreaks[0]?.evidence).toMatchObject({ sourceId: "ledger", sha256: ledger.ref.sha256, anchor: "boundary-date" });
});

it("declines unauthorized configuration, conflicting refs and inline monthly data before reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepareTrendAlignmentTrial(undefined, { readCurrentBytes: read }, actor, JSON.stringify(request))).resolves.toBeNull();
  await expect(prepare(read, { projectId: "other" })).resolves.toBeNull();
  await expect(prepare(read, { definitionLedger: observations.ref })).resolves.toBeNull();
  await expect(prepare(read, { monthly })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("returns a uniform refusal for denied authorization, stale sources, changed bytes or wrong artifact", async () => {
  for (const rejection of [new Error("denied"), new ProjectSourceVersionStale()]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(observations.snapshot)
      .mockRejectedValueOnce(rejection);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const changed = Buffer.from(ledger.snapshot.bytes);
  changed[0] = changed[0]! + 1;
  for (const snapshot of [{ ...ledger.snapshot, bytes: changed }, { ...ledger.snapshot, bytes: changed.subarray(0, 10) },
    { ...ledger.snapshot, metadata: { ...ledger.snapshot.metadata, artifactId: "substitute" } }]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(observations.snapshot)
      .mockResolvedValueOnce(snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
});

it("rejects other series, another snapshot version and self-described authority even when read access exists", async () => {
  for (const changed of [
    { ...ledgerData, observations: { ...observations.ref, versionId: "older" } },
    { ...ledgerData, seriesId: "other" },
    { ...ledgerData, projectId: "other" },
    { ...ledgerData, breaks: [{ ...ledgerData.breaks[0], evidence: { sourceId: "substitute" } }] },
  ]) {
    const replacement = source("replacement-ledger", changed);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(observations.snapshot)
      .mockResolvedValueOnce(replacement.snapshot);
    await expect(prepare(read, { definitionLedger: replacement.ref })).resolves.toBeNull();
  }
});
