import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { MarketSizingCandidateOutput } from "@repo/contracts/market-sizing-candidate";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { isExactMarketSizingCandidate, prepareMarketSizingTrial } from "../../src/application/skill/prepare-market-sizing-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { calculateMarketSize } = require("../../../../skills/work-market-sizing-candidate/market-sizing/scripts/calculate.cjs") as {
  calculateMarketSize(input: unknown): unknown;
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
const basis = { currency: "USD", priceBasis: "nominal", taxBasis: "excl-tax", denominatorId: "annual-customer-spend" };
const scenario = {
  scenarioId: "base", serviceableBps: 5000, attainableShareBps: 2000, horizonYears: 3,
  comparableMaxShareBps: 2000, shareJustification: null, evidence: "Synthetic channel constraints",
};
const definition = source("definition", {
  ...marker, kind: "market-definition", marketKind: "product-or-service",
  marketDefinition: { ...basis, buyer: "synthetic accounts", offering: "synthetic subscription", geography: "fixture region", baseYear: 2026 },
  tolerancePct: 20, scopeDifferences: ["Different account coverage"],
  scenarios: [scenario, { ...scenario, scenarioId: "upside", attainableShareBps: 4000 }],
});
const topData = {
  ...marker, kind: "customer-spend", definition: definition.ref,
  rows: [{ coverageKey: "region", basis, anchor: "line-3", asOfYear: 2025, valueBasis: "end-customer-spend", annualMinor: 20000 }],
};
const bottomData = {
  ...marker, kind: "account-drivers", definition: definition.ref,
  rows: [{ coverageKey: "region", basis, anchor: "line-7", asOfYear: 2026,
    accounts: 100, addressableBps: 5000, annualUnitsPerAccount: 2, priceMinorPerUnit: 60 }],
};
const top = source("top", topData);
const bottom = source("bottom", bottomData);
const request = {
  ...marker, compatibility: "S167-project-market-sizing-v1",
  definition: definition.ref, topDown: top.ref, bottomUp: bottom.ref,
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
  .mockResolvedValueOnce(definition.snapshot).mockResolvedValueOnce(top.snapshot).mockResolvedValueOnce(bottom.snapshot);
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareMarketSizingTrial(policy, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("selects only the exact unchanged S167 1.0.1 package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-market-sizing/0.1.0.json", import.meta.url), "utf8"));
  const candidate = {
    versionId: "local-s167", name: "Market Sizing", content: "", stableName: "market-sizing",
    package: TrustedSkillPackage.parse({ skillId: "s167", versionId: "local-s167", files: pack.skills[0].files }),
  };
  expect(isExactMarketSizingCandidate(candidate)).toBe(true);
  expect(isExactMarketSizingCandidate({ ...candidate, versionId: "other" })).toBe(false);
  expect(isExactMarketSizingCandidate({
    ...candidate,
    package: { ...candidate.package, files: candidate.package.files.filter(file => file.path === "SKILL.md") },
  })).toBe(false);
});

it("reads three scoped sources and passes their exact provenance to the unchanged packaged method", async () => {
  const read = reader();
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([definition, top, bottom].map(({ ref }) => [
    actor.orgId, actor.userId, projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
  expect(prepared?.sources).toEqual({ definition: definition.ref, topDown: top.ref, bottomUp: bottom.ref });
  expect(MarketSizingCandidateOutput.parse(calculateMarketSize(prepared?.input))).toMatchObject({
    topDownTamMinor: "20000", bottomUpTamMinor: "6000", verdict: "directional", sourceAuthorityVerified: false,
    sources: [
      { sourceId: "top", versionId: top.ref.versionId, sha256: top.ref.sha256, anchor: "line-3" },
      { sourceId: "bottom", versionId: bottom.ref.versionId, sha256: bottom.ref.sha256, anchor: "line-7" },
    ],
  });
});

it("declines untrusted context, conflicting refs and inline sizing values before reads", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepareMarketSizingTrial(undefined, { readCurrentBytes: read }, actor, JSON.stringify(request))).resolves.toBeNull();
  await expect(prepare(read, { projectId: "other" })).resolves.toBeNull();
  await expect(prepare(read, { bottomUp: top.ref })).resolves.toBeNull();
  await expect(prepare(read, { topDown: { ...top.ref, rows: topData.rows } })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("returns the same refusal for access denied, stale head and mismatched storage content", async () => {
  for (const rejection of [new Error("denied"), new ProjectSourceVersionStale()]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(definition.snapshot)
      .mockRejectedValueOnce(rejection).mockResolvedValueOnce(bottom.snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(top.snapshot.bytes);
  bytes[0] = bytes[0]! + 1;
  for (const changed of [{ ...top.snapshot, bytes }, { ...top.snapshot, bytes: bytes.subarray(0, 10) },
    { ...top.snapshot, metadata: { ...top.snapshot.metadata, artifactId: "other" } }]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(definition.snapshot)
      .mockResolvedValueOnce(changed).mockResolvedValueOnce(bottom.snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
});

it("refuses a different exact market definition or source provenance supplied inside a file", async () => {
  for (const changed of [
    { ...topData, definition: { ...definition.ref, versionId: "old-definition" } },
    { ...topData, projectId: "other" },
    { ...topData, rows: [{ ...topData.rows[0], evidence: { sourceId: "another" } }] },
  ]) {
    const newTop = source("new-top", changed);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(definition.snapshot)
      .mockResolvedValueOnce(newTop.snapshot).mockResolvedValueOnce(bottom.snapshot);
    await expect(prepare(read, { topDown: newTop.ref })).resolves.toBeNull();
  }
});
