import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { prepareS027AvailabilitySource } from "../../src/application/work-content/prepare-s027-availability-source";

const context = { orgId: toOrgId("org"), userId: "member", projectId: "project-1" };
const timing = { start: "2026-12-02T13:00:00Z", end: "2026-12-02T16:00:00Z" };
const fixture = {
  syntheticOnly: true, computedAt: "2026-12-02T09:00:00Z",
  mode: "propose", availabilitySource: "stated", organizerTimezone: "America/New_York", durationMinutes: 30,
  window: timing, attendees: ["us", "them"].map(side => ({
    key: side, side, required: true, workingFree: [timing], busy: [],
  })),
};
function setup(payload: unknown = fixture) {
  const bytes = Buffer.from(JSON.stringify(payload), "utf8");
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  const reference = { artifactId: "file-id", versionId: "frozen-v2", sha256 };
  const metadata = { versionId: reference.versionId, artifactId: reference.artifactId, contentHash: sha256, sizeBytes: bytes.length };
  const readCurrentBytes = vi.fn(async () => ({ metadata, bytes }));
  return { reference, reader: { readCurrentBytes }, metadata, bytes };
}

it("uses current project/version authorization and records exact stated provenance", async () => {
  const { reader, reference } = setup();
  expect(await prepareS027AvailabilitySource(reader, context, reference)).toEqual({
    status: "ready", input: fixture, origin: { projectId: context.projectId, ...reference, availabilityAuthority: "stated-project-file" },
  });
  expect(reader.readCurrentBytes).toHaveBeenCalledWith(context.orgId, context.userId, context.projectId, {
    versionId: reference.versionId, expectedSha256: reference.sha256,
  });
});

it("keeps stale and denied files uniformly unavailable", async () => {
  const { reader, reference } = setup();
  reader.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  reader.readCurrentBytes.mockRejectedValueOnce(new Error("private details"));
  await expect(prepareS027AvailabilitySource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
  await expect(prepareS027AvailabilitySource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
});

it("rejects wrong artifact metadata and silent corruption of unchanged-length bytes", async () => {
  const { reader, reference, metadata, bytes } = setup();
  reader.readCurrentBytes.mockResolvedValueOnce({ bytes, metadata: { ...metadata, artifactId: "different" } });
  const changed = Buffer.from(bytes);
  changed[0] = 65;
  reader.readCurrentBytes.mockResolvedValueOnce({ bytes: changed, metadata });
  await expect(prepareS027AvailabilitySource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
  await expect(prepareS027AvailabilitySource(reader, context, reference)).resolves.toEqual({ status: "unavailable" });
});

it("rejects caller-embedded project/availability and file claims of bookings or permissions", async () => {
  const { reader, reference } = setup({ ...fixture, mode: "book", approved: true });
  expect(await prepareS027AvailabilitySource(reader, context, { ...reference, projectId: "other", input: fixture }))
    .toEqual({ status: "unavailable" });
  expect(reader.readCurrentBytes).not.toHaveBeenCalled();
  expect(await prepareS027AvailabilitySource(reader, context, reference)).toEqual({ status: "unavailable" });
});
