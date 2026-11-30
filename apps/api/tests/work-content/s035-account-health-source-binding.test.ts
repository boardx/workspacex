import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { AccountHealthCandidateOutput } from "@repo/contracts/account-health-candidate";
import { expect, it, vi } from "vitest";
import { isExactAccountHealthCandidate, matchesAccountHealthDraft, prepareAccountHealthTrial } from "../../src/application/skill/prepare-account-health-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { reviewAccountHealth } = require("../../../../skills/work-account-health-candidate/customer-health/scripts/review.cjs") as { reviewAccountHealth: (input: unknown) => unknown };
const actor = { orgId: toOrgId("synthetic-org"), userId: "member" };
const projectId = "synthetic-project";
const accountId = "synthetic-account";
const resolver = { resolveProject: async () => projectId };
const material = {
  syntheticOnly: true, kind: "account-health-aggregate-snapshot", projectId, accountId,
  engagement: { current: 8, comparison: 10, anchor: "aggregate-L1" }, milestones: null,
  support: { openPriorityOne: 1, openEscalations: 0, openPastSla: 0, anchor: "support-L3" },
};
const snapshot = (envelope: unknown) => {
  const bytes = Buffer.from(JSON.stringify(envelope));
  const artifactId = "aggregate";
  const versionId = "aggregate-v1";
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, value: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const source = snapshot(material);
const request = { syntheticOnly: true, compatibility: "S035-project-account-health-v1", projectId, accountId, ...source.ref };
const read = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
const run = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], extra = {}) =>
  prepareAccountHealthTrial(resolver, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...extra }));

it("identifies the exact package and owning version", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-account-health/0.1.0.json", import.meta.url), "utf8"));
  const pkg = TrustedSkillPackage.parse({ skillId: "s035", versionId: "local", files: pack.skills[0].files });
  const candidate = { stableName: "customer-health", name: "Customer Health", content: "", versionId: "local", package: pkg };
  expect(isExactAccountHealthCandidate(candidate)).toBe(true);
  expect(isExactAccountHealthCandidate({ ...candidate, versionId: "other" })).toBe(false);
});

it("runs the exact method on server-bound sources, retaining missing dimensions", async () => {
  const reader = read().mockResolvedValue(source.value);
  const input = await run(reader);
  expect(reader).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
    versionId: source.ref.versionId, expectedSha256: source.ref.sha256,
  });
  expect(AccountHealthCandidateOutput.parse(reviewAccountHealth(input))).toMatchObject({
    overall: "red", evidenceThin: true, drivers: ["support"], dimensions: [
      { dimension: "support", color: "red", sourceRef: "aggregate-v1#support-L3" },
      { dimension: "value", color: "not-visible", sourceRef: null },
      { dimension: "engagement", color: "amber", sourceRef: "aggregate-v1#aggregate-L1" },
    ],
  });
});

it("refuses untrusted scope and caller-provided metrics before reading", async () => {
  const reader = read();
  await expect(prepareAccountHealthTrial(undefined, { readCurrentBytes: reader }, actor, JSON.stringify(request))).resolves.toBeNull();
  await expect(run(reader, { projectId: "other" })).resolves.toBeNull();
  await expect(run(reader, { engagement: material.engagement })).resolves.toBeNull();
  expect(reader).not.toHaveBeenCalled();
});

it("rejects another account, foreign project marker and identity-bearing rows", async () => {
  for (const altered of [{ ...material, accountId: "different-account" }, { ...material, projectId: "other" },
    { ...material, support: { ...material.support, contactEmail: "sample@example.invalid" } }]) {
    const candidate = snapshot(altered);
    await expect(run(read().mockResolvedValue(candidate.value), candidate.ref)).resolves.toBeNull();
  }
});

it("fails closed on stale, revoked or altered snapshots", async () => {
  for (const error of [new ProjectSourceVersionStale(), new Error("denied")]) {
    await expect(run(read().mockRejectedValue(error))).resolves.toBeNull();
  }
  const bytes = Buffer.from(source.value.bytes);
  bytes[0] = 0;
  await expect(run(read().mockResolvedValue({ ...source.value, bytes }))).resolves.toBeNull();
});

const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "account-health-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts bound adverse and insufficient-evidence outputs", async () => {
  const input = await run(read().mockResolvedValue(source.value));
  if (!input) throw new Error("missing bound trial input");
  expect(matchesAccountHealthDraft(input, [artifact(reviewAccountHealth(input))])).toBe(true);
  const sparse = { ...input, support: null, engagement: null };
  const output = AccountHealthCandidateOutput.parse(reviewAccountHealth(sparse));
  expect(output.overall).toBe("insufficient-evidence");
  expect(matchesAccountHealthDraft(sparse, [artifact(output)])).toBe(true);
});

it("rejects plausible fabricated colors, unrelated anchors and output identity changes", async () => {
  const input = await run(read().mockResolvedValue(source.value));
  if (!input) throw new Error("missing bound trial input");
  const output = AccountHealthCandidateOutput.parse(reviewAccountHealth(input));
  const [supportRow, ...rest] = output.dimensions;
  if (!supportRow) throw new Error("missing support evidence");
  for (const support of [{ ...supportRow, color: "green" }, { ...supportRow, sourceRef: "other#anchor" }]) {
    expect(matchesAccountHealthDraft(input, [artifact(AccountHealthCandidateOutput.parse({ ...output, dimensions: [support, ...rest] }))])).toBe(false);
  }
  const good = artifact(output);
  expect(matchesAccountHealthDraft(input, [artifact({ ...output, summary: "Renewal approved." })])).toBe(false);
  expect(matchesAccountHealthDraft(input, [{ ...good, name: "anything.json" }])).toBe(false);
  expect(matchesAccountHealthDraft(input, [{ ...good, sizeBytes: good.sizeBytes - 1 }])).toBe(false);
});
