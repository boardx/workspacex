import { describe, expect, it, vi } from "vitest";
import { buildConsultingPilot, parseConsultingPilotScope } from "../../src/application/workflow/consulting-pilot";
import type { ConsultingVerification } from "../../src/application/workflow/consulting-verification";

const scope = parseConsultingPilotScope({
  projectId: "project", deliveryCode: "A16-T16", bindingId: "pin-1", queue: "CS-LOW", sampleLimit: 20,
});
const hash = "a".repeat(64);
const source = {
  artifactId: "artifact-1", artifactVersionId: "version-1", version: 1,
  sizeBytes: 19, contentHash: hash, objectKey: "original",
  approvedBy: "reviewer", decidedAt: "2026-12-06T00:00:00.000Z",
};
const result = {
  ...scope, batchId: "batch", originRunId: "run", approvedBy: source.approvedBy,
  artifactVersionId: source.artifactVersionId, sourceSha256: hash,
  openedAt: "2026-12-06T00:00:00.000Z", environment: "isolated" as const,
};

function setup() {
  const verification: ConsultingVerification = {
    approvedSource: vi.fn(async () => source),
    verify: vi.fn(async () => ({
      ...scope, artifactId: source.artifactId, artifactVersionId: source.artifactVersionId,
      version: source.version, reviewDecidedBy: source.approvedBy, reviewDecidedAt: source.decidedAt,
      sizeBytes: source.sizeBytes, sha256: hash, result: "verified" as const,
    })),
  };
  const batches = { recover: vi.fn(async () => null as typeof result | null), open: vi.fn(async () => result) };
  return { service: buildConsultingPilot(verification, batches), verification, batches };
}

describe("consulting isolated pilot", () => {
  it("rejects a different stage or samples outside the bound", () => {
    expect(() => parseConsultingPilotScope({ ...scope, deliveryCode: "A14-T14" })).toThrow();
    expect(() => parseConsultingPilotScope({ ...scope, sampleLimit: 101 })).toThrow();
  });

  it("opens a batch only with an explicitly reviewed original and the designated approval", async () => {
    const { service, batches } = setup();
    await expect(service.execute("org", "owner", scope, "run", "owner")).rejects.toThrow("CONSULTING_PILOT_APPROVAL_CHANGED");
    await expect(service.execute("org", "owner", scope, "run", "org-admin")).rejects.toThrow("CONSULTING_PILOT_APPROVAL_CHANGED");
    expect(batches.open).not.toHaveBeenCalled();
    await expect(service.execute("org", "owner", scope, "run", "reviewer")).resolves.toEqual(result);
    expect(batches.open).toHaveBeenCalledWith(expect.objectContaining({
      queue: "CS-LOW", sampleLimit: 20, approvedBy: "reviewer", runId: "run", sourceSha256: hash,
    }));
  });

  it("recovers the already-opened batch without creating a second effect after a restart", async () => {
    const { service, verification, batches } = setup();
    batches.recover.mockResolvedValueOnce(result);
    await expect(service.execute("org", "owner", scope, "run", "reviewer")).resolves.toEqual(result);
    expect(verification.verify).not.toHaveBeenCalled();
    expect(batches.open).not.toHaveBeenCalled();
  });
});
