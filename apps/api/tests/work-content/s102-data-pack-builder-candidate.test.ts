import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { DataPackBuilderInput, DataPackBuilderOutput } from "@repo/contracts/data-pack-builder-candidate";

const require = createRequire(import.meta.url);
const scriptPath = "../../../../skills/work-data-pack-builder-candidate/data-pack-builder/scripts/manifest.cjs";
const { buildManifest } = require(scriptPath) as { buildManifest: (input: unknown) => unknown };
const source = (artifactId: string, versionId: string, content: string, required = true) => {
  const bytes = Buffer.from(content);
  return {
    ref: { artifactId, versionId, required, sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") },
    item: { artifactId, versionId, contentBase64: bytes.toString("base64") },
  };
};
const selected = source("ledger", "fixed-2", "synthetic private bytes");
const optional = source("detail", "fixed-1", "actual supplied only when present", false);
const scope = { syntheticOnly: true, intent: "build-data-pack-manifest", scope: { projectId: "synthetic-p", packId: "review-1" }, budgetBytes: 100 };
const fixture = { ...scope, requested: [selected.ref], supplied: [selected.item] };
const run = (changes = {}) => DataPackBuilderOutput.parse(buildManifest(DataPackBuilderInput.parse({ ...fixture, ...changes })));

it("executes the same script published in the build artifact for candidate import", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-data-pack-builder/0.1.0.json", import.meta.url), "utf8"));
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  const stored = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/manifest.cjs");
  expect(Buffer.from(stored.contentBase64, "base64")).toEqual(readFileSync(require.resolve(scriptPath)));
});

it("preserves exact requested identity and emits only reference metadata", () => {
  const output = run();
  expect(output).toEqual(run());
  const { required, ...coordinate } = selected.ref;
  expect(output).toMatchObject({
    summary: "ready-for-review",
    scope: scope.scope,
    manifest: { entries: [coordinate], verifiedBytes: selected.ref.sizeBytes },
    validation: { requiredVerified: required, withinBudget: true },
    humanDecisionRequired: true,
  });
  expect(JSON.stringify(output)).not.toContain(selected.item.contentBase64);
  expect(JSON.stringify(output)).not.toContain("synthetic private bytes");
});

it("distinguishes a missing optional source from an actual verified empty source", () => {
  const empty = source("empty", "v1", "");
  const output = run({ requested: [empty.ref, optional.ref], supplied: [empty.item] });
  expect(output).toMatchObject({
    summary: "ready-for-review",
    evidence: [{ state: "verified", observedSizeBytes: 0 }, { state: "missing", observedSizeBytes: null }],
    unknowns: [{ state: "missing" }], riskFlags: ["unverified-optional-source"],
    manifest: { verifiedBytes: 0, entries: [{ artifactId: "empty" }] },
  });
});

it("blocks if a required source is absent or has only a different version", () => {
  expect(run({ supplied: [] })).toMatchObject({ summary: "blocked", evidence: [{ state: "missing" }] });
  expect(run({ supplied: [{ ...selected.item, versionId: "other" }] })).toMatchObject({
    summary: "blocked", evidence: [{ state: "version-mismatch", observedSizeBytes: null }],
    manifest: { entries: [] }, recommendedActions: ["resolve-required-source"],
  });
});

it("reports byte-size and actual byte-digest mismatch separately", () => {
  expect(run({ requested: [{ ...selected.ref, sizeBytes: selected.ref.sizeBytes + 1 }] }))
    .toMatchObject({ summary: "blocked", evidence: [{ state: "size-mismatch", observedSizeBytes: selected.ref.sizeBytes }] });
  expect(run({ requested: [{ ...selected.ref, sha256: "0".repeat(64) }] }))
    .toMatchObject({ summary: "blocked", evidence: [{ state: "digest-mismatch", observedSizeBytes: selected.ref.sizeBytes }] });
});

it("blocks a budget violation without packing any reference", () => {
  const output = run({ budgetBytes: selected.ref.sizeBytes - 1 });
  expect(output).toMatchObject({
    summary: "blocked", validation: { requiredVerified: true, withinBudget: false },
    evidence: [{ state: "verified" }], riskFlags: ["over-budget"],
    manifest: { entries: [], verifiedBytes: selected.ref.sizeBytes },
  });
  expect(run({ budgetBytes: selected.ref.sizeBytes }).summary).toBe("ready-for-review");
});

it("rejects duplicate requests, tracks ambiguous bytes, and requires canonical input bytes", () => {
  expect(() => run({ requested: [selected.ref, selected.ref] })).toThrow("S102_DUPLICATE_REQUESTED_REF");
  expect(run({ supplied: [selected.item, selected.item] })).toMatchObject({
    summary: "blocked", evidence: [{ state: "ambiguous", observedSizeBytes: null }],
  });
  const validOneByte = source("short", "v1", "A");
  expect(() => run({ requested: [validOneByte.ref], supplied: [{ ...validOneByte.item, contentBase64: "QR==" }] }))
    .toThrow("S102_NONCANONICAL_SOURCE_BYTES");
});
