import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { prepareS064ProblemFramingSource } from "../../src/application/work-content/prepare-s064-problem-framing-source";

const context = { orgId: toOrgId("org"), userId: "member", projectId: "project-1" };
const fixture = {
  syntheticOnly: true, frameId: "expense-approvals", locale: "en-US",
  rawFeatureRequest: "Add an approval reminder", featureTerms: ["reminder"],
  impliedProblems: ["Requesters lose track of pending reviews", "Reviewers overlook work"],
  actor: { role: "expense requesters", situation: "monthly close" },
  observedStruggles: ["Repeated status queries"], inScope: ["Expense requests"],
  outOfScope: [{ text: "Supplier invoices", reason: "Different approval path" }],
  outcomeSignals: ["fewer-status-requests"], falsifiers: [], alternativeFrames: [],
};
function setup(payload: unknown = fixture) {
  const bytes = Buffer.from(JSON.stringify(payload), "utf8");
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const reference = { artifactId: "file-id", versionId: "frozen-v2", sha256 };
  const metadata = { versionId: reference.versionId, artifactId: reference.artifactId, contentHash: sha256, sizeBytes: bytes.length };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  return { reference, reader: { readCurrentBytes }, metadata, bytes };
}

it("uses current project/version authorization and records exact fixture problem-framing provenance", async () => {
  const { reader, reference } = setup();
  expect(await prepareS064ProblemFramingSource(reader, context, reference)).toEqual({
    status: "ready", input: fixture, origin: { projectId: context.projectId, ...reference, inputAuthority: "fixture-declared-project-file" },
  });
  expect(reader.readCurrentBytes).toHaveBeenCalledWith(context.orgId, context.userId, context.projectId, {
    versionId: reference.versionId, expectedSha256: reference.sha256,
  });
});

it("keeps stale and denied files uniformly unavailable", async () => {
  const { reader, reference } = setup();
  reader.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  reader.readCurrentBytes.mockRejectedValueOnce(new Error("private details"));
  await expect(prepareS064ProblemFramingSource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
  await expect(prepareS064ProblemFramingSource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
});

it("rejects wrong artifact metadata and silent corruption of unchanged-length bytes", async () => {
  const { reader, reference, metadata, bytes } = setup();
  reader.readCurrentBytes.mockResolvedValueOnce({ bytes, metadata: { ...metadata, artifactId: "different" } });
  const changed = Buffer.from(bytes);
  changed[0] = 65;
  reader.readCurrentBytes.mockResolvedValueOnce({ bytes: changed, metadata });
  await expect(prepareS064ProblemFramingSource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
  await expect(prepareS064ProblemFramingSource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
});

it("rejects caller-embedded project override and file claims of evidence or human choice", async () => {
  const { reader, reference } = setup({ ...fixture, acceptedProblem: "candidate", findingIds: ["claimed-evidence"] });
  expect(await prepareS064ProblemFramingSource(reader, context, { ...reference, projectId: "other", input: fixture }))
    .toEqual({ status: "unavailable" });
  expect(reader.readCurrentBytes).not.toHaveBeenCalled();
  expect(await prepareS064ProblemFramingSource(reader, context, reference)).toEqual({ status: "unavailable" });
});
